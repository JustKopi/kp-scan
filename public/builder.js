// Deck generator page: settings form, Legend suggestions, generated deck with reasons.
import * as store from './store.js';
import {mountProfiles} from './profiles.js';
import {mountNav} from './nav.js';
import {prepare, buildDeck, suggestLegends, nameKey, MODES} from './builder-engine.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const TEXT = {
  hu: {
    back: '← Deckek', tabEvents: 'Versenydeckek', tabMine: 'Saját deckek', tabBuilder: 'Generátor',
    title: 'Pakligenerátor', intro: 'A versenypaklik mintái és a gyűjteményed alapján épít paklit, és minden lapnál megmondja, miért került bele.',
    legend: 'Legend', suggest: '✨ Ajánlj nekem a gyűjteményem alapján', played: 'Versenyen játszott', others: 'Többi legend', decksN: '{n} versenypakli',
    style: 'Játékstílus', styleAuto: 'Ahogy a profik', styleAggro: 'Aggro', styleMidrange: 'Midrange', styleControl: 'Control',
    source: 'Miből építsen?', modeOwn: 'Csak saját', modeBudget: 'Saját + kevés pénz', modeBest: 'Legerősebb', modePro: 'Profi lista',
    hint_own: 'Csak olyan lapot tesz bele, ami megvan. Ha valami kötelező hiányzik (legend, champion), azt jelzi.',
    hint_budget: 'A saját lapjaidból indul, és a keretből azokat a lapokat veszi meg, amelyek a legtöbbet javítanak euróként.',
    hint_best: 'A legerősebb pakli a séma szerint. Hogy mi van meg, az nem számít, de látod, mennyibe kerülne.',
    hint_pro: 'Egy valódi versenylistát vesz alapul (amelyik a legjobb helyezés és a gyűjteményed alapján a legjobb választás), és megmutatja, mi hiányzik.',
    budget: 'Költségkeret', budgetHint: 'Ebből fizeti a hiányzó legendet és rúnákat, a maradékból a legtöbbet érő lapcseréket.',
    experimental: 'Meta-hű ↔ Kísérletező', expMeta: 'Amit a profik játszanak', expOwn: 'Saját ötletek, szinergiák',
    advanced: 'További beállítások', forced: 'Mindenképp legyen benne', exclude: 'Ne legyen benne',
    forcedPh: 'Soronként egy lap, pl. „3 Blade Twirler” vagy csak a neve', excludePh: 'Soronként egy lapnév',
    sideboard: 'Sideboard javaslat is (best-of-3)', generate: 'Pakli generálása', working: 'Számolok…', again: '🎲 Másik változat',
    save: 'Mentés a saját deckjeim közé', saved: 'Elmentve ✓', copy: 'Lista másolása', copied: 'Kimásolva ✓',
    dataMeta: '{decks} versenypakli {events} versenyről · {cards} lap a katalógusban · frissítve: {date}',
    unknownLines: 'Ezeket a lapokat nem ismertem fel: {lines}',
    loadFailed: 'Nem sikerült betölteni az adatokat. Ellenőrizd a netet, és töltsd újra az oldalt.',
    suggestTitle: 'Ezekből jön ki a legjobb pakli neked', suggestPick: 'Ezt választom', suggestLine: '{percent}% megvan · {cost}',
    owned: '{have}/{need} lap megvan', toBuy: 'vásárlás ≈ {price}', complete: 'Minden lap megvan ✓',
    why: 'Miért így?', cards: 'A pakli', better: 'Még jobb lenne', betterHint: 'A keretbe már nem fért bele, de ezek javítanának a legtöbbet:',
    ideas: 'További ötletek', allTogether: 'Mind együtt ≈ {price}', replaces: 'helyette kimehet: {name}', bannedTitle: 'Tiltott lapok', mainDeck: 'Main deck',
    legendG: 'Legend', championG: 'Champion', unit: 'Egységek', spell: 'Varázslatok', gear: 'Gear', battlefield: 'Battlefieldek', rune: 'Rúnák', side: 'Sideboard',
    curve: 'Energiaköltség-görbe',
    r_champion: 'Kiválasztott champion, a Champion zónából indul', r_forced: 'Te kérted',
    r_core: 'Alaplap: a profi paklik {pct}%-ában, átlag {copies} példány', r_flex: 'Flex: a profik {pct}%-a játssza', r_tech: 'Ritkább választás ({pct}%)',
    r_global: 'Más legendekkel is gyakori ({pct}%)', r_synergy: 'Szinergia: {words}', r_filler: 'Nincs rá versenyadat, a lap értékei alapján',
    r_bought: 'A keretből erre érte meg költeni', r_fill: 'Nem volt elég saját lap, ezért kell', r_pro: 'Benne volt a versenylistában',
    r_runeSplit: 'A lapok {power} pontnyi {domain} Power-igénye alapján', r_bfPro: 'A profik {pct}%-a ezt választja ehhez a legendhez',
    r_bfGlobal: 'Népszerű battlefield ({pct}%)', r_bfOwned: 'Megvan neked, és nem rossz', r_bfFiller: 'Semleges választás',
    r_side: 'A profik {pct}%-a hozza sideboardból',
    role_removal: 'eltávolítás', role_draw: 'laphúzás', role_ramp: 'gyorsítás', role_trick: 'harci trükk',
    n_source: 'A séma {decks} versenypakliból tanult ({events} verseny). A profik ezt a legendet inkább {natural} stílusban játsszák, most {style} szerint súlyoztam.',
    n_sourceAuto: 'A séma {decks} versenypakliból tanult ({events} verseny). A profik ezt a legendet inkább {natural} stílusban játsszák, ehhez igazodtam.',
    n_noData: 'Ehhez a legendhez nincs friss versenypakli, ezért egy általános {style} sablon és a lapok értékei alapján építettem. Ez kísérleti pakli.',
    n_proBase: 'Alap: {player} listája ({rank}. hely).',
    n_proBaseBanned: 'Alap: {player} listája ({rank}. hely). Ez még a tiltás előtti lista volt, a {banned} tiltott lap helyére a séma szerinti legjobb lapok kerültek.',
    n_composition: '{unit} egység, {spell} varázslat, {gear} gear. A profik átlaga: {pUnit} / {pSpell} / {pGear}.',
    n_avgCost: 'Átlagos energiaköltség: {mine} (a profiknál {pro}).',
    n_cheapUnits: '{n} db 2–4 energiás egység. A Riot legalább 9-et ajánl, hogy az első körökben legyen mit lerakni.',
    n_interaction: '{n} interakciós varázslat (eltávolítás vagy harci trükk). Legalább 6 ajánlott.',
    n_lowRemoval: 'Csak {n} eltávolító lap van benne, ez kevés lehet az ellenfél nagy egységei ellen.',
    n_core_ok: 'A profik mind a {all} alaplapja benne van.', n_core_warn: '{have}/{all} alaplap van benne. Ami hiányzik: {names}.',
    n_runes: 'Rúnák: {split}. A lapok Power-igénye domainenként: {detail}. Ezt kevertem a versenyátlaggal.',
    n_legendBanned: 'Ez a legend tiltott versenyen.', n_noChampion: 'Nem találtam champion egységet ehhez a legendhez.',
    n_championMissing: '{name} nincs meg, de a champion kötelező, ezért benne van. Ezt meg kell venned.',
    n_overBudget: 'A kötelező részek (legend, champion, rúnák, battlefieldek) miatt ennyivel túllépi a keretet: {over}.',
    n_forcedBuys: '{count} lapot meg kell venni, mert a gyűjteményedből nem jön ki 40 szabályos lap.',
    banned: '{name} {date} óta tiltott. {why}, de már nem játszható. Ebben a pakliban a helyén: {replacements}.',
    bannedNoDate: '{name} tiltott. {why}, de már nem játszható. Ebben a pakliban a helyén: {replacements}.',
    bannedOwn: 'Ennek a championnak a saját lapja, régen erősítette volna ezt a paklit', bannedFit: 'Illett volna ehhez a paklihoz',
    bannedPlayed: 'A legend tiltás előtti versenypaklijainak {pct}%-ában még benne volt',
    pricesMissing: 'Az árak most nem töltődtek be, ezért a költségek nem látszanak. Töltsd újra az oldalt.',
    s_aggro: 'aggro', s_midrange: 'midrange', s_control: 'control',
    deckName: '{legend} – generált ({style})',
  },
  en: {
    back: '← Decks', tabEvents: 'Tournament decks', tabMine: 'My decks', tabBuilder: 'Generator',
    title: 'Deck generator', intro: 'Builds a deck from tournament deck patterns and your collection, and tells you why each card is in it.',
    legend: 'Legend', suggest: '✨ Suggest one from my collection', played: 'Played in tournaments', others: 'Other legends', decksN: '{n} tournament decks',
    style: 'Play style', styleAuto: 'Like the pros', styleAggro: 'Aggro', styleMidrange: 'Midrange', styleControl: 'Control',
    source: 'Build from', modeOwn: 'Only mine', modeBudget: 'Mine + a little money', modeBest: 'Strongest', modePro: 'Pro list',
    hint_own: 'Uses only cards you own. Missing required cards (legend, champion) are flagged.',
    hint_budget: 'Starts from your cards and spends the budget on the cards that improve the deck most per euro.',
    hint_best: 'The strongest deck by the scheme, owned or not, with what it would cost.',
    hint_pro: 'Starts from a real tournament list (best mix of placement and your collection) and shows what is missing.',
    budget: 'Budget', budgetHint: 'Pays for a missing legend and runes first, then for the most valuable card swaps.',
    experimental: 'Meta ↔ Experimental', expMeta: 'What the pros play', expOwn: 'Own ideas, synergies',
    advanced: 'More options', forced: 'Must include', exclude: 'Leave out',
    forcedPh: 'One card per line, e.g. "3 Blade Twirler" or just the name', excludePh: 'One card name per line',
    sideboard: 'Suggest a sideboard (best-of-3)', generate: 'Generate deck', working: 'Working…', again: '🎲 Another version',
    save: 'Save to my decks', saved: 'Saved ✓', copy: 'Copy list', copied: 'Copied ✓',
    dataMeta: '{decks} tournament decks from {events} events · {cards} cards in the catalogue · updated {date}',
    unknownLines: 'Cards not recognised: {lines}',
    loadFailed: 'Could not load the data. Check your connection and reload.',
    suggestTitle: 'Your collection makes the best deck with', suggestPick: 'Pick this', suggestLine: '{percent}% owned · {cost}',
    owned: '{have}/{need} cards owned', toBuy: 'to buy ≈ {price}', complete: 'You own every card ✓',
    why: 'Why this way?', cards: 'The deck', better: 'Even better', betterHint: 'Did not fit the budget, but these would improve it most:',
    ideas: 'More ideas', allTogether: 'All together ≈ {price}', replaces: 'could replace: {name}', bannedTitle: 'Banned cards', mainDeck: 'Main deck',
    legendG: 'Legend', championG: 'Champion', unit: 'Units', spell: 'Spells', gear: 'Gear', battlefield: 'Battlefields', rune: 'Runes', side: 'Sideboard',
    curve: 'Energy cost curve',
    r_champion: 'Chosen champion, starts in the Champion zone', r_forced: 'You asked for it',
    r_core: 'Core: in {pct}% of pro decks, {copies} copies on average', r_flex: 'Flex: {pct}% of pros play it', r_tech: 'Less common pick ({pct}%)',
    r_global: 'Common with other legends too ({pct}%)', r_synergy: 'Synergy: {words}', r_filler: 'No tournament data, picked on card quality',
    r_bought: 'Worth spending the budget on', r_fill: 'Not enough own cards, so it is needed', r_pro: 'In the tournament list',
    r_runeSplit: 'From the cards\' {power} points of {domain} Power demand', r_bfPro: '{pct}% of pros pick it for this legend',
    r_bfGlobal: 'Popular battlefield ({pct}%)', r_bfOwned: 'You own it and it is fine', r_bfFiller: 'Neutral pick',
    r_side: '{pct}% of pros bring it in from the sideboard',
    role_removal: 'removal', role_draw: 'card draw', role_ramp: 'ramp', role_trick: 'combat trick',
    n_source: 'The scheme learned from {decks} tournament decks ({events} events). Pros play this legend mostly as {natural}; weighted for {style} now.',
    n_sourceAuto: 'The scheme learned from {decks} tournament decks ({events} events). Pros play this legend mostly as {natural}, and so does this deck.',
    n_noData: 'No recent tournament decks for this legend, so it uses a general {style} template and card quality. Experimental deck.',
    n_proBase: 'Base: {player}\'s list (#{rank}).',
    n_proBaseBanned: 'Base: {player}\'s list (#{rank}). It is from before the ban; its {banned} banned cards were replaced with the scheme\'s best picks.',
    n_composition: '{unit} units, {spell} spells, {gear} gear. Pro average: {pUnit} / {pSpell} / {pGear}.',
    n_avgCost: 'Average energy cost: {mine} (pros: {pro}).',
    n_cheapUnits: '{n} units costing 2–4. Riot suggests at least 9 so you have plays in the first turns.',
    n_interaction: '{n} interactive spells (removal or combat tricks). At least 6 is suggested.',
    n_lowRemoval: 'Only {n} removal cards; that may be too few against big enemy units.',
    n_core_ok: 'All {all} core cards of the pros are in.', n_core_warn: '{have}/{all} core cards are in. Missing: {names}.',
    n_runes: 'Runes: {split}. Power demand per domain: {detail}, mixed with the tournament average.',
    n_legendBanned: 'This legend is banned in tournaments.', n_noChampion: 'No champion unit found for this legend.',
    n_championMissing: 'You do not own {name}, but the champion is required, so it is in. You need to buy it.',
    n_overBudget: 'The required parts (legend, champion, runes, battlefields) go over the budget by {over}.',
    n_forcedBuys: '{count} cards must be bought because your collection does not make 40 legal cards.',
    banned: '{name} is banned since {date}. {why}, but it is no longer legal. In this deck its place goes to: {replacements}.',
    bannedNoDate: '{name} is banned. {why}, but it is no longer legal. In this deck its place goes to: {replacements}.',
    bannedOwn: 'It is this champion\'s own card and used to make this deck stronger', bannedFit: 'It would have fit this deck',
    bannedPlayed: 'It was in {pct}% of this legend\'s tournament decks before the ban',
    pricesMissing: 'Prices did not load, so costs are not shown. Reload the page.',
    s_aggro: 'aggro', s_midrange: 'midrange', s_control: 'control',
    deckName: '{legend} – generated ({style})',
  },
};
let lang = navigator.language?.toLowerCase().startsWith('hu') ? 'hu' : 'en';
try { const stored = localStorage.getItem('riftbound-language'); if (stored === 'hu' || stored === 'en') lang = stored; } catch {}
const t = (key, vars = {}) => (TEXT[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

let data = null, ctx = null, rate = null, seed = 0, last = null;
const currency = () => { try { return localStorage.getItem('riftbound-currency') === 'HUF' && rate ? 'HUF' : 'EUR'; } catch { return 'EUR'; } };
const money = value => value == null ? '—' : currency() === 'HUF'
  ? new Intl.NumberFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {style: 'currency', currency: 'HUF', maximumFractionDigits: 0}).format(value * rate)
  : new Intl.NumberFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {style: 'currency', currency: 'EUR'}).format(value);
const styleName = s => t('s_' + s);

/* ---------- data ---------- */
async function loadOwned() {
  const {cards} = await store.loadCollection();
  const owned = new Map();
  for (const card of cards) owned.set(nameKey(card.name), (owned.get(nameKey(card.name)) || 0) + card.normal + card.foil);
  return owned;
}
async function loadData() {
  const getJSON = url => fetch(url, {cache: 'no-cache'}).then(r => r.ok ? r.json() : Promise.reject(new Error(url)));
  const loadPrices = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { const p = await store.loadPrices(); if (Object.keys(p.prices || {}).length) return p; } catch {}
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
    return {prices: {}};
  };
  const [catalog, prices, decks, banlist] = await Promise.all([
    store.loadCatalog(), loadPrices(),
    getJSON(store.dataUrl('decks.json')).catch(() => ({decks: [], events: []})),
    getJSON(new URL('banlist.json', document.baseURI).href).catch(() => ({cards: []})),
  ]);
  rate = prices.exchangeRate?.huf || null;
  return {catalog, prices: prices.prices || {}, decks, banlist: banlist.cards || []};
}
async function rebuildContext() {
  ctx = prepare({...data, owned: await loadOwned()});
}

/* ---------- form ---------- */
function fillLegends() {
  const select = $('legend');
  const current = select.value;
  const played = ctx.legends.filter(l => l.decks && !l.banned), rest = ctx.legends.filter(l => !l.decks && !l.banned);
  const option = l => `<option value="${esc(l.key)}">${esc(l.card.name)}${l.decks ? ' · ' + esc(t('decksN', {n: l.decks})) : ''}</option>`;
  select.innerHTML = `<option value="__suggest">${esc(t('suggest'))}</option>`
    + (played.length ? `<optgroup label="${esc(t('played'))}">${played.map(option).join('')}</optgroup>` : '')
    + (rest.length ? `<optgroup label="${esc(t('others'))}">${rest.map(option).join('')}</optgroup>` : '');
  let saved = null;
  try { saved = localStorage.getItem('builder-legend'); } catch {}
  select.value = [...select.options].some(o => o.value === current) ? current : [...select.options].some(o => o.value === saved) ? saved : '__suggest';
}
function parseList(text) {
  const out = new Map(), unknown = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    let count = null, name = line;
    const m = line.match(/^(\d)\s*x?\s+(.+)$/i) || line.match(/^(.+?)\s+x?\s*(\d)$/i);
    if (m) { if (/^\d/.test(m[1])) { count = Number(m[1]); name = m[2]; } else { name = m[1]; count = Number(m[2]); } }
    const byCode = ctx.byCode.get(name.trim().toUpperCase());
    const key = byCode ? nameKey(byCode.name) : nameKey(name);
    if (!ctx.byName.has(key)) { unknown.push(line); continue; }
    out.set(key, Math.min(3, count || 2));
  }
  return {list: out, unknown};
}
function settings() {
  const form = new FormData($('builder-form'));
  const mode = MODES[Number(form.get('mode'))] || 'budget';
  let budget = Number($('budget').value) || 0;
  if (currency() === 'HUF') budget = budget / rate;
  const forced = parseList($('forced').value), exclude = parseList($('exclude').value);
  const unknown = [...forced.unknown, ...exclude.unknown];
  $('list-error').textContent = unknown.length ? t('unknownLines', {lines: unknown.slice(0, 4).join(' · ')}) : '';
  return {legend: form.get('legend'), style: form.get('style') || 'auto', mode, budget,
    experimental: Number(form.get('experimental')) / 100, forced: forced.list, exclude: new Set(exclude.list.keys()), sideboard: $('sideboard').checked};
}
function updateForm() {
  const mode = MODES[Number($('mode').value)];
  $('mode-hint').textContent = t('hint_' + mode);
  $('budget-field').hidden = mode !== 'budget';
  $('currency').textContent = currency();
}
function persist() {
  const s = {mode: $('mode').value, budget: $('budget').value, experimental: $('experimental').value, style: new FormData($('builder-form')).get('style'), sideboard: $('sideboard').checked};
  try { localStorage.setItem('builder-settings', JSON.stringify(s)); localStorage.setItem('builder-legend', $('legend').value); } catch {}
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem('builder-settings') || 'null');
    if (!s) return;
    $('mode').value = s.mode ?? 1; $('budget').value = s.budget ?? 10; $('experimental').value = s.experimental ?? 20; $('sideboard').checked = !!s.sideboard;
    const radio = document.querySelector(`input[name="style"][value="${s.style}"]`);
    if (radio) radio.checked = true;
  } catch {}
}

/* ---------- rendering ---------- */
const reasonText = r => r.code === 'role' ? t('role_' + r.vars.role)
  : t('r_' + r.code, lang === 'hu' && r.vars?.copies ? {...r.vars, copies: r.vars.copies.replace('.', ',')} : r.vars);
function lineHtml(line, {showReasons = true} = {}) {
  const missing = line.count - line.have;
  return `<div class="deck-card gen${missing ? ' missing' : ''}">
    <img loading="lazy" src="${esc(line.card.image || '')}" alt="">
    <span class="n"><b class="cnt">${line.count}×</b> ${esc(line.card.name)}${line.card.cost != null && ['unit', 'spell', 'gear'].includes(line.group) ? ` <span class="cost-pill">${line.card.cost}</span>` : ''}
      ${showReasons && line.reasons?.length ? `<small class="why">${line.reasons.slice(0, 3).map(r => esc(reasonText(r))).join(' · ')}</small>` : ''}</span>
    <span class="have">${line.have}/${line.count}</span>
    <span class="cost">${missing ? money(line.price == null ? null : line.price * missing) : ''}</span>
  </div>`;
}
function curveHtml(lines) {
  const curve = new Array(8).fill(0);
  for (const l of lines) if (l.card.cost != null) curve[Math.min(7, l.card.cost)] += l.count;
  const max = Math.max(1, ...curve);
  return `<div class="curve" role="img" aria-label="${esc(t('curve'))}">${curve.map((n, i) =>
    `<div class="curve-col"><span class="curve-n">${n || ''}</span><span class="curve-bar" style="--h:${Math.round(n / max * 100)}%"></span><span class="curve-x">${i === 7 ? '7+' : i}</span></div>`).join('')}</div>`;
}
function noteText(note) {
  if (note.code === 'proBase' && note.vars.banned) return t('n_proBaseBanned', note.vars);
  if (note.code === 'core') return t(note.kind === 'ok' ? 'n_core_ok' : 'n_core_warn', note.vars);
  const vars = {...note.vars};
  if (vars.over) vars.over = money(Number(vars.over));
  if (lang === 'hu') for (const k of ['mine', 'pro']) if (vars[k]) vars[k] = String(vars[k]).replace('.', ',');
  if (note.code === 'source' && last?.settingsUsed?.style === 'auto') return t('n_sourceAuto', {...vars, natural: styleName(vars.natural)});
  if (vars.style) vars.style = styleName(vars.style);
  if (vars.natural) vars.natural = styleName(vars.natural);
  return t('n_' + note.code, vars);
}
function renderResult(result, settingsUsed) {
  last = {result, settingsUsed};
  const group = g => result.lines.filter(l => l.group === g && !l.reasons.some(r => r.code === 'champion'));
  const champion = result.lines.filter(l => l.reasons.some(r => r.code === 'champion'));
  const sort = list => [...list].sort((a, b) => (a.card.cost ?? 9) - (b.card.cost ?? 9) || a.card.name.localeCompare(b.card.name));
  const section = (title, list, opts) => list.length ? `<div class="deck-group">${esc(title)} · ${list.reduce((s, l) => s + l.count, 0)}</div>${sort(list).map(l => lineHtml(l, opts)).join('')}` : '';
  const done = result.need > 0 && result.have >= result.need;
  const icon = {ok: '✓', warn: '⚠', info: '•'};
  const upgrades = result.upgrades.filter(u => !u.idea), ideas = result.upgrades.filter(u => u.idea);
  const bannedHtml = result.banned.map(b => `<li>${esc(t(b.date ? 'banned' : 'bannedNoDate', {name: b.card.name, date: b.date || '',
    why: b.played ? t('bannedPlayed', {pct: b.played}) : t(b.own ? 'bannedOwn' : 'bannedFit'), replacements: b.replacements.join(', ') || '—'}))}</li>`).join('');
  $('result').innerHTML = `<article class="deck gen-deck">
    <div class="deck-head">
      <img src="${esc(result.legend.card.image || '')}" alt="">
      <span class="deck-title"><strong>${esc(result.legend.card.name)}</strong><small>${esc(result.champion?.name || '')} · ${esc(styleName(result.scheme.style))}</small></span>
      <span class="deck-percent${done ? ' done' : ''}">${result.percent}%</span>
    </div>
    <div class="deck-bar${done ? ' done' : ''}" style="--p:${result.percent}%"><span></span></div>
    <div class="deck-meta">${esc(t('owned', {have: result.have, need: result.need}))} · ${done ? esc(t('complete')) : esc(t('toBuy', {price: money(result.cost)})) + (result.unpriced ? ' +' : '')}</div>
    <div class="deck-actions">
      <button type="button" data-action="again">${esc(t('again'))}</button>
      <button type="button" data-action="save">${esc(t('save'))}</button>
      <button type="button" data-action="copy">${esc(t('copy'))}</button>
    </div>

    <h2>${esc(t('why'))}</h2>
    <ul class="notes">${result.notes.map(n => `<li class="note ${n.kind}"><span>${icon[n.kind] || '•'}</span> ${esc(noteText(n))}</li>`).join('')}</ul>
    ${curveHtml(result.lines)}

    <h2>${esc(t('cards'))}</h2>
    <div class="deck-cards">
      ${section(t('legendG'), [result.legend], {showReasons: false})}
      ${section(t('championG'), champion)}
      ${section(t('unit'), group('unit'))}
      ${section(t('spell'), group('spell'))}
      ${section(t('gear'), group('gear'))}
      ${section(t('battlefield'), result.battlefields.map(b => b.line))}
      ${section(t('rune'), result.runes.lines)}
      ${section(t('side'), result.sideboard)}
    </div>

    ${upgrades.length ? `<h2>${esc(t('better'))}</h2><p class="small">${esc(t('betterHint'))}</p><ul class="upgrades">${upgrades.map(u =>
      `<li><img loading="lazy" src="${esc(u.card.image || '')}" alt=""><span><b>${u.count}× ${esc(u.card.name)}</b>${u.replacesAll?.length ? `<small>${esc(t('replaces', {name: [...new Set(u.replacesAll.map(c => c.name))].join(', ')}))}</small>` : ''}</span><span class="cost">${money(u.price == null ? null : u.price * u.count)}</span></li>`).join('')}</ul>
      <p class="small upgrade-total">${esc(t('allTogether', {price: money(upgrades.reduce((s, u) => s + (u.price || 0) * u.count, 0))}))}</p>` : ''}
    ${ideas.length ? `<h2>${esc(t('ideas'))}</h2><ul class="upgrades">${ideas.map(u =>
      `<li><img loading="lazy" src="${esc(u.card.image || '')}" alt=""><span><b>+${u.extra || 1}× ${esc(u.card.name)}</b></span><span class="cost">${money(u.price == null ? null : u.price * (u.extra || 1))}</span></li>`).join('')}</ul>` : ''}
    ${bannedHtml ? `<h2>${esc(t('bannedTitle'))}</h2><ul class="notes banned">${bannedHtml}</ul>` : ''}
  </article>`;
}
function renderSuggestions(list, s) {
  const box = $('suggestions');
  box.hidden = false;
  box.innerHTML = `<h2>${esc(t('suggestTitle'))}</h2><ol class="deck-list">${list.map((item, i) => `<li class="deck">
    <div class="deck-head"><img src="${esc(item.legend.card.image || '')}" alt="">
      <span class="deck-title"><strong>${esc(item.legend.card.name)}</strong><small>${esc(t('suggestLine', {percent: item.result.percent, cost: t('toBuy', {price: money(item.result.cost)})}))}${item.legend.decks ? ' · ' + esc(t('decksN', {n: item.legend.decks})) : ''}</small></span>
      <button type="button" data-pick="${esc(item.legend.key)}" class="${i ? '' : 'primary'}">${esc(t('suggestPick'))}</button></div></li>`).join('')}</ol>`;
  if (list[0]) renderResult(list[0].result, s);
}

/* ---------- actions ---------- */
async function generate({variant = false} = {}) {
  if (!ctx) return;
  const button = $('generate');
  button.disabled = true; button.textContent = t('working');
  await new Promise(r => setTimeout(r, 30));
  try {
    const s = settings();
    seed = variant ? seed + 1 : 0;
    persist();
    const options = {style: s.style, mode: s.mode, budget: s.budget, experimental: s.experimental, forced: s.forced, exclude: s.exclude, sideboard: s.sideboard, seed};
    if (s.legend === '__suggest') {
      const list = suggestLegends(ctx, {style: s.style, budget: s.mode === 'budget' ? s.budget : 0});
      renderSuggestions(list.map(item => ({...item, result: buildDeck(ctx, {...options, legendKey: item.legend.key})})), s);
    } else {
      $('suggestions').hidden = true;
      renderResult(buildDeck(ctx, {...options, legendKey: s.legend}), s);
    }
    $('result').scrollIntoView({behavior: 'smooth', block: 'start'});
  } finally {
    button.disabled = false; button.textContent = t('generate');
  }
}
$('builder-form').addEventListener('submit', event => { event.preventDefault(); generate(); });
$('builder-form').addEventListener('input', event => { updateForm(); if (event.target.id !== 'forced' && event.target.id !== 'exclude') persist(); });
document.addEventListener('click', async event => {
  const pick = event.target.closest('[data-pick]');
  if (pick) { $('legend').value = pick.dataset.pick; $('suggestions').hidden = true; generate(); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action || !last) return;
  const {result} = last;
  const all = [result.legend, ...result.lines, ...result.battlefields.map(b => b.line), ...result.runes.lines];
  if (action === 'again') {
    if ($('legend').value === '__suggest') $('legend').value = result.legend.key;
    generate({variant: true});
  }
  if (action === 'save') {
    const decks = store.savedDecks();
    decks.unshift({id: 'd' + Date.now().toString(36), name: t('deckName', {legend: result.legend.card.name, style: styleName(result.scheme.style)}),
      code: null, cards: all.map(l => [l.card.code, l.count]), createdAt: new Date().toISOString()});
    store.saveDecks(decks);
    event.target.closest('[data-action]').textContent = t('saved');
  }
  if (action === 'copy') {
    const side = result.sideboard.length ? '\n\nSideboard:\n' + result.sideboard.map(l => `${l.count} ${l.card.name}`).join('\n') : '';
    const text = all.map(l => `${l.count} ${l.card.name}`).join('\n') + side;
    try { await navigator.clipboard.writeText(text); event.target.closest('[data-action]').textContent = t('copied'); } catch { prompt('', text); }
  }
});

/* ---------- language, profile, boot ---------- */
function applyText() {
  document.documentElement.lang = lang;
  document.title = 'Riftbound · ' + t('title');
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-tp]')) el.placeholder = t(el.dataset.tp);
  $('lang').textContent = lang.toUpperCase();
}
$('lang').onclick = () => {
  lang = lang === 'hu' ? 'en' : 'hu';
  try { localStorage.setItem('riftbound-language', lang); } catch {}
  applyText(); updateForm();
  if (ctx) { fillLegends(); if (last) renderResult(last.result, last.settingsUsed); }
};
const profileUi = mountProfiles($('profile-button'), {onChange: async () => {
  profileUi.refresh();
  await rebuildContext();
  if (last) generate();
}});
mountNav('decks');

async function boot() {
  applyText(); restore(); updateForm();
  try {
    data = await loadData();
    await rebuildContext();
  } catch {
    $('data-meta').textContent = t('loadFailed');
    return;
  }
  fillLegends(); updateForm();
  const fetched = data.decks.fetchedAt ? new Date(data.decks.fetchedAt).toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB') : '—';
  $('data-meta').textContent = t('dataMeta', {decks: ctx.tournament.length, events: ctx.events.size, cards: ctx.byName.size, date: fetched})
    + (Object.keys(data.prices).length ? '' : ' · ⚠ ' + t('pricesMissing'));
}
boot();
