// Builds the static GitHub Pages site into _site/:
//   - data/catalog.json  Riftbound card catalogue (DotGG)
//   - data/prices.json   Cardmarket trend prices for those cards + ECB EUR/HUF rate
//   - data/index.json + data/index.bin  recognition index computed from the real card images
// Offline test mode: SOURCE_DIR=<dir with catalog.json and cards/*.webp> npm run build
import {cp, mkdir, readFile, rm, writeFile, stat} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {DESCRIPTOR_VERSION, DIM, Matcher, referenceEntries} from '../public/scan/core.js';
import {loadDecks} from './decks.mjs';
import {loadCommunity} from './community.mjs';

const OUT = '_site';
const CACHE = process.env.IMAGE_CACHE || '.cache/images';
const SOURCE_DIR = process.env.SOURCE_DIR || '';
const CATALOG_API = 'https://api.dotgg.gg/cgfw/getcards?game=riftbound';
const PRICE_GUIDE = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_22.json';
const ECB = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const PREVIOUS_SITE = process.env.PREVIOUS_SITE || ''; // fallback for prices if a source is down
const IMAGE_HOSTS = [/(^|\.)dotgg\.gg$/, /^cmsassets\.rgpub\.io$/];

const log = (...args) => console.log('[build]', ...args);

async function fetchRetry(url, {tries = 4, timeout = 30000, as = 'json'} = {}) {
  let last;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const response = await fetch(url, {signal: AbortSignal.timeout(timeout), headers: {'User-Agent': 'kp-scan site builder'}});
      if (!response.ok) throw new Error(url + ' → HTTP ' + response.status);
      return as === 'json' ? await response.json() : as === 'text' ? await response.text() : Buffer.from(await response.arrayBuffer());
    } catch (error) {
      last = error;
      await new Promise(r => setTimeout(r, 800 * attempt));
    }
  }
  throw last;
}

/* ---------- catalogue ---------- */
const finishes = JSON.parse(await readFile('public/finishes.json', 'utf8'));

function catalogEntry(row) {
  const cmid = /^\d+$/.test(String(row.cmid ?? '')) ? String(row.cmid) : '';
  const link = String(row.cmurl || '');
  const types = Array.isArray(row.type) ? row.type : [row.type].filter(Boolean);
  const flags = finishes[row.id] || [];
  const flag = (value, fallback) => value === '1' || value === 1 || value === true ? true
    : value === '0' || value === 0 || value === false ? false : fallback;
  return {
    code: String(row.id).trim(),
    name: String(row.name || ''),
    type: types.join(' / '),
    supertype: row.supertype || undefined,
    domain: Array.isArray(row.color) ? row.color : [],
    rarity: row.rarity || '',
    text: String(row.effect || '').replace(/<[^>]+>/g, ' '),
    image: String(row.image || ''),
    cmid,
    cmName: String(row.name || ''),
    url: link.startsWith('https://www.cardmarket.com/') ? link
      : cmid ? 'https://www.cardmarket.com/en/Riftbound/Products?idProduct=' + cmid : null,
    hasNormal: flag(row.hasNormal, flags[0]),
    hasFoil: flag(row.hasFoil, flags[1]),
    cost: numberOrNull(row.cost),
    might: numberOrNull(row.might),
    power: numberOrNull(row.power),
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    banned: flag(row.banned, false),
    errata: row.errata ? String(row.errata).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim() : null,
    promo: flag(row.promo, false),
    d7: [numberOrNull(row.cmDelta7dPrice), numberOrNull(row.cmDelta7dPriceFoil)],
  };
}
const numberOrNull = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);

async function loadCatalog() {
  if (!SOURCE_DIR) {
    try { return parseCatalog(await fetchRetry(CATALOG_API, {timeout: 60000})); }
    catch (error) {
      // DotGG down: keep serving yesterday's catalogue rather than failing the deploy.
      if (!PREVIOUS_SITE) throw error;
      log('catalogue source failed (' + error.message + '), using the previous build');
      return fetchRetry(PREVIOUS_SITE + 'data/catalog.json', {tries: 2});
    }
  }
  return parseCatalog(JSON.parse(await readFile(SOURCE_DIR + '/catalog.json', 'utf8')));
}

function parseCatalog(rows) {
  if (!Array.isArray(rows)) throw new Error('Catalogue is not an array');
  const seen = new Set();
  const cards = [];
  for (const row of rows) {
    if (!row?.id || !(Array.isArray(row.type) ? row.type.length : row.type)) continue;
    const card = catalogEntry(row);
    if (!card.image || seen.has(card.code.toUpperCase())) continue;
    seen.add(card.code.toUpperCase());
    cards.push(card);
  }
  if (cards.length < 50 && !SOURCE_DIR) throw new Error('Catalogue suspiciously small: ' + cards.length);
  const version = createHash('sha256').update(cards.map(c => c.code + '|' + c.image).sort().join('\n')).digest('hex').slice(0, 16);
  return {fetchedAt: new Date().toISOString(), version, cards};
}

/* ---------- prices ---------- */
let averages = {}; // Cardmarket 1/7/30-day averages, used to seed a new price history
async function loadPrices(catalog) {
  const wanted = new Set(catalog.cards.map(card => card.cmid).filter(Boolean));
  if (SOURCE_DIR && existsSync(SOURCE_DIR + '/prices.json')) return JSON.parse(await readFile(SOURCE_DIR + '/prices.json', 'utf8'));
  try {
    if (SOURCE_DIR) throw new Error('offline');
    const [guide, xml] = await Promise.all([fetchRetry(PRICE_GUIDE, {timeout: 90000}), fetchRetry(ECB, {as: 'text'}).catch(() => '')]);
    if (!Array.isArray(guide.priceGuides)) throw new Error('price guide shape');
    const prices = {};
    averages = {};
    for (const p of guide.priceGuides) {
      const id = String(p.idProduct);
      if (wanted.has(id)) {
        prices[id] = [p.trend ?? null, p['trend-foil'] ?? null];
        averages[id] = {a1: [p.avg1 ?? null, p['avg1-foil'] ?? null], a7: [p.avg7 ?? null, p['avg7-foil'] ?? null], a30: [p.avg30 ?? null, p['avg30-foil'] ?? null]};
      }
    }
    const date = xml.match(/\btime=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
    const huf = Number(xml.match(/\bcurrency=['"]HUF['"]\s+rate=['"]([\d.]+)['"]/)?.[1]);
    return {createdAt: guide.createdAt, checkedAt: new Date().toISOString(),
      exchangeRate: date && huf > 0 ? {date, huf} : null, prices};
  } catch (error) {
    log('prices unavailable:', error.message);
    if (PREVIOUS_SITE) {
      try { return await fetchRetry(PREVIOUS_SITE + 'data/prices.json', {tries: 2}); } catch {}
    }
    return {createdAt: null, checkedAt: new Date().toISOString(), exchangeRate: null, prices: {}};
  }
}

/* ---------- recognition index ---------- */
async function imageBytes(card) {
  const name = card.code.replace(/[^\w-]/g, '_');
  if (SOURCE_DIR) return readFile(SOURCE_DIR + '/cards/' + card.image.split('/').pop());
  const cached = `${CACHE}/${name}-${createHash('sha1').update(card.image).digest('hex').slice(0, 10)}`;
  if (existsSync(cached) && (await stat(cached)).size > 0) return readFile(cached);
  const url = new URL(card.image);
  if (url.protocol !== 'https:' || !IMAGE_HOSTS.some(host => host.test(url.hostname))) throw new Error('image host ' + url.hostname);
  const bytes = await fetchRetry(url.href, {as: 'buffer', timeout: 30000});
  await writeFile(cached, bytes);
  return bytes;
}

async function decode(bytes) {
  const meta = await sharp(bytes).metadata();
  const portrait = meta.width <= meta.height;
  const {data, info} = await sharp(bytes).flatten({background: '#000'}).ensureAlpha()
    .resize(portrait ? 120 : 168, portrait ? 168 : 120, {fit: 'fill'}).raw().toBuffer({resolveWithObject: true});
  return {data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height};
}

async function buildIndex(catalog) {
  await mkdir(CACHE, {recursive: true});
  const entries = [];
  const failed = [];
  const queue = [...catalog.cards];
  let done = 0;
  await Promise.all(Array.from({length: 8}, async () => {
    while (queue.length) {
      const card = queue.shift();
      try {
        entries.push(...referenceEntries(card.code, await decode(await imageBytes(card))));
      } catch (error) {
        failed.push(card.code);
        log('image failed', card.code, error.message);
      }
      if (++done % 100 === 0) log(`images ${done}/${catalog.cards.length}`);
    }
  }));
  if (failed.length > catalog.cards.length * 0.2 && !SOURCE_DIR) throw new Error(`Too many images failed: ${failed.length}`);
  const order = new Map(catalog.cards.map((card, i) => [card.code, i]));
  entries.sort((a, b) => order.get(a.code) - order.get(b.code));
  const matcher = new Matcher(entries);
  const groups = matcher.computeGroups();
  const bin = Buffer.alloc(entries.length * DIM);
  entries.forEach((entry, i) => bin.set(new Uint8Array(entry.d.buffer, entry.d.byteOffset, DIM), i * DIM));
  const meta = {
    format: 'kopi-scan-index', descriptorVersion: DESCRIPTOR_VERSION, dim: DIM,
    version: createHash('sha256').update(bin).digest('hex').slice(0, 12),
    catalogVersion: catalog.version, builtAt: new Date().toISOString(),
    codes: entries.map(entry => entry.code), groups, failed,
  };
  return {meta, bin};
}

/* ---------- price history (kept on the "data" branch by the GitHub Action) ---------- */
const HISTORY_DIR = process.env.HISTORY_DIR || '';
const cents = v => v == null || !(v > 0) ? null : Math.round(v * 100);

async function buildHistory(catalog, prices) {
  if (!HISTORY_DIR || !prices.createdAt) return null;
  const {readdir} = await import('node:fs/promises');
  const dir = HISTORY_DIR + '/prices';
  await mkdir(dir, {recursive: true});
  const today = new Date().toISOString().slice(0, 10);
  const snapshot = {};
  for (const [id, [t, tf]] of Object.entries(prices.prices)) snapshot[id] = [cents(t), cents(tf)];
  await writeFile(`${dir}/${today}.json`, JSON.stringify(snapshot));
  let files = (await readdir(dir)).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  // A brand-new history starts with Cardmarket's own 30/7/1-day averages as approximate points.
  if (files.length < 3 && Object.keys(averages).length) {
    const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    for (const [n, key] of [[30, 'a30'], [7, 'a7'], [1, 'a1']]) {
      const file = `${day(n)}.json`;
      if (files.includes(file)) continue;
      const seeded = {};
      for (const [id, a] of Object.entries(averages)) seeded[id] = [cents(a[key][0]), cents(a[key][1])];
      await writeFile(`${dir}/${file}`, JSON.stringify(seeded));
    }
    files = (await readdir(dir)).filter(f => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  }
  // Daily points for the last 120 days, one per week before that.
  const cutoff = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const weeks = new Map();
  const chosen = [];
  for (const f of files) {
    const date = f.slice(0, 10);
    if (date >= cutoff) chosen.push(date);
    else {
      const d = new Date(date + 'T00:00:00Z');
      const week = `${d.getUTCFullYear()}-${Math.floor((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 6048e5)}`;
      weeks.set(week, date);
    }
  }
  const dates = [...new Set([...weeks.values(), ...chosen])].sort();
  const series = {};
  for (const [i, date] of dates.entries()) {
    const day = JSON.parse(await readFile(`${dir}/${date}.json`, 'utf8'));
    for (const [id, [t, tf]] of Object.entries(day)) {
      const entry = series[id] ||= [new Array(dates.length).fill(null), new Array(dates.length).fill(null)];
      entry[0][i] = t; entry[1][i] = tf;
    }
  }
  // Split by set so the browser only loads what it needs.
  const setOf = new Map(catalog.cards.map(card => [card.cmid, card.code.split('-')[0].toUpperCase()]));
  const bySet = {};
  for (const [id, entry] of Object.entries(series)) {
    const set = setOf.get(id);
    if (set) (bySet[set] ||= {})[id] = entry;
  }
  return {index: {dates, sets: Object.keys(bySet).sort(), unit: 'EUR cents'}, bySet};
}

/* ---------- site ---------- */
const started = Date.now();
const catalog = await loadCatalog();
log(`catalogue: ${catalog.cards.length} cards`);
async function decksOrPrevious(catalog) {
  if (SOURCE_DIR) {
    return existsSync(SOURCE_DIR + '/decks.json') ? JSON.parse(await readFile(SOURCE_DIR + '/decks.json', 'utf8')) : {decks: [], events: []};
  }
  try {
    const result = await loadDecks(catalog);
    if (result.decks.length) return result;
    throw new Error('no decks found');
  } catch (error) {
    log('decks unavailable:', error.message);
    if (PREVIOUS_SITE) { try { return await fetchRetry(PREVIOUS_SITE + 'data/decks.json', {tries: 2}); } catch {} }
    return {fetchedAt: null, events: [], decks: []};
  }
}
// Trending community decks (RiftAtlas): yesterday's snapshot is reused for decks already read.
async function communityOrPrevious(catalog) {
  let previous = null;
  const snap = (process.env.HISTORY_DIR || '') + '/snapshot/community.json';
  if (process.env.HISTORY_DIR && existsSync(snap)) { try { previous = JSON.parse(await readFile(snap, 'utf8')); } catch {} }
  if (!previous && PREVIOUS_SITE) { try { previous = await fetchRetry(PREVIOUS_SITE + 'data/community.json', {tries: 2}); } catch {} }
  if (SOURCE_DIR) return existsSync(SOURCE_DIR + '/community.json') ? JSON.parse(await readFile(SOURCE_DIR + '/community.json', 'utf8')) : (previous || {decks: []});
  try {
    const result = await loadCommunity(catalog, previous);
    if (result.decks.length) return result;
    throw new Error('no community decks');
  } catch (error) {
    log('community decks unavailable:', error.message);
    return previous || {fetchedAt: null, decks: []};
  }
}
const [prices, index, decks, community] = await Promise.all([loadPrices(catalog), buildIndex(catalog), decksOrPrevious(catalog), communityOrPrevious(catalog)]);
log(`community: ${community.decks.length} decks`);
log(`prices: ${Object.keys(prices.prices).length} cards · index: ${index.meta.codes.length} images, ${index.meta.failed.length} failed, ${Object.keys(index.meta.groups).length} look-alike groups`);

await rm(OUT, {recursive: true, force: true});
await cp('public', OUT, {recursive: true});
await mkdir(OUT + '/data', {recursive: true});
await writeFile(OUT + '/data/catalog.json', JSON.stringify(catalog));
await writeFile(OUT + '/data/prices.json', JSON.stringify(prices));
await writeFile(OUT + '/data/decks.json', JSON.stringify(decks));
await writeFile(OUT + '/data/community.json', JSON.stringify(community));
// Snapshot of today's catalogue and tournament decks on the "data" branch, so the deck generator's
// ranking tests (tests/builder-ranking.mjs) can run on real data outside GitHub Pages.
if (HISTORY_DIR) {
  await mkdir(HISTORY_DIR + '/snapshot', {recursive: true});
  const slim = {version: catalog.version, cards: catalog.cards.map(({code, name, type, supertype, domain, rarity, text, cmid, cost, might, power, tags, banned, promo, hasNormal, hasFoil}) =>
    ({code, name, type, supertype, domain, rarity, text, cmid, cost, might, power, tags, banned, promo, hasNormal, hasFoil}))};
  await writeFile(HISTORY_DIR + '/snapshot/catalog.json', JSON.stringify(slim));
  await writeFile(HISTORY_DIR + '/snapshot/decks.json', JSON.stringify(decks));
  await writeFile(HISTORY_DIR + '/snapshot/community.json', JSON.stringify(community));
  await writeFile(HISTORY_DIR + '/snapshot/prices.json', JSON.stringify({exchangeRate: prices.exchangeRate, prices: prices.prices}));
}
const history = await buildHistory(catalog, prices).catch(error => { log('history failed:', error.message); return null; });
if (history) {
  await mkdir(OUT + '/data/history', {recursive: true});
  await writeFile(OUT + '/data/history/index.json', JSON.stringify(history.index));
  for (const [set, data] of Object.entries(history.bySet)) await writeFile(`${OUT}/data/history/${set}.json`, JSON.stringify(data));
  log(`price history: ${history.index.dates.length} days, ${history.index.sets.length} sets`);
}
await writeFile(OUT + '/data/index.json', JSON.stringify(index.meta));
await writeFile(OUT + '/data/index.bin', index.bin);
await writeFile(OUT + '/.nojekyll', '');

// Service worker: inject the version and the list of files to keep offline.
async function listFiles(dir, prefix = '') {
  const {readdir} = await import('node:fs/promises');
  const out = [];
  for (const entry of await readdir(dir, {withFileTypes: true})) {
    const rel = prefix + entry.name;
    if (entry.isDirectory()) out.push(...await listFiles(dir + '/' + entry.name, rel + '/'));
    else if (!/^(sw\.js|\.nojekyll|data\/index\.bin|gyujtemeny\.csv)$/.test(rel)) out.push(rel);
  }
  return out;
}
const shell = ['./', ...(await listFiles(OUT))];
const buildId = createHash('sha256').update(JSON.stringify([catalog.version, index.meta.version, prices.checkedAt, Date.now()])).digest('hex').slice(0, 10);
const sw = (await readFile(OUT + '/sw.js', 'utf8')).replaceAll('__BUILD__', buildId).replaceAll('__SHELL__', JSON.stringify(shell));
await writeFile(OUT + '/sw.js', sw);
log(`done in ${((Date.now() - started) / 1000).toFixed(1)}s → ${OUT}/`);
