// Deckbuilder: RiftAtlas tournament decks and own decks compared with the active profile's collection.
import * as store from './store.js';
import {mountProfiles} from './profiles.js';
import {mountNav} from './nav.js';
import {decodeDeck, extractDeckCode} from './deckcode.js';
import {openCard} from './cardview.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const TEXT = {
  hu: {
    back: '← Gyűjtemény', tabEvents: 'Versenydeckek', tabMine: 'Saját deckek', tabBuilder: 'Generátor', searchDecks: 'Legenda, játékos vagy verseny…',
    sortClosest: 'Legközelebb hozzám', sortRecent: 'Legfrissebb verseny', sortCost: 'Legolcsóbb befejezni', onlyComplete: 'Csak ami teljesen összejön',
    newDeck: 'Új deck', deckName: 'Deck neve', createDeck: 'Deck létrehozása',
    buyLabel: '{name} megvásárlása (Cardmarket)', analyzeOpen: '🔍 Elemzés', cvText: 'A lap szövege', cvBuy: '🛒 Megveszem (Cardmarket)', factCost: '{n} energia', factMight: '{n} Might', factOwned: '{have}/{count} megvan', factPrice: 'darabja ≈ {price}',
    deckSource: 'Illeszd be a RiftAtlas deck linkjét vagy kódját, vagy egy listát (pl. „3 Blade Twirler”). Üresen hagyva üres decket kezdesz.',
    myEmpty: 'Még nincs saját decked. Hozz létre egyet, vagy egy versenydecknél nyomd meg a „Mentés” gombot.',
    addCard: 'Lap hozzáadása a deckhez', searchPlaceholder: 'Név vagy kód…',
    eventsMeta: '{decks} deck {events} versenyről · frissítve: {date} · forrás: RiftAtlas', eventsNone: 'Most nincs elérhető versenydeck-adat.',
    have: '{have} / {need} lap megvan', missing: '{count} hiányzik', cost: 'befejezés ≈ {price}', complete: 'Összejön! ✓',
    rank: '{rank}. hely', details: 'Részletek', hide: 'Bezárás', openAtlas: 'RiftAtlas ↗', save: 'Mentés a sajátjaim közé', saved: 'Elmentve ✓',
    remove: 'Törlés', confirmRemove: 'Biztosan törlöd ezt a decket: {name}?', addCardBtn: '+ Lap', copyList: 'Lista másolása', copied: 'Kimásolva ✓',
    badSource: 'Ezt nem tudtam deckként értelmezni. Tipp: RiftAtlasban nyisd meg a decket, és másold ide a linkjét.',
    unknownLines: '{count} sort nem ismertem fel: {lines}', noMatches: 'Nincs találat',
    legend: 'Legenda', battlefield: 'Csatatér', rune: 'Rúna', unit: 'Egység', spell: 'Varázslat', gear: 'Felszerelés', other: 'Egyéb',
    unnamed: 'Névtelen deck', player: 'játékos',
    curve: 'Energiaköltség-görbe', avgCost: 'Átlagos költség', avgMight: 'Átlagos Might (egységek)', bannedInDeck: '{count} BANNED lap van a deckben – versenyen nem játszható így.',
  },
  en: {
    back: '← Collection', tabEvents: 'Tournament decks', tabMine: 'My decks', tabBuilder: 'Generator', searchDecks: 'Legend, player or event…',
    sortClosest: 'Closest to me', sortRecent: 'Most recent event', sortCost: 'Cheapest to finish', onlyComplete: 'Only decks I can build',
    newDeck: 'New deck', deckName: 'Deck name', createDeck: 'Create deck',
    buyLabel: 'Buy {name} (Cardmarket)', analyzeOpen: '🔍 Analysis', cvText: 'Card text', cvBuy: '🛒 Buy it (Cardmarket)', factCost: '{n} energy', factMight: '{n} Might', factOwned: '{have}/{count} owned', factPrice: '≈ {price} each',
    deckSource: 'Paste a RiftAtlas deck link or code, or a list (e.g. "3 Blade Twirler"). Leave empty for a blank deck.',
    myEmpty: 'No decks yet. Create one, or press "Save" on a tournament deck.',
    addCard: 'Add a card to the deck', searchPlaceholder: 'Name or code…',
    eventsMeta: '{decks} decks from {events} events · updated {date} · source: RiftAtlas', eventsNone: 'No tournament deck data right now.',
    have: '{have} / {need} cards owned', missing: '{count} missing', cost: 'to finish ≈ {price}', complete: 'Buildable! ✓',
    rank: '#{rank}', details: 'Details', hide: 'Close', openAtlas: 'RiftAtlas ↗', save: 'Save to my decks', saved: 'Saved ✓',
    remove: 'Delete', confirmRemove: 'Delete the deck {name}?', addCardBtn: '+ Card', copyList: 'Copy list', copied: 'Copied ✓',
    badSource: 'Could not read that as a deck. Tip: open the deck on RiftAtlas and paste its link here.',
    unknownLines: '{count} lines not recognised: {lines}', noMatches: 'No matches',
    legend: 'Legend', battlefield: 'Battlefield', rune: 'Rune', unit: 'Unit', spell: 'Spell', gear: 'Gear', other: 'Other',
    unnamed: 'Unnamed deck', player: 'player',
    curve: 'Energy cost curve', avgCost: 'Average cost', avgMight: 'Average Might (units)', bannedInDeck: '{count} BANNED cards in this deck – not tournament legal as is.',
  },
};
let lang = navigator.language?.toLowerCase().startsWith('hu') ? 'hu' : 'en';
try { const stored = localStorage.getItem('riftbound-language'); if (stored === 'hu' || stored === 'en') lang = stored; } catch {}
const t = (key, vars = {}) => (TEXT[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k]);

let catalog, byCode, byName, prices = {}, rate = null, owned = new Map(), tournament = {decks: [], events: []};
let tab = location.hash === '#sajat' ? 'mine' : 'events';
const open = new Set();

const nameKey = name => String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
const money = value => {
  if (value == null) return '—';
  let currency = 'EUR';
  try { currency = localStorage.getItem('riftbound-currency') === 'HUF' && rate ? 'HUF' : 'EUR'; } catch {}
  return currency === 'HUF'
    ? new Intl.NumberFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {style: 'currency', currency: 'HUF', maximumFractionDigits: 0}).format(value * rate)
    : new Intl.NumberFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {style: 'currency', currency: 'EUR'}).format(value);
};

// Cheapest single copy among all printings of a card name.
function cheapest(name) {
  let best = null;
  for (const card of byName.get(nameKey(name)) || []) {
    const [trend, foil] = prices[card.cmid] || [];
    for (const v of [card.hasNormal !== false ? trend : null, card.hasFoil !== false ? foil : null]) {
      if (v > 0 && (best == null || v < best)) best = v;
    }
  }
  return best;
}

function typeGroup(card) {
  const type = (card?.type || '').toLowerCase() + ' ' + (card?.supertype || '').toLowerCase();
  for (const key of ['legend', 'battlefield', 'rune', 'unit', 'spell', 'gear']) if (type.includes(key)) return key;
  return 'other';
}

// Any printing of the same card counts (promo, alt art, other set).
function analyse(cards) {
  const need = new Map();
  for (const [code, count] of cards) {
    const card = byCode.get(code.toUpperCase());
    const key = nameKey(card?.name || code);
    const entry = need.get(key) || {key, card, code, count: 0};
    entry.count += count;
    need.set(key, entry);
  }
  let needTotal = 0, haveTotal = 0, cost = 0, unpriced = 0;
  const lines = [];
  for (const entry of need.values()) {
    const have = Math.min(entry.count, owned.get(entry.key) || 0);
    const missing = entry.count - have;
    const price = missing ? cheapest(entry.card?.name || entry.code) : null;
    if (missing) { if (price == null) unpriced++; else cost += price * missing; }
    needTotal += entry.count; haveTotal += have;
    lines.push({...entry, have, missing, price});
  }
  return {lines, need: needTotal, have: haveTotal, missing: needTotal - haveTotal, cost, unpriced,
    percent: needTotal ? Math.floor(haveTotal / needTotal * 100) : 0};
}

function deckCardsHtml(result, {editable = false} = {}) {
  const order = ['legend', 'battlefield', 'unit', 'spell', 'gear', 'rune', 'other'];
  const groups = new Map(order.map(key => [key, []]));
  for (const line of result.lines) groups.get(typeGroup(line.card)).push(line);
  return order.filter(key => groups.get(key).length).map(key => `<div class="deck-group">${esc(t(key))}</div>` +
    groups.get(key).sort((a, b) => (b.missing - a.missing) || String(a.card?.name).localeCompare(String(b.card?.name))).map(line => `
      <div class="deck-card cv-tap${line.missing ? ' missing' : ''}" data-code="${esc(line.card?.code || line.code)}" data-have="${line.have}" data-count="${line.count}" role="button" tabindex="0">
        <img loading="lazy" src="${esc(line.card?.image || '')}" alt="">
        <span class="n">${line.card?.banned ? '<b class="banned-tag">BANNED</b> ' : ''}${esc(line.card?.name || line.code)}</span>
        <span class="have">${line.have}/${line.count}</span>
        ${editable ? `<span class="steps"><button type="button" data-step="-1" data-card="${esc(line.code)}" aria-label="−">−</button><button type="button" data-step="1" data-card="${esc(line.code)}" aria-label="+">+</button></span>`
          : `<span class="cost">${line.missing ? (line.price == null ? '—' : money(line.price * line.missing)) : ''}</span>`}
        ${line.card?.code ? `<a class="buy-link" href="buy.html?c=${encodeURIComponent(line.card.code)}" target="_blank" rel="noopener" aria-label="${esc(t('buyLabel', {name: line.card.name}))}" title="${esc(t('buyLabel', {name: line.card.name}))}">🛒</a>` : ''}
      </div>`).join('')).join('');
}

// Cost curve, card types and domains of the main deck (legend/battlefields/runes left out of the curve).
function statsHtml(result) {
  const curve = new Array(8).fill(0);
  const types = new Map(), domains = new Map();
  let costSum = 0, costCount = 0, units = 0, mightSum = 0;
  for (const line of result.lines) {
    const card = line.card;
    const group = typeGroup(card);
    types.set(group, (types.get(group) || 0) + line.count);
    for (const domain of card?.domain || []) domains.set(domain, (domains.get(domain) || 0) + line.count);
    if (['unit', 'spell', 'gear', 'other'].includes(group) && card?.cost != null) {
      curve[Math.min(7, card.cost)] += line.count;
      costSum += card.cost * line.count; costCount += line.count;
    }
    if (group === 'unit' && card?.might != null) { units += line.count; mightSum += card.might * line.count; }
  }
  const max = Math.max(1, ...curve);
  const bars = curve.map((n, i) => `<div class="curve-col"><span class="curve-n">${n || ''}</span><span class="curve-bar" style="--h:${Math.round(n / max * 100)}%"></span><span class="curve-x">${i === 7 ? '7+' : i}</span></div>`).join('');
  const chips = map => [...map.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `<span class="chip">${esc(TEXT[lang][k] || k)} <b>${n}</b></span>`).join('');
  return `<div class="deck-stats">
    <div class="stat-row">${chips(types)}</div>
    <div class="stat-row">${chips(domains)}</div>
    <div class="curve" role="img" aria-label="${esc(t('curve'))}">${bars}</div>
    <div class="stat-row small">${esc(t('avgCost'))}: <b>${costCount ? (costSum / costCount).toFixed(1) : '—'}</b>${units ? ` · ${esc(t('avgMight'))}: <b>${(mightSum / units).toFixed(1)}</b>` : ''}</div>
  </div>`;
}

function deckHtml(deck, result, {kind, id}) {
  const legend = byCode.get(String(deck.legend || '').toUpperCase())
    || result.lines.map(l => l.card).find(card => typeGroup(card) === 'legend');
  const done = result.missing === 0 && result.need > 0;
  const banned = result.lines.filter(line => line.card?.banned).reduce((sum, line) => sum + line.count, 0);
  const title = kind === 'event' ? (legend?.name || t('unnamed')) : (deck.name || t('unnamed'));
  const event = kind === 'event' ? tournament.events.find(e => e.slug === deck.event) : null;
  const sub = kind === 'event'
    ? [event?.name, deck.rank ? t('rank', {rank: deck.rank}) : null, deck.player].filter(Boolean).join(' · ')
    : (legend?.name || '');
  const isOpen = open.has(id);
  return `<li class="deck" data-id="${esc(id)}">
    <div class="deck-head">
      <img loading="lazy" src="${esc(legend?.image || result.lines[0]?.card?.image || '')}" alt="">
      <span class="deck-title"><strong>${esc(title)}</strong><small>${esc(sub)}</small></span>
      <span class="deck-percent${done ? ' done' : ''}">${result.percent}%</span>
    </div>
    <div class="deck-bar${done ? ' done' : ''}" style="--p:${result.percent}%"><span></span></div>
    <div class="deck-meta">${esc(t('have', {have: result.have, need: result.need}))} · ${done ? esc(t('complete'))
      : esc(t('missing', {count: result.missing})) + ' · ' + esc(t('cost', {price: result.cost ? money(result.cost) : '—'})) + (result.unpriced && result.cost ? ' +' : '')}</div>
    ${banned ? `<div class="deck-warn">⚠ ${esc(t('bannedInDeck', {count: banned}))}</div>` : ''}
    <div class="deck-actions">
      <button type="button" data-action="toggle">${esc(isOpen ? t('hide') : t('details'))}</button>
      ${deck.code ? `<a href="https://riftatlas.com/decks/view?code=${encodeURIComponent(deck.code)}" target="_blank" rel="noopener">${esc(t('openAtlas'))}</a>` : ''}
      <a href="builder.html?${deck.code ? 'code=' + encodeURIComponent(deck.code) : 'cards=' + encodeURIComponent((deck.cards || []).map(([c, n]) => c + ':' + n).join(','))}">${esc(t('analyzeOpen'))}</a>
      ${kind === 'event' ? `<button type="button" data-action="save">${esc(t('save'))}</button>`
        : `<button type="button" data-action="add">${esc(t('addCardBtn'))}</button>
           <button type="button" data-action="copy">${esc(t('copyList'))}</button>
           <button type="button" class="danger" data-action="remove">${esc(t('remove'))}</button>`}
    </div>
    ${isOpen ? statsHtml(result) + `<div class="deck-cards">${deckCardsHtml(result, {editable: kind === 'mine'})}</div>` : ''}
  </li>`;
}

/* ---------- tournament decks ---------- */
function renderEvents() {
  const q = $('deck-search').value.trim().toLowerCase();
  const onlyComplete = $('only-complete').checked;
  const eventOf = slug => tournament.events.find(e => e.slug === slug);
  let rows = tournament.decks.map((deck, i) => ({deck, i, result: analyse(deck.cards), event: eventOf(deck.event)}));
  if (q) rows = rows.filter(({deck, event}) => {
    const legend = byCode.get(String(deck.legend || '').toUpperCase())?.name || '';
    return [legend, deck.player, event?.name].some(v => String(v || '').toLowerCase().includes(q));
  });
  if (onlyComplete) rows = rows.filter(r => r.result.missing === 0);
  const sort = $('deck-sort').value;
  rows.sort(sort === 'recent' ? (a, b) => (Date.parse(b.event?.date) || 0) - (Date.parse(a.event?.date) || 0) || a.i - b.i
    : sort === 'cost' ? (a, b) => a.result.cost - b.result.cost || b.result.percent - a.result.percent
    : (a, b) => b.result.percent - a.result.percent || a.result.cost - b.result.cost);
  $('events-meta').textContent = tournament.decks.length
    ? t('eventsMeta', {decks: tournament.decks.length, events: tournament.events.length,
      date: tournament.fetchedAt ? new Date(tournament.fetchedAt).toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB') : '—'})
    : t('eventsNone');
  $('event-decks').innerHTML = rows.slice(0, 150).map(({deck, i, result}) => deckHtml(deck, result, {kind: 'event', id: 'e' + i})).join('')
    || (tournament.decks.length ? `<li class="empty">${esc(t('noMatches'))}</li>` : '');
}

/* ---------- own decks ---------- */
function renderMine() {
  const decks = store.savedDecks();
  $('my-empty').hidden = decks.length > 0;
  $('my-decks').innerHTML = decks.map(deck => deckHtml(deck, analyse(deck.cards), {kind: 'mine', id: deck.id})).join('');
}

// "3 Blade Twirler", "3x OGN-001", "OGN-001 x3", "Blade Twirler" (=1)
function parseList(source) {
  const cards = new Map(), unknown = [];
  for (const raw of source.split(/\n/)) {
    const line = raw.trim();
    if (!line || /^(main|sideboard|legend|runes?|battlefields?|deck)\s*:?$/i.test(line)) continue;
    let count = 1, rest = line;
    let m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    if (m) { count = Number(m[1]); rest = m[2]; }
    else if ((m = line.match(/^(.+?)\s+x?\s*(\d+)$/i))) { rest = m[1]; count = Number(m[2]); }
    rest = rest.replace(/\s*\(.*?\)\s*$/, '').trim();
    const card = byCode.get(rest.toUpperCase()) || (byName.get(nameKey(rest)) || [])[0];
    if (!card) { unknown.push(line); continue; }
    cards.set(card.code, (cards.get(card.code) || 0) + count);
  }
  return {cards: [...cards.entries()], unknown};
}

function cardsFromSource(source) {
  const code = extractDeckCode(source);
  if (code) {
    const deck = decodeDeck(code);
    const cards = deck.main.map(({code: c, count}) => [byCode.get(c.toUpperCase())?.code || c, count]);
    return {cards, code, unknown: []};
  }
  return {...parseList(source), code: null};
}

$('new-deck').onsubmit = event => {
  event.preventDefault();
  const form = new FormData(event.target);
  const source = String(form.get('source') || '').trim();
  $('new-deck-error').textContent = '';
  let parsed = {cards: [], code: null, unknown: []};
  if (source) {
    try { parsed = cardsFromSource(source); } catch { parsed = {cards: [], unknown: [source]}; }
    if (!parsed.cards.length) { $('new-deck-error').textContent = t('badSource'); return; }
  }
  const id = 'd' + Date.now().toString(36);
  const decks = store.savedDecks();
  decks.unshift({id, name: String(form.get('name') || '').trim() || t('unnamed'), code: parsed.code, cards: parsed.cards, createdAt: new Date().toISOString()});
  store.saveDecks(decks);
  if (parsed.unknown.length) $('new-deck-error').textContent = t('unknownLines', {count: parsed.unknown.length, lines: parsed.unknown.slice(0, 3).join(' · ')});
  event.target.reset();
  open.add(id);
  renderMine();
};

let editing = null;
function renderAddList() {
  const q = $('add-card-search').value.trim().toLowerCase();
  const hits = q ? catalog.cards.filter(card => card.name.toLowerCase().includes(q) || card.code.toLowerCase().includes(q)).slice(0, 60) : [];
  $('add-card-list').innerHTML = hits.map(card => `<li><button type="button" data-add="${esc(card.code)}"><img src="${esc(card.image)}" alt="" loading="lazy"><span>${esc(card.name)} · ${esc(card.code)} · ${owned.get(nameKey(card.name)) || 0}×</span></button></li>`).join('')
    || (q ? `<li class="empty">${esc(t('noMatches'))}</li>` : '');
}
$('add-card-search').oninput = renderAddList;
$('add-card-list').onclick = event => {
  const button = event.target.closest('[data-add]');
  if (!button || !editing) return;
  changeCount(editing, button.dataset.add, 1);
  $('add-card-dialog').close();
};

function changeCount(deckId, code, delta) {
  const decks = store.savedDecks();
  const deck = decks.find(d => d.id === deckId);
  if (!deck) return;
  const entry = deck.cards.find(([c]) => c === code);
  if (entry) entry[1] = Math.max(0, entry[1] + delta);
  else if (delta > 0) deck.cards.push([code, delta]);
  deck.cards = deck.cards.filter(([, n]) => n > 0);
  deck.code = null; // edited: no longer the original RiftAtlas list
  store.saveDecks(decks);
  open.add(deckId);
  renderMine();
}

// Tap a card row: the card big, its text, owned count, price and a buy button.
function openDeckCard(row) {
  const card = byCode.get(String(row.dataset.code || '').toUpperCase());
  if (!card) return;
  const facts = [];
  if (card.cost != null) facts.push(esc(t('factCost', {n: card.cost})));
  if (card.might != null) facts.push(esc(t('factMight', {n: card.might})));
  for (const d of card.domain || []) facts.push(esc(d));
  facts.push(esc(t('factOwned', {have: row.dataset.have, count: row.dataset.count})));
  const price = cheapest(card.name);
  if (price != null) facts.push(esc(t('factPrice', {price: money(price)})));
  openCard({card, subtitle: card.type || '', facts, textTitle: t('cvText'), actions: [{href: `buy.html?c=${encodeURIComponent(card.code)}`, text: t('cvBuy')}]});
}
document.addEventListener('keydown', event => {
  const row = event.target.closest?.('.deck-card[data-code]');
  if (row && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openDeckCard(row); }
});
document.addEventListener('click', async event => {
  const cardRow = event.target.closest('.deck-card[data-code]');
  if (cardRow && !event.target.closest('a, button')) { openDeckCard(cardRow); return; }
  const li = event.target.closest('.deck');
  if (!li) return;
  const id = li.dataset.id;
  const step = event.target.closest('[data-step]');
  if (step) { changeCount(id, step.dataset.card, Number(step.dataset.step)); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  if (action === 'toggle') { open.has(id) ? open.delete(id) : open.add(id); tab === 'events' ? renderEvents() : renderMine(); }
  if (action === 'save') {
    const deck = tournament.decks[Number(id.slice(1))];
    const source = tournament.events.find(e => e.slug === deck.event);
    const legend = byCode.get(String(deck.legend || '').toUpperCase());
    const decks = store.savedDecks();
    decks.unshift({id: 'd' + Date.now().toString(36), name: [legend?.name, deck.player].filter(Boolean).join(' – ') || source?.name || t('unnamed'),
      code: deck.code, cards: deck.cards.map(([c, n]) => [c, n]), createdAt: new Date().toISOString()});
    store.saveDecks(decks);
    event.target.closest('[data-action]').textContent = t('saved');
  }
  if (action === 'remove') {
    const deck = store.savedDecks().find(d => d.id === id);
    if (deck && confirm(t('confirmRemove', {name: deck.name}))) { store.saveDecks(store.savedDecks().filter(d => d.id !== id)); renderMine(); }
  }
  if (action === 'add') { editing = id; $('add-card-search').value = ''; renderAddList(); $('add-card-dialog').showModal(); $('add-card-search').focus(); }
  if (action === 'copy') {
    const deck = store.savedDecks().find(d => d.id === id);
    const list = deck.cards.map(([c, n]) => `${n} ${byCode.get(c.toUpperCase())?.name || c}`).join('\n');
    try { await navigator.clipboard.writeText(list); event.target.textContent = t('copied'); } catch { prompt('', list); }
  }
});

/* ---------- tabs, language, boot ---------- */
function setTab(next) {
  tab = next;
  $('tab-events').setAttribute('aria-selected', String(tab === 'events'));
  $('tab-mine').setAttribute('aria-selected', String(tab === 'mine'));
  $('events-view').hidden = tab !== 'events';
  $('mine-view').hidden = tab !== 'mine';
  history.replaceState(null, '', tab === 'mine' ? '#sajat' : '#');
  tab === 'events' ? renderEvents() : renderMine();
}
$('tab-events').onclick = () => setTab('events');
$('tab-mine').onclick = () => setTab('mine');
for (const id of ['deck-search', 'deck-sort', 'only-complete']) $(id).addEventListener('input', renderEvents);

function applyText() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-tp]')) el.placeholder = t(el.dataset.tp);
  $('lang').textContent = lang.toUpperCase();
}
$('lang').onclick = () => {
  lang = lang === 'hu' ? 'en' : 'hu';
  try { localStorage.setItem('riftbound-language', lang); } catch {}
  applyText();
  setTab(tab);
};

async function loadOwned() {
  const {cards} = await store.loadCollection();
  owned = new Map();
  for (const card of cards) owned.set(nameKey(card.name), (owned.get(nameKey(card.name)) || 0) + card.normal + card.foil);
}

const profileUi = mountProfiles($('profile-button'), {onChange: async () => { profileUi.refresh(); await loadOwned(); setTab(tab); }});
mountNav('decks');

async function boot() {
  applyText();
  catalog = await store.loadCatalog();
  byCode = new Map(catalog.cards.map(card => [card.code.toUpperCase(), card]));
  byName = new Map();
  for (const card of catalog.cards) (byName.get(nameKey(card.name)) || byName.set(nameKey(card.name), []).get(nameKey(card.name))).push(card);
  const [pricesData, decksData] = await Promise.all([
    store.loadPrices().catch(() => null),
    fetch(store.dataUrl('decks.json'), {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null),
    loadOwned(),
  ]);
  prices = pricesData?.prices || {};
  rate = pricesData?.exchangeRate?.huf || null;
  tournament = decksData || {decks: [], events: []};
  setTab(tab);
}
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {});
