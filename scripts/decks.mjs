// Recent tournament decklists from RiftAtlas (riftatlas.com/events), decoded to card codes.
// Runs inside the daily build; personal use, a few dozen polite requests a day.
import {decodeDeck} from '../public/deckcode.js';

const BASE = 'https://riftatlas.com';
const MAX_EVENTS = Number(process.env.DECK_EVENTS || 30);
const log = (...args) => console.log('[decks]', ...args);
const pause = ms => new Promise(r => setTimeout(r, ms));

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

const unescape = s => s.replace(/&amp;/g, '&').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\\u0026/g, '&');
const text = html => unescape(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

export async function loadDecks(catalog) {
  const byCode = new Map(catalog.cards.map(card => [card.code.toUpperCase(), card]));
  const listing = await page(BASE + '/events');
  const slugs = [...new Set([...unescape(listing).matchAll(/\/events\/([a-z0-9][a-z0-9-]{2,120})(?=["'?#/\s])/g)].map(m => m[1]))]
    .slice(0, MAX_EVENTS);
  log(`${slugs.length} events listed`);
  if (!slugs.length) log('listing sample:', listing.slice(0, 600).replace(/\s+/g, ' '));
  const events = [], decks = [];
  let undecodable = 0, unknownCards = new Set();
  for (const slug of slugs) {
    let html;
    try { html = unescape(await page(`${BASE}/events/${slug}`)); }
    catch (error) { log('event failed', slug, error.message); continue; }
    const name = text(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1] || html.match(/<title>([^<]*)<\/title>/)?.[1] || slug).replace(/\s*[|·-]\s*RiftAtlas.*$/i, '');
    const date = html.match(/<time[^>]*datetime="([^"]+)"/)?.[1] || null;
    events.push({slug, name, date, url: `${BASE}/events/${slug}`});
    const seen = new Set();
    for (const m of html.matchAll(/decks\/view\?([^"'<>\s]+)/g)) {
      const params = new URLSearchParams(m[1]);
      const code = params.get('code');
      if (!code || seen.has(code)) continue;
      seen.add(code);
      let deck;
      try { deck = decodeDeck(code); } catch { undecodable++; continue; }
      const resolve = list => list.map(({code: c, count}) => {
        const card = byCode.get(c.toUpperCase());
        if (!card) unknownCards.add(c);
        return card ? [card.code, count] : null;
      }).filter(Boolean);
      const cards = resolve(deck.main);
      if (cards.length < 5) continue;
      const legendCode = cards.map(([c]) => byCode.get(c.toUpperCase())).find(card => /legend/i.test(card?.type || ''))?.code || null;
      decks.push({
        code, event: slug, rank: Number(params.get('rank')) || null,
        player: (params.get('name') || '').split(' · ')[0].trim() || null,
        legend: legendCode, champion: deck.champion, cards, sideboard: resolve(deck.sideboard),
      });
    }
    await pause(300);
  }
  log(`${decks.length} decks from ${events.length} events · ${undecodable} undecodable · ${unknownCards.size} unknown card codes${unknownCards.size ? ' e.g. ' + [...unknownCards].slice(0, 5).join(', ') : ''}`);
  return {fetchedAt: new Date().toISOString(), source: BASE, events, decks};
}
