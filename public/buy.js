// Simple redirect: buy.html?c=<card code> (or ?n=<card name>) → the Cardmarket page of the cheapest
// printing of that card. Lets every card row link to "where to buy it" with one short, stable URL.
import * as store from './store.js';

const params = new URLSearchParams(location.search);
const code = (params.get('c') || '').trim().toUpperCase();
const wanted = (params.get('n') || '').trim();
const key = name => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/\s+/g, ' ').trim();
const searchUrl = name => 'https://www.cardmarket.com/en/Riftbound/Products/Search?searchString=' + encodeURIComponent(name);
let en = false;
try { en = localStorage.getItem('riftbound-language') === 'en'; } catch {}

async function target() {
  const catalog = await store.loadCatalog();
  const prices = await store.loadPrices().then(p => p.prices || {}).catch(() => ({}));
  const card = catalog.cards.find(c => c.code.toUpperCase() === code) || catalog.cards.find(c => key(c.name) === key(wanted));
  if (!card) return wanted ? searchUrl(wanted) : null;
  const name = key(card.name);
  let best = null;
  for (const c of catalog.cards) {
    if (key(c.name) !== name || !c.url) continue;
    const [trend, foil] = prices[c.cmid] || [];
    const price = [c.hasNormal !== false ? trend : null, c.hasFoil !== false ? foil : null].filter(v => v > 0).sort((a, b) => a - b)[0];
    if (price != null && (!best || price < best.price)) best = {url: c.url, price};
  }
  return best?.url || card.url || searchUrl(card.name.replace(/\s*\([^)]*\)\s*$/, ''));
}

const msg = document.getElementById('msg'), go = document.getElementById('go');
if (en) { document.documentElement.lang = 'en'; msg.textContent = 'Opening Cardmarket…'; go.textContent = 'Open it manually'; }
target().then(url => {
  if (!url) { msg.textContent = en ? 'Card not found.' : 'Nem találom ezt a lapot.'; return; }
  go.href = url;
  location.replace(url);
}).catch(() => {
  if (wanted || code) location.replace(searchUrl(wanted || code));
});
