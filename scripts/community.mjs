// Trending community decklists from RiftAtlas (riftatlas.com/decks), resolved to card codes.
// The trending lists only render with JavaScript, so they are read with the headless Chrome that
// GitHub's runners ship with (playwright-core, no browser download). Each deck page is server-rendered
// and read with plain HTTP. Decks already seen are reused from yesterday's snapshot, so a normal day
// costs about one listing page per legend plus a handful of new deck pages.
import {existsSync} from 'node:fs';

const BASE = 'https://riftatlas.com';
const PER_LEGEND = Number(process.env.COMMUNITY_PER_LEGEND || 24);
const MAX_FETCH = Number(process.env.COMMUNITY_MAX_FETCH || 700);
const log = (...args) => console.log('[community]', ...args);
const pause = ms => new Promise(r => setTimeout(r, ms));
const MONTHS = {jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11};

// "Kai'Sa - Daughter of the Void" (catalogue) and "Kai'Sa, Daughter of the Void" (RiftAtlas) → same key.
export const cardKey = name => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase()
  .replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
export const legendSlug = name => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase()
  .replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const unescape = s => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"');

async function page(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(30000),
        headers: {'User-Agent': 'kp-scan personal collection site (github.com/JustKopi/kp-scan)', 'Accept': 'text/html'},
      });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return await response.text();
    } catch (error) {
      if (attempt === 3) throw error;
      await pause(1500 * attempt);
    }
  }
}

// Base printing per card name: no promo, shortest code.
function nameIndex(catalog) {
  const byKey = new Map();
  for (const card of catalog.cards) {
    const key = cardKey(card.name);
    const best = byKey.get(key);
    const rank = c => (c.promo ? 1000 : 0) + c.code.length;
    if (!best || rank(card) < rank(best)) byKey.set(key, card);
  }
  return byKey;
}

// "Dec 20" (listing) → ISO date; a date after today belongs to last year.
export function listingDate(text, now = new Date()) {
  const m = String(text || '').match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:,\s*(\d{4}))?/i);
  if (!m) return null;
  const month = MONTHS[m[1].slice(0, 3).toLowerCase()];
  let year = m[3] ? Number(m[3]) : now.getUTCFullYear();
  let date = new Date(Date.UTC(year, month, Number(m[2])));
  if (!m[3] && date - now > 2 * 86400000) date = new Date(Date.UTC(year - 1, month, Number(m[2])));
  return date.toISOString().slice(0, 10);
}

// The deck page's "Buy this deck" link lists every card in order: legend, champion, main deck,
// battlefields, runes, sideboard ("3 Carrion Dredger||2 Falling Star||…").
export function parseDeckPage(html, byKey) {
  const text = unescape(html);
  const m = text.match(/tcgplayer\.com\/c\/[^"'\s]*?[?&]u=([^"'&\s]+)/) || text.match(/(https?%3A%2F%2Fwww\.tcgplayer\.com%2Fmassentry[^"'&\s]+)/);
  if (!m) return null;
  let inner;
  try { inner = decodeURIComponent(m[1]); } catch { return null; }
  const c = inner.match(/[?&]c=([^&]+)/);
  if (!c) return null;
  let list;
  try { list = decodeURIComponent(c[1].replace(/\+/g, ' ')); } catch { return null; }
  const entries = list.split('||').map(s => s.trim()).filter(Boolean).map(s => {
    const e = s.match(/^(\d+)\s+(.+)$/);
    return e ? {count: Number(e[1]), name: e[2].trim()} : null;
  }).filter(Boolean);
  const unknown = [];
  const resolved = entries.map(e => {
    const card = byKey.get(cardKey(e.name));
    if (!card) unknown.push(e.name);
    return card ? {card, count: e.count} : null;
  });
  if (unknown.length > 2) return {unknown};
  const isRune = card => /rune/i.test(card.type || '');
  const lastRune = resolved.reduce((last, r, i) => (r && isRune(r.card) ? i : last), -1);
  const main = new Map(), side = new Map();
  let legend = null, champion = null;
  resolved.forEach((r, i) => {
    if (!r) return;
    if (/legend/i.test(r.card.type || '')) { legend = r.card.code; }
    else if (i === 1 && !champion && /unit/i.test(r.card.type || '')) champion = r.card.code;
    const target = lastRune >= 0 && i > lastRune ? side : main;
    target.set(r.card.code, (target.get(r.card.code) || 0) + r.count);
  });
  const title = (text.match(/<title>([^<]*)<\/title>/)?.[1] || '').replace(/\s*\|\s*RiftAtlas.*$/i, '').trim();
  return {legend, champion, cards: [...main], sideboard: [...side], title, unknown};
}

async function openBrowser() {
  const {chromium} = await import('playwright-core');
  const candidates = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium-browser', '/usr/bin/chromium'].filter(Boolean);
  const executablePath = candidates.find(p => existsSync(p));
  if (!executablePath) throw new Error('no Chrome found');
  return chromium.launch({executablePath, headless: true, args: ['--no-sandbox']});
}

// One trending list (optionally for one legend), up to `limit` decks, read from the page's own cards.
async function readListing(browserPage, url, limit) {
  await browserPage.goto(url, {waitUntil: 'domcontentloaded', timeout: 45000});
  const ready = () => browserPage.waitForFunction(() =>
    document.querySelector('article a[href^="/decks/community/"]') || /no (community )?decks/i.test(document.body.innerText),
    null, {timeout: 25000});
  await ready().catch(() => {});
  const read = () => browserPage.evaluate(() => [...document.querySelectorAll('article')].map(article => {
    const link = article.querySelector('a[href^="/decks/community/"]');
    if (!link) return null;
    // Each count is written out several times (visible, raw, screen-reader label); read the one leaf
    // element that says exactly "1,234 clones", never the glued-together text.
    const leaf = [...article.querySelectorAll('span, div, p')].find(el => !el.children.length && /^\s*[\d,]+\s+clones?\s*$/i.test(el.textContent || ''));
    const labelled = article.querySelector('[aria-label$="clones" i], [title$="clones" i]');
    const clonesText = leaf?.textContent || labelled?.getAttribute('aria-label') || labelled?.getAttribute('title') || '';
    const like = article.querySelector('button[aria-label*="Like" i], button[title*="Like" i]');
    const paragraphs = [...article.querySelectorAll('p')].map(p => p.textContent.trim());
    return {
      id: link.getAttribute('href').split('/').pop().split('#')[0],
      title: (article.querySelector('h3')?.textContent || '').trim(),
      clones: Number((clonesText.match(/([\d,]+)/)?.[1] || '0').replace(/,/g, '')),
      likes: like ? Number((like.textContent.match(/\d[\d,]*/)?.[0] || '0').replace(/,/g, '')) : 0,
      dateText: paragraphs.find(p => /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d/.test(p)) || '',
    };
  }).filter(Boolean));
  let items = await read();
  for (let round = 0; items.length < limit && round < 3; round++) {
    const more = browserPage.getByRole('button', {name: /show more/i});
    if (!(await more.count())) break;
    const before = items.length;
    await more.first().click().catch(() => {});
    await browserPage.waitForFunction(n => document.querySelectorAll('article a[href^="/decks/community/"]').length > n, before, {timeout: 15000}).catch(() => {});
    items = await read();
    if (items.length === before) break;
  }
  const seen = new Set();
  return items.filter(i => !seen.has(i.id) && seen.add(i.id)).slice(0, limit);
}

export async function loadCommunity(catalog, previous = null) {
  const byKey = nameIndex(catalog);
  const legends = new Map();
  for (const card of catalog.cards) {
    if (!/legend/i.test(card.type || '') || card.promo) continue;
    const slug = legendSlug(card.name);
    if (!legends.has(slug)) legends.set(slug, card.code);
  }
  const cache = new Map((previous?.decks || []).map(d => [d.id, d]));
  const browser = await openBrowser();
  const listed = new Map(); // id → listing info + trending position
  try {
    const context = await browser.newContext({userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36 kp-scan', viewport: {width: 1280, height: 1600}});
    const browserPage = await context.newPage();
    for (const [slug, legendCode] of legends) {
      let items = [];
      try { items = await readListing(browserPage, `${BASE}/decks?legend=${slug}`, PER_LEGEND); }
      catch (error) { log('listing failed', slug, error.message); continue; }
      items.forEach((item, position) => {
        if (!listed.has(item.id)) listed.set(item.id, {...item, legendSlug: slug, legendCode, position});
      });
      await pause(400);
    }
  } finally {
    await browser.close();
  }
  log(`${listed.size} trending decks listed for ${legends.size} legends`);
  if (!listed.size) throw new Error('no community decks listed');

  const decks = [];
  let fetched = 0, failed = 0, rejected = 0;
  const now = new Date();
  for (const item of listed.values()) {
    const date = listingDate(item.dateText, now);
    const base = {id: item.id, title: item.title, clones: item.clones, likes: item.likes, date, position: item.position, url: `${BASE}/decks/community/${item.id}`};
    const old = cache.get(item.id);
    if (old && old.date === date && old.cards?.length) { decks.push({...old, ...base}); continue; }
    if (item.clones < 2 && item.likes < 1) { rejected++; continue; } // nobody else uses it yet
    if (fetched >= MAX_FETCH) { if (old?.cards?.length) decks.push({...old, ...base}); continue; }
    fetched++;
    let parsed;
    try { parsed = parseDeckPage(await page(base.url), byKey); }
    catch (error) { failed++; if (old?.cards?.length) decks.push({...old, ...base}); continue; }
    await pause(250);
    if (!parsed || !parsed.cards) { failed++; continue; }
    const mainCount = parsed.cards.reduce((n, [code, count]) => {
      const card = catalog.cards.find(c => c.code === code);
      return /legend|rune|battlefield/i.test(card?.type || '') ? n : n + count;
    }, 0);
    if (!parsed.legend || parsed.legend !== item.legendCode && legendSlug(catalog.cards.find(c => c.code === parsed.legend)?.name) !== item.legendSlug || mainCount < 38) { rejected++; continue; }
    decks.push({...base, title: base.title || parsed.title, legend: parsed.legend, champion: parsed.champion, cards: parsed.cards, sideboard: parsed.sideboard});
  }
  log(`${decks.length} community decks · ${fetched} pages read · ${failed} failed · ${rejected} skipped`);
  return {fetchedAt: now.toISOString(), source: BASE + '/decks', decks};
}
