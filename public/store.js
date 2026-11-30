// Data layer for the static site. The collection lives on this device (localStorage);
// catalogue, prices and the recognition index are files built by the GitHub Action.

/* ---------- profiles: each person has a separate collection on this device ---------- */
const PROFILES_KEY = 'kopi-profiles-v1';
// The original collection belongs to Minotauruszx; Kopi starts empty.
const DEFAULT_PROFILES = [{id: 'main', name: 'Minotauruszx'}, {id: 'kopi', name: 'Kopi'}];
const DEFAULTS_FLAG = 'kopi-profiles-defaults-v1';

export function profiles() {
  try {
    const value = JSON.parse(localStorage.getItem(PROFILES_KEY) || 'null');
    if (value?.list?.length) return value;
  } catch { /* fall through */ }
  return {active: 'main', list: DEFAULT_PROFILES.map(p => ({...p}))};
}

// One-time: name the original profile and add Kopi on devices that already have profiles.
try {
  if (!localStorage.getItem(DEFAULTS_FLAG)) {
    const value = profiles();
    const main = value.list.find(p => p.id === 'main');
    if (main && !main.name) main.name = 'Minotauruszx';
    if (!value.list.some(p => p.id === 'kopi' || p.name.trim().toLowerCase() === 'kopi')) value.list.push({id: 'kopi', name: 'Kopi'});
    localStorage.setItem(PROFILES_KEY, JSON.stringify(value));
    localStorage.setItem(DEFAULTS_FLAG, '1');
  }
} catch { /* storage unavailable */ }
const saveProfiles = value => {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(value));
  dispatchEvent(new CustomEvent('profilechange'));
};
export const activeProfile = () => {
  const value = profiles();
  return value.list.find(p => p.id === value.active) || value.list[0];
};
export function switchProfile(id) {
  const value = profiles();
  if (!value.list.some(p => p.id === id)) return;
  value.active = id;
  saveProfiles(value);
}
export function addProfile(name) {
  const value = profiles();
  const id = 'p' + Date.now().toString(36);
  value.list.push({id, name: String(name).trim().slice(0, 40)});
  value.active = id;
  saveProfiles(value);
  return id;
}
export function renameProfile(id, name) {
  const value = profiles();
  const profile = value.list.find(p => p.id === id);
  if (profile) { profile.name = String(name).trim().slice(0, 40); saveProfiles(value); }
}
export function deleteProfile(id) {
  const value = profiles();
  if (value.list.length < 2) return false;
  value.list = value.list.filter(p => p.id !== id);
  if (value.active === id) value.active = value.list[0].id;
  saveProfiles(value);
  localStorage.removeItem(collectionKey(id));
  localStorage.removeItem(wishKey(id));
  return true;
}
// The first profile keeps the original keys, so existing data stays where it was.
const suffix = id => id === 'main' ? '' : ':' + id;
const collectionKey = id => 'kopi-collection-v1' + suffix(id);
const wishKey = id => 'kopi-wishlist-v1' + suffix(id);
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

function readStore(id = activeProfile().id) {
  try {
    const value = JSON.parse(localStorage.getItem(collectionKey(id)) || 'null');
    if (value?.version === 1 && value.cards) return value;
  } catch { /* fall through */ }
  return null;
}

function writeStore(store, id = activeProfile().id) {
  store.updatedAt = new Date().toISOString();
  localStorage.setItem(collectionKey(id), JSON.stringify(store));
  dispatchEvent(new CustomEvent('collectionchange'));
}

// First visit: start from the collection bundled with the site (the old v21 data).
async function ensureStore(id = activeProfile().id) {
  let store = readStore(id);
  if (store) return store;
  store = {version: 1, cards: {}};
  if (id === 'main') try {
    const seed = await getJSON(new URL('data.json', base).href);
    for (const card of seed.cards || []) {
      if (card.normal || card.foil) {
        store.cards[card.code] = {normal: card.normal || 0, foil: card.foil || 0, updatedAt: card.updatedAt || null};
      }
    }
  } catch { /* empty collection is fine */ }
  writeStore(store, id);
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
      updatedAt: counts.updatedAt, addedAt: counts.addedAt || null, normalPrice: null, foilPrice: null});
  }
  return {cards, catalog, updatedAt: store.updatedAt};
}

// ops: [{code, finish: 'normal'|'foil', delta}] or [{code, set: {normal, foil}}]
// `profileId` pins the write to the profile that was active when the scan happened.
export async function applyOps(ops, profileId = activeProfile().id) {
  const [catalog, store] = await Promise.all([loadCatalog(), ensureStore(profileId)]);
  const canonical = new Map(catalog.cards.map(card => [codeKey(card.code), card.code]));
  const now = new Date().toISOString();
  for (const op of ops) {
    const code = canonical.get(codeKey(op.code)) || op.code;
    const entry = store.cards[code] || {normal: 0, foil: 0};
    const before = (entry.normal || 0) + (entry.foil || 0);
    if (op.set) Object.assign(entry, op.set);
    else entry[op.finish] = Math.max(0, (entry[op.finish] || 0) + op.delta);
    entry.updatedAt = now;
    // First time this card enters the collection (kept if it is later removed and re-added).
    if (!entry.addedAt && before === 0 && entry.normal + entry.foil > 0) entry.addedAt = now;
    store.cards[code] = entry;
  }
  writeStore(store, profileId);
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
  if (Array.isArray(backup.wishlist)) {
    const merged = [...new Set([...wishlist(), ...backup.wishlist.filter(code => typeof code === 'string')])];
    localStorage.setItem(wishKey(activeProfile().id), JSON.stringify(merged));
  }
  writeStore(store);
  return result;
}

export async function exportBackup() {
  const store = await ensureStore();
  return JSON.stringify({format: 'kopi-collection', profile: activeProfile().name || null, exportedAt: new Date().toISOString(), cards: store.cards}, null, 1);
}

/* ---------- wishlist ---------- */

export function wishlist() {
  try { const list = JSON.parse(localStorage.getItem(wishKey(activeProfile().id)) || '[]'); return Array.isArray(list) ? list : []; }
  catch { return []; }
}
export function toggleWish(code) {
  const list = wishlist();
  const index = list.indexOf(code);
  if (index >= 0) list.splice(index, 1); else list.push(code);
  localStorage.setItem(wishKey(activeProfile().id), JSON.stringify(list));
  return index < 0;
}

/* ---------- own decks (per profile) ---------- */
const decksKey = id => 'kopi-decks-v1' + suffix(id);
export function savedDecks() {
  try { const list = JSON.parse(localStorage.getItem(decksKey(activeProfile().id)) || '[]'); return Array.isArray(list) ? list : []; }
  catch { return []; }
}
export function saveDecks(list) {
  localStorage.setItem(decksKey(activeProfile().id), JSON.stringify(list));
}

/* ---------- CSV import (this site's export, or other apps' "code/name + quantity" lists) ---------- */
function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const first = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter = [';', ',', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some(v => v.trim())) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some(v => v.trim())) rows.push(row);
  return rows;
}

export async function importCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw Object.assign(new Error(), {code: 'wrongImport'});
  const head = rows[0].map(h => h.trim().toLowerCase());
  const find = re => head.findIndex(h => re.test(h));
  const col = {
    code: find(/^(code|kód|card ?code|collector|number|id)$|kód|code/),
    name: find(/^(name|card|card name|lap|kártya|név)$|name|név|kártya/),
    normal: find(/norm[aá]l|non-?foil|regular|nem foil/),
    foil: find(/^foil|foil (db|count|copies|példány)|foil$/),
    qty: find(/qty|quantity|count|copies|amount|darab|db|példány/),
    finish: find(/finish|printing|variant|kivitel/),
  };
  if (col.foil === col.normal) col.foil = -1;
  if (col.code < 0 && col.name < 0) throw Object.assign(new Error(), {code: 'wrongImport'});
  const catalog = await loadCatalog();
  const byCode = new Map(catalog.cards.map(card => [codeKey(card.code), card.code]));
  const byName = new Map();
  for (const card of catalog.cards) if (!byName.has(card.name.toLowerCase())) byName.set(card.name.toLowerCase(), card.code);
  const totals = new Map();
  const unknown = [];
  const num = v => { const n = parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) && n > 0 ? n : 0; };
  for (const r of rows.slice(1)) {
    const rawCode = col.code >= 0 ? r[col.code]?.trim() : '';
    const rawName = col.name >= 0 ? r[col.name]?.trim() : '';
    const code = byCode.get(codeKey(rawCode)) || byCode.get(codeKey(rawCode.replace(/-\d+$/, ''))) || byName.get(rawName.toLowerCase());
    if (!code) { if (rawCode || rawName) unknown.push(rawCode || rawName); continue; }
    const entry = totals.get(code) || {normal: 0, foil: 0};
    if (col.normal >= 0 || col.foil >= 0) {
      if (col.normal >= 0) entry.normal += num(r[col.normal]);
      if (col.foil >= 0) entry.foil += num(r[col.foil]);
    } else {
      const n = col.qty >= 0 ? num(r[col.qty]) : 1;
      const isFoil = col.finish >= 0 && /foil|holo/i.test(r[col.finish] || '') && !/non/i.test(r[col.finish] || '');
      entry[isFoil ? 'foil' : 'normal'] += n;
    }
    totals.set(code, entry);
  }
  if (!totals.size) throw Object.assign(new Error(), {code: 'missingCards', details: {ids: unknown.slice(0, 8).join(', '), remaining: Math.max(0, unknown.length - 8)}});
  const store = await ensureStore();
  const result = {added: 0, changed: 0, removed: 0, skipped: 0, unknown};
  const now = new Date().toISOString();
  for (const [code, counts] of totals) {
    const existing = store.cards[code];
    if (existing && existing.normal === counts.normal && existing.foil === counts.foil) continue;
    if (!existing || (existing.normal || 0) + (existing.foil || 0) === 0) result.added++; else result.changed++;
    store.cards[code] = {...existing, normal: counts.normal, foil: counts.foil, updatedAt: now, addedAt: existing?.addedAt || now};
  }
  writeStore(store);
  return result;
}
