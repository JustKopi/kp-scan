// Builds (once) and caches the recognition index: one descriptor per catalogue image.
// The first device computes it in the browser and, if the owner is signed in, uploads it,
// so every other device just downloads it.
import {DESCRIPTOR_VERSION, Matcher, fromBase64, referenceEntries, toBase64} from './core.js';

const DB_NAME = 'kopi-scan';
const STORE = 'index';
const REF_W = 120, REF_H = 168;

function idb(mode, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(STORE, mode);
      const request = action(tx.objectStore(STORE));
      tx.oncomplete = () => { resolve(request?.result); open.result.close(); };
      tx.onerror = () => reject(tx.error);
    };
  });
}

const readLocal = () => idb('readonly', store => store.get('current')).catch(() => null);
const writeLocal = value => idb('readwrite', store => store.put(value, 'current')).catch(() => {});

async function readRemote() {
  try {
    const response = await fetch('/api/scan/index', {cache: 'no-store'});
    return response.ok ? await response.json() : null;
  } catch { return null; }
}

async function decode(code) {
  const response = await fetch('/api/card-image/' + encodeURIComponent(code));
  if (!response.ok) throw new Error('image ' + code);
  const bitmap = await createImageBitmap(await response.blob());
  const landscape = bitmap.width > bitmap.height;
  const w = landscape ? REF_H : REF_W, h = landscape ? REF_W : REF_H;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), {width: w, height: h});
  const context = canvas.getContext('2d', {willReadFrequently: true});
  context.drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  const {data} = context.getImageData(0, 0, w, h);
  return {data, width: w, height: h};
}

const usable = index => index?.format === 'kopi-scan-index' && index.descriptorVersion === DESCRIPTOR_VERSION;

// onProgress({done, total, phase}) — phase: 'download' | 'build' | 'upload'
export async function loadIndex(catalog, {canEdit, onProgress = () => {}} = {}) {
  const wanted = new Map(catalog.cards.map(card => [card.code, card]));
  let index = await readLocal();
  if (!usable(index) || index.catalogVersion !== catalog.version) {
    onProgress({phase: 'download', done: 0, total: 1});
    const remote = await readRemote();
    if (usable(remote) && (!usable(index) || remote.entries.length >= index.entries.length)) index = remote;
  }
  if (!usable(index)) index = {format: 'kopi-scan-index', descriptorVersion: DESCRIPTOR_VERSION, entries: []};

  const have = new Set(index.entries.map(entry => entry.code));
  const missing = [...wanted.keys()].filter(code => !have.has(code));
  let changed = false;
  if (missing.length) {
    let done = 0;
    const failed = [];
    const queue = [...missing];
    const worker = async () => {
      while (queue.length) {
        const code = queue.shift();
        try {
          const entries = referenceEntries(code, await decode(code));
          index.entries.push(...entries.map(entry => ({code, d: toBase64(entry.d)})));
          changed = true;
        } catch { failed.push(code); }
        onProgress({phase: 'build', done: ++done, total: missing.length});
      }
    };
    await Promise.all(Array.from({length: 6}, worker));
    index.failed = failed;
  }
  // Forget cards that left the catalogue.
  const before = index.entries.length;
  index.entries = index.entries.filter(entry => wanted.has(entry.code));
  changed ||= index.entries.length !== before;

  const entries = index.entries.map(entry => ({code: entry.code, d: fromBase64(entry.d)}));
  let matcher;
  if (changed || !index.groups) {
    matcher = new Matcher(entries);
    index.groups = matcher.computeGroups();
  } else {
    matcher = new Matcher(entries, index.groups);
  }
  index.catalogVersion = catalog.version;
  index.builtAt ||= new Date().toISOString();
  await writeLocal(index);
  if (changed && canEdit) {
    onProgress({phase: 'upload', done: 0, total: 1});
    await fetch('/api/scan/index', {
      method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(index),
    }).catch(() => {});
  }
  return {matcher, failed: index.failed || []};
}

export async function clearLocalIndex() {
  await idb('readwrite', store => store.delete('current')).catch(() => {});
}
