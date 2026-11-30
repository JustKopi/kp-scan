// Data layer for the static site. The collection lives on this device (localStorage);
// catalogue, prices and the recognition index are files built by the GitHub Action.

const KEY = 'kopi-collection-v1';
const base = new URL('./', document.baseURI);
export const dataUrl = path => new URL('data/' + path, base).href;

const codeKey = code => String(code || '').trim().toUpperCase();

async function getJSON(url) {
  const response = await fetch(url, {cache: 'no-cache'});
  if (!response.ok) throw Object.assign(new Error(url), {code: 'loadFailed'});
  return response.json();
}

let catalogPromise;
export function loadCatalog() {
  catalogPromise ||= getJSON(dataUrl('catalog.json'));
  return catalogPromise;
}
export const loadPrices = () => getJSON(dataUrl('prices.json'));

/* ---------- collection storage ---------- */
// Stored shape: {version: 1, cards: {CODE: {normal, foil, updatedAt}}, updatedAt}

function readStore() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (value?.version === 1 && value.cards) return value;
  } catch { /* fall through */ }
  return null;
}

function writeStore(store) {
  store.updatedAt = new Date().toISOString();
  localStorage.setItem(KEY, JSON.stringify(store));
  dispatchEvent(new CustomEvent('collectionchange'));
}

// First visit: start from the collection bundled with the site (the old v21 data).
async function ensureStore() {
  let store = readStore();
  if (store) return store;
  store = {version: 1, cards: {}};
  try {
    const seed = await getJSON(new URL('data.json', base).href);
    for (const card of seed.cards || []) {
      if (card.normal || card.foil) {
        store.cards[card.code] = {normal: card.normal || 0, foil: card.foil || 0, updatedAt: card.updatedAt || null};
      }
    }
  } catch { /* empty collection is fine */ }
  writeStore(store);
  return store;
}

// Cards the user owns, merged with catalogue details. Unknown codes fall back to the seed data.
export async function loadCollection() {
  const [catalog, store] = await Promise.all([loadCatalog(), ensureStore()]);
  const byCode = new Map(catalog.cards.map(card => [codeKey(card.code), card]));
  let seed = null;
  const cards = [];
  for (const [code, counts] of Object.entries(store.cards)) {
    if (!counts.normal && !counts.foil) continue;
    let info = byCode.get(codeKey(code));
    if (!info) {
      seed ||= await getJSON(new URL('data.json', base).href).catch(() => ({cards: []}));
      info = seed.cards.find(card => codeKey(card.code) === codeKey(code)) || {code, name: code, type: '', domain: [], rarity: '', text: '', image: ''};
    }
    cards.push({...info, id: info.code, normal: counts.normal || 0, foil: counts.foil || 0,
      updatedAt: counts.updatedAt, normalPrice: null, foilPrice: null});
  }
  return {cards, catalog, updatedAt: store.updatedAt};
}

// ops: [{code, finish: 'normal'|'foil', delta}] or [{code, set: {normal, foil}}]
export async function applyOps(ops) {
  const [catalog, store] = await Promise.all([loadCatalog(), ensureStore()]);
  const canonical = new Map(catalog.cards.map(card => [codeKey(card.code), card.code]));
  const now = new Date().toISOString();
  for (const op of ops) {
    const code = canonical.get(codeKey(op.code)) || op.code;
    const entry = store.cards[code] || {normal: 0, foil: 0};
    if (op.set) Object.assign(entry, op.set);
    else entry[op.finish] = Math.max(0, (entry[op.finish] || 0) + op.delta);
    entry.updatedAt = now;
    store.cards[code] = entry;
  }
  writeStore(store);
}

export async function counts(code) {
  const store = await ensureStore();
  return store.cards[code] || {normal: 0, foil: 0};
}

/* ---------- import / export ---------- */

// Riftbuddy export: {"ogn-001-298": {normal, foil, updated_at}, ...}
export async function importRiftbuddy(text) {
  let input;
  try { input = JSON.parse(text); }
  catch { throw Object.assign(new Error(), {code: 'invalidJson'}); }
  if (input?.format === 'kopi-collection') return importBackup(input);
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) {
    throw Object.assign(new Error(), {code: 'wrongImport'});
  }
  const [catalog, store] = await Promise.all([loadCatalog(), ensureStore()]);
  const byCode = new Map(catalog.cards.map(card => [codeKey(card.code), card.code]));
  const result = {added: 0, changed: 0, removed: 0, skipped: 0};
  const unknown = [];
  for (const [id, entry] of Object.entries(input)) {
    const normal = entry?.normal, foil = entry?.foil;
    if (![normal, foil].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 100000)) {
      throw Object.assign(new Error(), {code: 'invalidImportCard', details: {id: String(id).slice(0, 64)}});
    }
    const code = byCode.get(codeKey(id)) || byCode.get(codeKey(String(id).replace(/-\d+$/, '')));
    if (!code) { unknown.push(id); continue; }
    const existing = store.cards[code];
    const updatedAt = entry.updated_at ? String(entry.updated_at) : null;
    if (updatedAt && existing?.updatedAt && Date.parse(updatedAt) < Date.parse(existing.updatedAt)) {
      result.skipped++;
      continue;
    }
    const wasOwned = (existing?.normal || 0) + (existing?.foil || 0) > 0;
    const owned = normal + foil > 0;
    if (existing && existing.normal === normal && existing.foil === foil) continue;
    if (!wasOwned && owned) result.added++;
    else if (wasOwned && !owned) result.removed++;
    else result.changed++;
    store.cards[code] = {normal, foil, updatedAt: updatedAt || new Date().toISOString()};
  }
  if (unknown.length && unknown.length === Object.keys(input).length) {
    throw Object.assign(new Error(), {code: 'missingCards', details: {ids: unknown.slice(0, 8).join(', '), remaining: Math.max(0, unknown.length - 8)}});
  }
  writeStore(store);
  return {...result, unknown};
}

async function importBackup(backup) {
  if (!backup.cards || typeof backup.cards !== 'object') throw Object.assign(new Error(), {code: 'wrongImport'});
  const store = await ensureStore();
  const result = {added: 0, changed: 0, removed: 0, skipped: 0, unknown: []};
  for (const [code, entry] of Object.entries(backup.cards)) {
    if (![entry?.normal, entry?.foil].every(n => Number.isSafeInteger(n) && n >= 0)) continue;
    const existing = store.cards[code];
    if (existing?.updatedAt && entry.updatedAt && Date.parse(entry.updatedAt) < Date.parse(existing.updatedAt)) { result.skipped++; continue; }
    if (existing && existing.normal === entry.normal && existing.foil === entry.foil) continue;
    if (!existing || (existing.normal || 0) + (existing.foil || 0) === 0) result.added++;
    else result.changed++;
    store.cards[code] = {normal: entry.normal, foil: entry.foil, updatedAt: entry.updatedAt || new Date().toISOString()};
  }
  writeStore(store);
  return result;
}

export async function exportBackup() {
  const store = await ensureStore();
  return JSON.stringify({format: 'kopi-collection', exportedAt: new Date().toISOString(), cards: store.cards}, null, 1);
}
