// Kopi Riftbound – backend (Cloudflare Worker, R2 binding: BUCKET).
// `staticAssets` is generated from public/ by scripts/build.mjs and prepended to this file.

const baseData = JSON.parse(staticAssets['/data.json'].body);
const finishCatalog = JSON.parse(staticAssets['/finishes.json'].body);
const baseCards = new Map(baseData.cards.map(card => [card.id, card]));

const KEYS = {
  collection: 'collections/shared-v2.json',
  legacyCollection: 'collections/shared.json',
  prices: 'prices/cardmarket-riftbound-trend-huf.json',
  catalog: 'catalog/dotgg-v1.json',
  scanIndex: 'scan/index-v1.json',
};
const EXCHANGE_RATE_SOURCE = 'https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const CATALOG_MAX_AGE = 24 * 60 * 60 * 1000;
const MAX_IMPORT_BYTES = 2_000_000;
const MAX_INDEX_BYTES = 16_000_000;
const MAX_OPS_PER_REQUEST = 200;
const OP_LOG_LIMIT = 3000;
const IMAGE_HOSTS = [/^static\.dotgg\.gg$/, /(^|\.)dotgg\.gg$/, /^cmsassets\.rgpub\.io$/];

class RequestError extends Error {
  constructor(status, message, code, details) {
    super(message);
    Object.assign(this, {status, code, details});
  }
}

const json = (data, status = 200, headers = {}) =>
  Response.json(data, {status, headers: {'Cache-Control': 'private, no-store', ...headers}});

async function upstreamJSON(url, timeout = 20000) {
  const response = await fetch(url, {signal: AbortSignal.timeout(timeout), cache: 'no-cache'});
  if (!response.ok) throw new RequestError(502, 'Az adatforrás jelenleg nem érhető el.', 'upstreamUnavailable');
  return response.json();
}

async function readJSON(bucket, key) {
  const object = await bucket.get(key);
  return {object, value: object ? await object.json() : null};
}

// Optimistic concurrency on one R2 object. `update(previous)` returns {next, result};
// next === null means "nothing to write".
async function updateJSON(bucket, key, update) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const {object, value} = await readJSON(bucket, key);
    const {next, result} = await update(value);
    if (!next) return result;
    const onlyIf = new Headers(object ? {'If-Match': object.httpEtag} : {'If-None-Match': '*'});
    if (await bucket.put(key, JSON.stringify(next), {onlyIf})) return result;
  }
  throw new RequestError(409, 'A gyűjtemény éppen frissül. Próbáld újra.', 'busyCollection');
}

/* ---------- identity ---------- */

function ownerId(request, env) {
  const email = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  const owner = String(env.COLLECTION_OWNER_EMAIL || '').trim().toLowerCase();
  if (!email || !owner || email !== owner) return null;
  return request.headers.get('oai-authenticated-user-id') || email;
}

function requireOwner(request, env) {
  const id = ownerId(request, env);
  if (!id) throw new RequestError(403, 'Ezt csak a gyűjtemény tulajdonosa teheti meg.', 'ownerOnly');
  return id;
}

/* ---------- catalog (DotGG) ---------- */

const normalizeCode = code => String(code || '').trim().toUpperCase(); // comparison key

function catalogEntry(row) {
  const cmid = /^\d+$/.test(String(row.cmid ?? '')) ? String(row.cmid) : '';
  const link = String(row.cmurl || '');
  const types = Array.isArray(row.type) ? row.type : [row.type].filter(Boolean);
  const flags = finishCatalog[row.id] || [];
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
  };
}

async function refreshCatalog(bucket) {
  const upstream = await upstreamJSON(baseData.catalogApi, 25000);
  if (!Array.isArray(upstream)) throw new RequestError(502, 'A kártyakatalógus most nem olvasható.', 'invalidCatalog');
  const cards = upstream.filter(row => row?.id && (Array.isArray(row.type) ? row.type.length : row.type))
    .map(catalogEntry).filter(card => card.image);
  if (!cards.length) throw new RequestError(502, 'A kártyakatalógus üres.', 'invalidCatalog');
  const version = await digest(cards.map(card => card.code + '|' + card.image).sort().join('\n'));
  const value = {fetchedAt: new Date().toISOString(), version, cards};
  await bucket.put(KEYS.catalog, JSON.stringify(value));
  return value;
}

async function getCatalog(bucket, {force = false} = {}) {
  const {value} = await readJSON(bucket, KEYS.catalog);
  const fresh = value && Date.now() - Date.parse(value.fetchedAt) < CATALOG_MAX_AGE;
  if (value && fresh && !force) return value;
  try { return await refreshCatalog(bucket); }
  catch (error) {
    if (value) return value; // stale but usable
    throw error;
  }
}

async function digest(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(hash)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ---------- collection ---------- */
// Stored document: {version: 2, cards: [card overrides], ops: [recent op ids], updatedAt}

const codeOf = card => normalizeCode(card.code || String(card.id).replace(/-\d+$/, ''));

async function readCollection(bucket) {
  const {value} = await readJSON(bucket, KEYS.collection);
  if (value) return value;
  const legacy = await readJSON(bucket, KEYS.legacyCollection);
  return {version: 2, cards: Array.isArray(legacy.value) ? legacy.value : [], ops: [], updatedAt: null};
}

// The first write after the upgrade migrates the legacy array (left untouched as a backup).
async function updateCollection(bucket, update) {
  return updateJSON(bucket, KEYS.collection, async stored => {
    let doc = stored;
    if (!doc) {
      const legacy = await readJSON(bucket, KEYS.legacyCollection);
      doc = {version: 2, cards: Array.isArray(legacy.value) ? legacy.value : [], ops: [], updatedAt: null};
    }
    const result = await update(doc);
    if (!result.dirty) return {next: null, result: result.result};
    doc.updatedAt = new Date().toISOString();
    doc.ops = doc.ops.slice(-OP_LOG_LIMIT);
    return {next: doc, result: result.result};
  });
}

function finishFlags(card) {
  const flags = finishCatalog[card.code] || finishCatalog[codeOf(card)] || [];
  return {hasNormal: card.hasNormal ?? flags[0], hasFoil: card.hasFoil ?? flags[1]};
}

function materialize(overrides) {
  const merged = new Map(baseCards);
  for (const card of overrides) merged.set(card.id, card);
  return [...merged.values()].filter(card => card.normal || card.foil).map(card => ({
    ...card, ...finishFlags(card), normal: card.normal || 0, foil: card.foil || 0,
    normalPrice: baseCards.get(card.id)?.normalPrice ?? null,
    foilPrice: baseCards.get(card.id)?.foilPrice ?? null,
  }));
}

// Riftbuddy-style ids are "<code>-<set size>", e.g. ven-001-166. New cards reuse the set size
// seen in the collection so a later Riftbuddy import merges instead of duplicating.
function idForCode(code, known) {
  const lower = code.toLowerCase();
  for (const card of known.values()) if (codeOf(card) === code) return card.id;
  const set = lower.split('-')[0];
  const sizes = new Map();
  for (const card of known.values()) {
    const match = String(card.id).match(/^([a-z0-9]+)-\d+-(\d+)$/);
    if (match && match[1] === set) sizes.set(match[2], (sizes.get(match[2]) || 0) + 1);
  }
  const size = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return /^[a-z0-9]+-\d+$/.test(lower) && size ? lower + '-' + size : lower;
}

function validateOps(input) {
  const ops = Array.isArray(input?.ops) ? input.ops : null;
  if (!ops || !ops.length || ops.length > MAX_OPS_PER_REQUEST) {
    throw new RequestError(400, 'Érvénytelen kérés.', 'invalidOps');
  }
  return ops.map(op => {
    const opId = String(op?.opId || '');
    const code = String(op?.code || '').trim();
    if (!/^[\w-]{6,64}$/.test(opId) || !/^[A-Z0-9]+(-[A-Z0-9*]+)+$/i.test(code) || code.length > 40) {
      throw new RequestError(400, 'Érvénytelen kártya: ' + code.slice(0, 40), 'invalidCard', {id: code.slice(0, 40)});
    }
    if (op.set) {
      const {normal, foil} = op.set;
      if (![normal, foil].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 100000)) {
        throw new RequestError(400, 'Érvénytelen darabszám.', 'invalidCount');
      }
      return {opId, code, set: {normal, foil}};
    }
    const finish = op.finish === 'foil' ? 'foil' : 'normal';
    const delta = Number(op.delta);
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100) {
      throw new RequestError(400, 'Érvénytelen darabszám.', 'invalidCount');
    }
    return {opId, code, finish, delta};
  });
}

async function applyOps(request, bucket) {
  const ops = validateOps(await readBody(request, 200_000));
  const needCatalog = ops.some(op => ![...baseCards.values()].some(card => codeOf(card) === normalizeCode(op.code)));
  const catalog = needCatalog ? await getCatalog(bucket) : null;
  const catalogByCode = new Map((catalog?.cards || []).map(card => [normalizeCode(card.code), card]));

  return updateCollection(bucket, doc => {
    const overrides = new Map(doc.cards.map(card => [card.id, card]));
    const known = new Map([...baseCards, ...overrides]);
    const seen = new Set(doc.ops);
    const changed = new Map();
    const unknown = [];
    let applied = 0;
    let duplicates = 0;
    const now = new Date().toISOString();
    for (const op of ops) {
      if (seen.has(op.opId)) { duplicates++; continue; }
      const id = idForCode(normalizeCode(op.code), known);
      const existing = known.get(id);
      const fromCatalog = catalogByCode.get(normalizeCode(op.code));
      const template = existing || (fromCatalog && {id, ...fromCatalog});
      if (!template) { unknown.push(op.code); continue; }
      const next = {...template, id, normal: template.normal || 0, foil: template.foil || 0, updatedAt: now};
      if (op.set) Object.assign(next, op.set);
      else next[op.finish] = Math.max(0, next[op.finish] + op.delta);
      overrides.set(id, next);
      known.set(id, next);
      changed.set(id, next);
      seen.add(op.opId);
      doc.ops.push(op.opId);
      applied++;
    }
    doc.cards = [...overrides.values()];
    // Changed cards are returned even at zero copies so the client can drop them.
    const cards = [...changed.values()].map(card => ({...card, ...finishFlags(card), normalPrice: null, foilPrice: null}));
    return {dirty: applied > 0, result: {applied, duplicates, unknown, cards}};
  });
}

function importRecords(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RequestError(400, 'Riftbuddy gyűjteményexportot válassz.', 'wrongImport');
  }
  const entries = Object.entries(input);
  if (!entries.length || entries.length > 5000) {
    throw new RequestError(400, 'Az export üres vagy túl nagy.', 'invalidImportCount');
  }
  return entries.map(([id, entry]) => {
    if (!/^[a-z0-9]+(?:-[a-z0-9*]+)+$/i.test(id) || id.length > 64
      || ![entry?.normal, entry?.foil].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 100000)) {
      throw new RequestError(400, 'Érvénytelen kártya vagy darabszám: ' + id.slice(0, 64), 'invalidImportCard', {id: id.slice(0, 64)});
    }
    const updatedAt = entry.updated_at == null ? null : String(entry.updated_at);
    if (updatedAt && !Number.isFinite(Date.parse(updatedAt))) {
      throw new RequestError(400, 'Érvénytelen módosítási idő: ' + id, 'invalidImportDate', {id});
    }
    return {id: id.toLowerCase(), normal: entry.normal, foil: entry.foil, updatedAt};
  });
}

async function importRiftbuddy(request, bucket) {
  const imported = importRecords(await readBody(request, MAX_IMPORT_BYTES));
  const before = await readCollection(bucket);
  const known = new Map([...baseCards, ...before.cards.map(card => [card.id, card])]);
  const byCode = new Map([...known.values()].map(card => [codeOf(card), card.id]));
  // A card added by the scanner may carry a code-only id; map Riftbuddy ids onto it.
  for (const record of imported) {
    if (known.has(record.id)) continue;
    const existing = byCode.get(normalizeCode(record.id.replace(/-\d+$/, '')));
    if (existing) record.id = existing;
  }
  const missing = imported.filter(record => !known.has(record.id));
  const additions = new Map();
  if (missing.length) {
    const catalog = await getCatalog(bucket);
    const byCatalogCode = new Map(catalog.cards.map(card => [normalizeCode(card.code), card]));
    const unknown = [];
    for (const record of missing) {
      const card = byCatalogCode.get(normalizeCode(record.id)) || byCatalogCode.get(normalizeCode(record.id.replace(/-\d+$/, '')));
      if (card) additions.set(record.id, {id: record.id, ...card});
      else unknown.push(record.id);
    }
    if (unknown.length) {
      const ids = unknown.slice(0, 8).join(', ');
      const remaining = unknown.length - Math.min(unknown.length, 8);
      throw new RequestError(422, 'Nem található a katalógusban: ' + ids, 'missingCards', {ids, remaining});
    }
  }
  return updateCollection(bucket, doc => {
    const overrides = new Map(doc.cards.map(card => [card.id, card]));
    const counts = {added: 0, changed: 0, removed: 0, skipped: 0};
    let dirty = false;
    for (const record of imported) {
      const existing = overrides.get(record.id) || baseCards.get(record.id);
      if (record.updatedAt && existing?.updatedAt && Date.parse(record.updatedAt) < Date.parse(existing.updatedAt)) {
        counts.skipped++;
        continue;
      }
      const template = existing || additions.get(record.id);
      const wasOwned = (existing?.normal || 0) + (existing?.foil || 0) > 0;
      const owned = record.normal + record.foil > 0;
      const quantityChanged = record.normal !== (existing?.normal || 0) || record.foil !== (existing?.foil || 0);
      const updatedAt = record.updatedAt || existing?.updatedAt || null;
      if (!quantityChanged && (!existing || updatedAt === existing.updatedAt)) continue;
      if (!wasOwned && owned) counts.added++;
      else if (wasOwned && !owned) counts.removed++;
      else if (quantityChanged) counts.changed++;
      overrides.set(record.id, {...template, ...record, updatedAt});
      dirty = true;
    }
    doc.cards = [...overrides.values()];
    return {dirty, result: {cards: materialize(doc.cards), ...counts}};
  });
}

async function readBody(request, limit) {
  if (Number(request.headers.get('content-length')) > limit) {
    throw new RequestError(413, 'A kérés túl nagy.', 'fileTooLarge');
  }
  const source = await request.text();
  if (source.length > limit) throw new RequestError(413, 'A kérés túl nagy.', 'fileTooLarge');
  try { return JSON.parse(source); }
  catch { throw new RequestError(400, 'A fájl nem érvényes JSON.', 'invalidJson'); }
}

/* ---------- prices ---------- */

async function getExchangeRate() {
  try {
    const response = await fetch(EXCHANGE_RATE_SOURCE, {signal: AbortSignal.timeout(9000)});
    if (!response.ok) return null;
    const xml = await response.text();
    const date = xml.match(/\btime=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
    const huf = Number(xml.match(/\bcurrency=['"]HUF['"]\s+rate=['"]([\d.]+)['"]/)?.[1]);
    return date && Number.isFinite(huf) && huf > 0 ? {date, huf} : null;
  } catch {
    return null;
  }
}

async function refreshPrices(bucket) {
  const [guide, rate] = await Promise.all([upstreamJSON(baseData.priceSource), getExchangeRate()]);
  if (!Number.isFinite(Date.parse(guide.createdAt)) || !Array.isArray(guide.priceGuides)) {
    throw new RequestError(502, 'A Cardmarket árlistája nem értelmezhető.', 'invalidGuide');
  }
  // Keep only what the site needs: idProduct, trend, trend-foil.
  const slim = {
    createdAt: guide.createdAt,
    priceGuides: guide.priceGuides.map(p => ({idProduct: p.idProduct, trend: p.trend ?? null, 'trend-foil': p['trend-foil'] ?? null})),
  };
  return updateJSON(bucket, KEYS.prices, previous => {
    const next = {
      checkedAt: new Date().toISOString(),
      kind: 'cardmarket-trend',
      guide: previous && Date.parse(previous.guide.createdAt) > Date.parse(slim.createdAt) ? previous.guide : slim,
      exchangeRate: rate && (!previous?.exchangeRate || rate.date >= previous.exchangeRate.date)
        ? rate : previous?.exchangeRate ?? null,
    };
    return {next, result: next};
  });
}

/* ---------- scanner support ---------- */

async function cardImage(bucket, code, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request('https://card-image.cache/' + code);
  const hit = cache && await cache.match(cacheKey);
  if (hit) return hit;
  const catalog = await getCatalog(bucket);
  const card = catalog.cards.find(entry => normalizeCode(entry.code) === code)
    || [...baseCards.values()].find(entry => codeOf(entry) === code);
  if (!card?.image) throw new RequestError(404, 'Nincs ilyen lap.', 'unknownCard');
  const url = new URL(card.image);
  if (url.protocol !== 'https:' || !IMAGE_HOSTS.some(host => host.test(url.hostname))) {
    throw new RequestError(502, 'Nem engedélyezett képforrás.', 'imageSource');
  }
  const upstream = await fetch(url, {signal: AbortSignal.timeout(15000)});
  if (!upstream.ok) throw new RequestError(502, 'A kártyakép nem tölthető le.', 'imageUnavailable');
  const response = new Response(upstream.body, {headers: {
    'Content-Type': upstream.headers.get('Content-Type') || 'image/webp',
    'Cache-Control': 'public, max-age=604800, immutable',
  }});
  if (cache) {
    const copy = response.clone();
    const put = cache.put(cacheKey, copy).catch(() => {});
    ctx?.waitUntil ? ctx.waitUntil(put) : await put;
  }
  return response;
}

async function putScanIndex(request, bucket) {
  const body = await readBody(request, MAX_INDEX_BYTES);
  if (body?.format !== 'kopi-scan-index' || !Number.isInteger(body.descriptorVersion)
    || !Array.isArray(body.entries) || body.entries.length > 20000
    || !body.entries.every(e => typeof e?.code === 'string' && typeof e?.d === 'string' && e.d.length < 8000)) {
    throw new RequestError(400, 'Érvénytelen felismerési index.', 'invalidIndex');
  }
  await bucket.put(KEYS.scanIndex, JSON.stringify(body));
  return {saved: body.entries.length};
}

/* ---------- routing ---------- */

async function handleAPI(request, env, path, ctx) {
  const bucket = env.BUCKET;
  if (!bucket) throw new RequestError(503, 'A tárhely jelenleg nem elérhető.', 'storageUnavailable');
  const method = request.method;
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) {
      throw new RequestError(403, 'A művelet csak az oldalról indítható.', 'sameSiteOnly');
    }
  }
  const owner = ownerId(request, env);

  if (method === 'GET' && path === '/api/collection') {
    const doc = await readCollection(bucket);
    return json({
      cards: materialize(doc.cards), updatedAt: doc.updatedAt, canEdit: Boolean(owner),
      priceSource: baseData.priceSource, catalogApi: baseData.catalogApi,
    });
  }
  if (method === 'POST' && path === '/api/collection/apply') {
    requireOwner(request, env);
    return json(await applyOps(request, bucket));
  }
  if (method === 'POST' && path === '/api/collection/import') {
    requireOwner(request, env);
    return json(await importRiftbuddy(request, bucket));
  }
  if (method === 'GET' && path === '/api/catalog') {
    const catalog = await getCatalog(bucket);
    return json(catalog, 200, {'Cache-Control': 'private, max-age=300'});
  }
  if (method === 'POST' && path === '/api/catalog/refresh') {
    requireOwner(request, env);
    return json(await getCatalog(bucket, {force: true}));
  }
  const image = path.match(/^\/api\/card-image\/([A-Za-z0-9*-]{3,40})$/);
  if (method === 'GET' && image) return cardImage(bucket, normalizeCode(image[1]), ctx);
  if (path === '/api/scan/index') {
    if (method === 'GET') {
      const object = await bucket.get(KEYS.scanIndex);
      if (!object) return json({error: 'Még nincs index.', code: 'noIndex'}, 404);
      return new Response(object.body, {headers: {'Content-Type': 'application/json', 'Cache-Control': 'private, no-cache'}});
    }
    if (method === 'PUT') {
      requireOwner(request, env);
      return json(await putScanIndex(request, bucket));
    }
  }
  if (method === 'GET' && path === '/api/prices') {
    const {value} = await readJSON(bucket, KEYS.prices);
    return json(value || await refreshPrices(bucket));
  }
  if (method === 'POST' && path === '/api/prices/refresh') return json(await refreshPrices(bucket));
  return json({error: 'Ismeretlen művelet.', code: 'notFound'}, 404);
}

const PAGE_ROUTES = {'/': '/index.html', '/scan': '/scan.html', '/scan/': '/scan.html'};

export default {
  async fetch(request, env, ctx) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) {
      try { return await handleAPI(request, env, path, ctx); }
      catch (error) {
        if (error instanceof RequestError) {
          return json({error: error.message, code: error.code, details: error.details}, error.status);
        }
        return json({error: 'A művelet most nem sikerült.', code: 'requestFailed'}, 502);
      }
    }
    const asset = staticAssets[PAGE_ROUTES[path] || path];
    if (!asset) return new Response('Nincs ilyen oldal.', {status: 404});
    const body = asset.binary ? Uint8Array.from(atob(asset.body), c => c.charCodeAt(0)) : asset.body;
    const immutable = /\.(webp|png|svg)$/.test(path);
    return new Response(body, {headers: {
      'Content-Type': asset.type,
      'Cache-Control': immutable ? 'public, max-age=86400' : 'private, no-cache',
    }});
  },
};
