// Manual play table (lobby, board, online rooms). The rules are never enforced: players move the
// cards; the table keeps counts, pays runes on request, logs everything and gives hints.
import * as store from './store.js';
import {decodeDeck, extractDeckCode} from './deckcode.js';
import * as E from './play-engine.js';
import {joinRoom, newRoomCode, clientId} from './play-net.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const DOMAINS = ['Fury', 'Calm', 'Mind', 'Body', 'Chaos', 'Order'];
const SESSION_KEY = 'kp-play-session';
const gameKey = code => 'kp-play-game:' + code;

/* ---------- card data ---------- */
let catalog = {cards: []}, byCode = new Map(), byName = new Map(), tournament = {decks: []};
const nameKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const info = code => {
  if (!code) return null;
  const key = String(code).toUpperCase();
  return byCode.get(key) || byCode.get(key.replace(/[A-Z]$/, '')) || null;
};
const cardName = code => info(code)?.name || code;
const isUnit = code => /Unit/.test(info(code)?.type || '');
const isSpell = code => (info(code)?.type || '') === 'Spell';

/* ---------- session ---------- */
let game = null;          // current state
let me = 'p1';            // seat I look from
let role = null;          // 'host' | 'guest' | 'solo'
let net = null;
let room = null;
let history = [];         // host/solo: states before each action
let guest = null;         // host: {clientId, name, deck}
let peers = [];
let mulliganPick = new Set();
let soundOn = localStorage.getItem('kp-play-sound') !== '0';
let lastLogN = 0;

/* ---------- lobby: decks ---------- */
function deckOptions(select, withNone = false) {
  const saved = store.savedDecks();
  const legendName = code => cardName(code).replace(/\s*-\s*.*/, '');
  const events = tournament.decks.slice(0, 120);
  select.innerHTML = `${withNone ? '' : ''}
    <option value="paste">Kód vagy lista beillesztése…</option>
    ${saved.length ? `<optgroup label="Saját deckek">${saved.map(d => `<option value="mine:${esc(d.id)}">${esc(d.name)}</option>`).join('')}</optgroup>` : ''}
    ${events.length ? `<optgroup label="Versenydeckek">${events.map((d, i) => `<option value="event:${i}">${esc(legendName(d.legend))} – ${esc(d.player || '?')} (#${d.rank || '?'})</option>`).join('')}</optgroup>` : ''}`;
}

function parseList(source) {
  const cards = new Map();
  for (const raw of source.split(/\n/)) {
    const line = raw.trim();
    if (!line || /^(main|sideboard|legend|runes?|battlefields?|deck|champion)\s*:?$/i.test(line)) continue;
    let count = 1, rest = line, m = line.match(/^(\d+)\s*x?\s+(.+)$/i);
    if (m) { count = Number(m[1]); rest = m[2]; }
    else if ((m = line.match(/^(.+?)\s+x?\s*(\d+)$/i))) { rest = m[1]; count = Number(m[2]); }
    rest = rest.replace(/\s*\(.*?\)\s*$/, '').trim();
    const card = info(rest) || (byName.get(nameKey(rest)) || [])[0];
    if (card) cards.set(card.code, (cards.get(card.code) || 0) + count);
  }
  return [...cards.entries()];
}

function deckFromSource(value, pasted) {
  if (value.startsWith('mine:')) {
    const deck = store.savedDecks().find(d => 'mine:' + d.id === value);
    if (!deck) return null;
    let champion = null;
    if (deck.code) try { champion = decodeDeck(deck.code).champion; } catch {}
    return {name: deck.name, deck: E.buildDeck(deck.cards, info, champion && info(champion)?.code)};
  }
  if (value.startsWith('event:')) {
    const deck = tournament.decks[Number(value.slice(6))];
    if (!deck) return null;
    return {name: `${cardName(deck.legend)} (${deck.player})`, deck: E.buildDeck(deck.cards, info, deck.champion), side: deck.sideboard};
  }
  const text = String(pasted || '').trim();
  if (!text) return null;
  const code = extractDeckCode(text);
  if (code) {
    try {
      const d = decodeDeck(code);
      const cards = d.main.map(({code: c, count}) => [info(c)?.code || c, count]);
      const built = E.buildDeck(cards, info, d.champion && info(d.champion)?.code);
      built.side = d.sideboard.flatMap(({code: c, count}) => Array(count).fill(info(c)?.code || c));
      return {name: cardName(built.legend), deck: built};
    } catch { return null; }
  }
  const cards = parseList(text);
  return cards.length ? {name: cardName(E.buildDeck(cards, info).legend), deck: E.buildDeck(cards, info)} : null;
}

function pickedDeck(selectId, pasteId) {
  const value = $(selectId).value;
  const result = deckFromSource(value, $(pasteId).value);
  if (result?.side && !result.deck.side.length) result.deck.side = result.side.flatMap(([c, n]) => Array(n).fill(c));
  return result;
}

function renderDeckSummary() {
  $('paste-wrap').hidden = $('deck-select').value !== 'paste';
  $('opp-paste-wrap').hidden = $('opp-select').value !== 'paste';
  const picked = pickedDeck('deck-select', 'deck-paste');
  if (!picked) { $('deck-summary').innerHTML = '<span class="muted">Válassz vagy illessz be egy paklit.</span>'; return; }
  const {deck} = picked;
  const legend = info(deck.legend);
  const warnings = E.deckWarnings(deck, info);
  $('deck-summary').innerHTML = `${legend?.image ? `<img src="${esc(legend.image)}" alt="">` : ''}
    <div><strong>${esc(legend?.name || 'Legend nélkül')}</strong>
    <div class="muted small">Champion: ${esc(cardName(deck.champion) || '—')} · ${deck.main.length + (deck.champion ? 1 : 0)} lap · ${deck.runes.length} rúna · ${deck.battlefields.length} battlefield${deck.side.length ? ` · ${deck.side.length} sideboard` : ''}</div>
    ${warnings.length ? `<ul>${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '<div class="small" style="color:var(--ok)">Versenyképes felépítés ✓</div>'}</div>`;
}

function myName() {
  const value = $('my-name').value.trim();
  return value || store.activeProfile().name || 'Játékos';
}

/* ---------- lobby: rooms ---------- */
function lobbyError(text) { $('lobby-error').textContent = text || ''; }

async function createRoom() {
  const picked = pickedDeck('deck-select', 'deck-paste');
  if (!picked?.deck.legend) return lobbyError('Előbb válassz egy paklit Legenddel.');
  lobbyError('');
  role = 'host'; me = 'p1'; room = newRoomCode(); guest = null;
  saveSession({code: room, role, name: myName(), deck: picked.deck});
  await connect();
  showRoomBox();
}

async function joinExisting(code) {
  const picked = pickedDeck('deck-select', 'deck-paste');
  if (!picked?.deck.legend) return lobbyError('Előbb válassz egy paklit Legenddel.');
  lobbyError('');
  role = 'guest'; me = 'p2'; room = code;
  saveSession({code, role, name: myName(), deck: picked.deck});
  await connect();
  $('room-box').hidden = false;
  $('room-code').textContent = code;
  $('room-link').value = location.origin + location.pathname + '?room=' + code;
  $('start-online').hidden = true;
  $('room-status').textContent = 'Csatlakozás a házigazdához…';
  sendJoin();
}

let joinTimer;
function sendJoin() {
  clearInterval(joinTimer);
  const session = loadSession();
  const hello = () => net?.send({t: 'join', name: session.name, deck: session.deck});
  hello();
  joinTimer = setInterval(() => { if (!game) hello(); else clearInterval(joinTimer); }, 3000);
}

async function connect() {
  const session = loadSession();
  try {
    net?.close();
    net = await joinRoom(session.code, {
      name: session.name, role: session.role,
      onMessage, onPeers: list => { peers = list; renderPeers(); },
      onStatus: status => { $('room-status').textContent = status === 'online' ? 'Kapcsolódva.' : status === 'offline' ? 'A kapcsolat megszakadt, újrapróbálom…' : 'Kapcsolódás…'; },
    });
  } catch {
    lobbyError('Nem sikerült kapcsolódni a szobához. Ellenőrizd a netet, és próbáld újra.');
    throw new Error('connect');
  }
}

function showRoomBox() {
  $('room-box').hidden = false;
  $('room-code').textContent = room;
  $('room-link').value = location.origin + location.pathname + '?room=' + room;
  $('start-online').hidden = false;
  renderPeers();
}

function renderPeers() {
  const others = peers.filter(p => p.clientId !== clientId);
  $('room-peers').innerHTML = [`<li>${esc(loadSession()?.name || 'Te')} (te)</li>`, ...others.map(p => `<li>${esc(p.name)}${p.role === 'host' ? ' (házigazda)' : ''}</li>`)].join('');
  if (role === 'host') {
    $('start-online').disabled = !guest;
    $('room-status').textContent = guest ? `${guest.name} csatlakozott: ${cardName(guest.deck.legend)}.` : 'Várakozás az ellenfélre…';
  }
  renderTopbar();
}

function onMessage(msg) {
  if (role === 'host') {
    if (msg.t === 'join') {
      guest = {clientId: msg.from, name: String(msg.name || 'Vendég').slice(0, 24), deck: sanitizeDeck(msg.deck)};
      if (game) { if (game.players.p2.name !== guest.name) game.players.p2.name = guest.name; broadcast(); }
      else { net.send({t: 'lobby', host: loadSession().name}); renderPeers(); }
    } else if (msg.t === 'act' && game) {
      dispatch({...msg.action, by: 'p2'});
    } else if (msg.t === 'undo' && game) {
      undo('p2');
    } else if (msg.t === 'rewind' && game) {
      rewind(msg.n, 'p2');
    } else if (msg.t === 'rematch' && game) {
      // guest asks for a new game; the host decides.
      toast(`${game.players.p2.name} új játékot kér.`);
    }
  } else if (role === 'guest') {
    if (msg.t === 'state') {
      const first = !game;
      const prev = game;
      game = msg.state;
      history.length = msg.undo || 0;
      if (first) showTable();
      render(prev);
    } else if (msg.t === 'lobby') {
      $('room-status').textContent = `${msg.host} szobájában vagy. Várd, hogy elindítsa a játékot.`;
    }
  }
}

function sanitizeDeck(deck) {
  const codes = list => (Array.isArray(list) ? list : []).slice(0, 80).map(String).filter(c => c.length < 20);
  return {legend: String(deck?.legend || '') || null, champion: deck?.champion ? String(deck.champion) : null,
    battlefields: codes(deck?.battlefields).slice(0, 3), runes: codes(deck?.runes).slice(0, 20), main: codes(deck?.main), side: codes(deck?.side).slice(0, 15)};
}

function startGame({names, decks, keepWins = false}) {
  const mode = $('mode').value;
  let first = $('first').value;
  const wins = keepWins && game ? {p1: game.players.p1.wins, p2: game.players.p2.wins} : undefined;
  if (keepWins && game) first = 'random';
  history = [];
  game = E.newGame({names, decks, mode, first, wins});
  mulliganPick.clear();
  lastLogN = 0;
  showTable();
  commit(null);
}

function startOnline(keepWins = false) {
  const session = loadSession();
  startGame({names: {p1: session.name, p2: guest.name}, decks: {p1: session.deck, p2: guest.deck}, keepWins});
}

function startSolo(keepWins = false) {
  const mine = pickedDeck('deck-select', 'deck-paste');
  const opp = pickedDeck('opp-select', 'opp-paste');
  if (!mine?.deck.legend || !opp?.deck.legend) return lobbyError('Mindkét oldalhoz válassz paklit.');
  role = 'solo'; me = 'p1'; room = 'SOLO';
  saveSession({code: room, role, name: myName(), deck: mine.deck, oppDeck: opp.deck});
  startGame({names: {p1: myName(), p2: 'Ellenfél'}, decks: {p1: mine.deck, p2: opp.deck}, keepWins});
}

function saveSession(value) { try { localStorage.setItem(SESSION_KEY, JSON.stringify(value)); } catch {} }
function loadSession() { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } }

/* ---------- actions ---------- */
function dispatch(action) {
  if (!game) return;
  action.by ||= controlling();
  if (role === 'guest') { net?.send({t: 'act', action}); return; }
  const prev = game;
  const next = E.apply(game, action, {name: cardName});
  if (next === game) return;
  // Chat and dice rolls are not game moves: undo skips them.
  if (!['chat', 'roll'].includes(action.type)) {
    history.push(prev);
    if (history.length > 40) history.shift();
  }
  game = next;
  commit(prev);
}

// In solo play you act for whoever's seat you are looking from.
const controlling = () => me;

function commit(prev) {
  if (role === 'host' || role === 'solo') {
    try { localStorage.setItem(gameKey(room), JSON.stringify({game, history: history.slice(-15)})); } catch {}
    broadcast();
  }
  render(prev);
}

function broadcast() {
  if (role === 'host' && net && game) net.send({t: 'state', state: game, undo: history.length});
}

function undo(by = me) {
  if (role === 'guest') { net?.send({t: 'undo'}); return; }
  const prev = history.pop();
  if (!prev) return toast('Nincs mit visszavonni.');
  const now = game;
  game = structuredClone(prev);
  game.seq = Math.max(game.seq, now.seq);
  game.log.push({n: ++game.seq, by, kind: 'system', text: `${game.players[by]?.name || ''} visszavonta az utolsó lépést.`, t: Date.now()});
  commit(now);
}

function rewind(n, by = me) {
  if (role === 'guest') { net?.send({t: 'rewind', n}); return; }
  // history[i] is the state before the action that wrote the first log entry after history[i].seq
  let index = -1;
  for (let i = history.length - 1; i >= 0; i--) if (history[i].seq < n) { index = i; break; }
  if (index < 0) return toast('Ennyire nem lehet visszatekerni (csak az utolsó 40 lépés van meg).');
  const now = game;
  game = structuredClone(history[index]);
  history.length = index;
  game.seq = Math.max(game.seq, now.seq);
  game.log.push({n: ++game.seq, by, kind: 'system', text: `${game.players[by]?.name || ''} visszatekerte a játékot a(z) #${n} bejegyzés elé.`, t: Date.now()});
  commit(now);
}

/* ---------- payment helper ---------- */
const runeDomain = id => {
  const card = info(game.objs[id]?.code);
  return (card?.domain || []).find(d => DOMAINS.includes(d)) || 'Any';
};
function costOf(code) {
  const card = info(code);
  return {e: card?.cost || 0, p: card?.power || 0, domains: (card?.domain || []).filter(d => DOMAINS.includes(d))};
}
const autoPay = () => localStorage.getItem('kp-play-autopay') !== '0';

async function playCard(id, to) {
  const obj = game.objs[id];
  const code = obj.code;
  const enterExhausted = isUnit(code) && !/\.fd\./.test(to) && !to.endsWith('.runes');
  const hidden = /\.fd\./.test(to);
  if (!autoPay() || to.endsWith('.hand')) return dispatch({type: 'play', id, to, enterExhausted});
  const cost = hidden ? {e: 0, p: 1, domains: []} : costOf(code);
  if (!cost.e && !cost.p) return dispatch({type: 'play', id, to, enterExhausted});
  const plan = E.planPayment(game, obj.owner, cost, runeDomain);
  if (plan.ok) {
    dispatch({type: 'play', id, to, enterExhausted, pay: plan});
    toast(`Fizetve: ${E.describePay(plan)}${plan.exhaust.length ? ` · ${plan.exhaust.length} rúna exhaust` : ''}${plan.recycle.length ? ` · ${plan.recycle.length} rúna recycle` : ''}`);
    sound('play');
    return;
  }
  const missing = [plan.short.e ? `${plan.short.e} Energy` : '', plan.short.p ? `${plan.short.p} Power (${cost.domains.join('/') || 'bármely'})` : ''].filter(Boolean).join(' és ');
  const choice = await ask(`Nincs elég erőforrás`, `<p>Hiányzik: <strong>${esc(missing)}</strong>.</p><p class="muted">A program nem tilt: kijátszhatod fizetés nélkül, és kézzel rendezheted.</p>`,
    [['cancel', 'Mégse'], ['free', 'Kijátszás fizetés nélkül']]);
  if (choice === 'free') dispatch({type: 'play', id, to, enterExhausted});
}

/* ---------- layout: phones get their own compact table ---------- */
const mobileQuery = matchMedia('(max-width: 900px), (max-height: 520px)');
const mobile = () => mobileQuery.matches;
const landscape = () => mobile() && innerWidth > innerHeight;
function applyLayout() {
  const table = $('table');
  table.classList.toggle('mobile', mobile());
  table.classList.toggle('landscape', landscape());
  table.classList.toggle('portrait', mobile() && !landscape());
}

/* ---------- table rendering ---------- */
const opp = () => (me === 'p1' ? 'p2' : 'p1');
const canSee = obj => {
  if (!obj) return false;
  const zone = E.zoneOf(game, obj.id);
  if (obj.fd) return obj.owner === me || role === 'solo' && seeAll();
  if (zone && E.isPublic(zone)) return true;
  if (obj.rev) return true;
  if (zone?.endsWith('.hand')) return obj.owner === me || role === 'solo' && seeAll();
  return false;
};
const seeAll = () => localStorage.getItem('kp-play-seeall') === '1';

function textFace(card) {
  return `<div class="text-face"><b>${esc(card?.name || '?')}</b><span>${esc(card?.type || '')}${card?.cost != null ? ' · ' + card.cost : ''}${card?.might != null ? ' · ⚔' + card.might : ''}</span></div>`;
}

function cardHtml(id, extra = '') {
  const obj = game.objs[id];
  if (!obj) return '';
  const visible = canSee(obj);
  const card = info(obj.code);
  const zone = E.zoneOf(game, id) || '';
  const onBoard = E.isBoard(zone) || zone.startsWith('bf');
  const classes = ['card', obj.ex && onBoard ? 'ex' : '', obj.fd ? 'fd' : '', obj.rev && zone.endsWith('.hand') ? 'rev' : '', mulliganPick.has(id) ? 'sel' : '', extra].filter(Boolean).join(' ');
  const face = visible ? (card?.image ? `<img src="${esc(card.image)}" alt="${esc(card.name)}" loading="lazy" draggable="false">` : textFace(card)) : '<div class="back"></div>';
  const badges = [];
  if (onBoard && visible && card?.might != null && isUnit(obj.code)) {
    const might = card.might + obj.buff + obj.mod;
    badges.push(`<span class="badge might" title="Might">⚔${might}</span>`);
  }
  if (obj.dmg) badges.push(`<span class="badge dmg" title="Sebzés">${obj.dmg}</span>`);
  if (obj.buff) badges.push(`<span class="badge buff" title="Buff">+${obj.buff}</span>`);
  if (obj.mod) badges.push(`<span class="badge mod" title="Might módosító">${obj.mod > 0 ? '+' : ''}${obj.mod}</span>`);
  if (obj.stun) badges.push('<span class="badge stun" title="Stunned">💫</span>');
  return `<div class="${classes}" data-id="${id}" data-owner="${obj.owner}">${face}${badges.length ? `<div class="badges">${badges.join('')}</div>` : ''}</div>`;
}

function zoneHtml(zone, label, cls = '') {
  const ids = game.zones[zone] || [];
  return `<div class="zone ${cls} ${ids.length >= 5 ? 'crowd' : ''}" data-zone="${zone}"><span class="zlabel">${label}</span><div class="cards">${ids.map(id => cardHtml(id)).join('')}</div></div>`;
}

function pileHtml(zone, label) {
  const ids = game.zones[zone] || [];
  const top = ids[ids.length - 1];
  const showTop = (zone.endsWith('.trash') || zone.endsWith('.banish')) && top;
  const deckTop = (zone.endsWith('.deck') || zone.endsWith('.runeDeck')) && ids[0];
  return `<button type="button" class="pile ${ids.length ? '' : 'empty'}" data-zone="${zone}" data-pile="${zone}" title="${label}">
    <div class="stack">${showTop ? cardHtml(top) : deckTop ? cardHtml(ids[0]) : ''}</div>
    <span class="count">${label} · ${ids.length}</span></button>`;
}

function runeChips(pid) {
  const groups = new Map();
  for (const id of game.zones[`${pid}.runes`]) {
    const dom = runeDomain(id);
    const g = groups.get(dom) || {ready: 0, total: 0};
    g.total++;
    if (!game.objs[id].ex) g.ready++;
    groups.set(dom, g);
  }
  const icon = dom => dom === 'Any' ? 'icons/rune-rainbow.svg' : `icons/rune-${dom.toLowerCase()}-filled.svg`;
  return `<div class="rune-chips" data-zone="${pid}.runes">${[...groups].map(([dom, g]) =>
    `<button type="button" class="rchip ${g.ready ? '' : 'spent'}" data-rune-dom="${dom}" data-rune-owner="${pid}" title="${dom}: ${g.ready} ready / ${g.total}"><img src="${icon(dom)}" alt="${dom}">${g.ready}/${g.total}</button>`).join('')
    || '<span class="muted small">0 rúna</span>'}</div>`;
}
const pileChip = (zone, label) => `<button type="button" class="pchip" data-pile="${zone}" data-zone="${zone}">${label} ${game.zones[zone].length}</button>`;

function sideHtmlMobile(pid) {
  const mine = pid === me;
  const hand = game.zones[`${pid}.hand`];
  return `<section class="mside ${mine ? 'me' : 'opp'}">
    <div class="mini" data-zone="${pid}.legend">${game.zones[`${pid}.legend`].map(id => cardHtml(id)).join('')}<div class="cards" data-zone="${pid}.champ">${game.zones[`${pid}.champ`].map(id => cardHtml(id)).join('')}</div></div>
    ${zoneHtml(`${pid}.base`, `Base · ${esc(game.players[pid].name)}`, 'mbase')}
    <div class="mchips">${runeChips(pid)}${pileChip(`${pid}.deck`, 'Pakli')}${pileChip(`${pid}.trash`, 'Trash')}${pileChip(`${pid}.banish`, 'Banish')}${pileChip(`${pid}.runeDeck`, 'Rúnák')}${game.zones[`${pid}.side`].length ? pileChip(`${pid}.side`, 'Side') : ''}${!mine ? `<span class="pchip" data-zone="${pid}.hand">✋ ${hand.length}</span>` : ''}</div>
  </section>`;
}

function sideHtml(pid) {
  if (mobile()) return sideHtmlMobile(pid);
  const mine = pid === me;
  const piles = `<div class="piles">${pileHtml(`${pid}.deck`, 'Pakli')}${pileHtml(`${pid}.runeDeck`, 'Rúnák')}${pileHtml(`${pid}.trash`, 'Trash')}${pileHtml(`${pid}.banish`, 'Banish')}${game.zones[`${pid}.side`].length ? pileHtml(`${pid}.side`, 'Side') : ''}</div>`;
  const legend = `<div class="zone legend-zone" data-zone="${pid}.legend" style="display:flex;gap:6px"><span class="zlabel">Legend · Champion</span>
    <div class="cards">${game.zones[`${pid}.legend`].map(id => cardHtml(id)).join('')}</div>
    <div class="cards" data-zone="${pid}.champ">${game.zones[`${pid}.champ`].map(id => cardHtml(id)).join('')}</div></div>`;
  const hand = !mine ? `<div class="opp-hand" title="Kéz: ${game.zones[`${pid}.hand`].length} lap" data-zone="${pid}.hand">${game.zones[`${pid}.hand`].map(id => cardHtml(id)).join('')}<span class="muted small">&nbsp;${game.zones[`${pid}.hand`].length}</span></div>` : '';
  return `<section class="side ${mine ? 'me' : 'opp'}">
    ${legend}
    ${zoneHtml(`${pid}.base`, `Base · ${esc(game.players[pid].name)}`)}
    ${zoneHtml(`${pid}.runes`, `Rúnák (${game.zones[`${pid}.runes`].filter(id => !game.objs[id].ex).length}/${game.zones[`${pid}.runes`].length} ready)`, 'runes')}
    <div style="display:grid;gap:4px">${piles}${hand}</div>
  </section>`;
}

function mightAt(zone) {
  return (game.zones[zone] || []).reduce((sum, id) => {
    const obj = game.objs[id];
    const card = info(obj.code);
    return sum + (isUnit(obj.code) && !obj.fd ? Math.max(0, (card?.might || 0) + obj.buff + obj.mod) : 0);
  }, 0);
}

function bfHtml(bf, i) {
  const bfCard = game.zones[bf.zone][0];
  const ctrl = bf.controller === me ? 'ctrl-me' : bf.controller ? 'ctrl-opp' : '';
  const scoredMe = game.scored[me]?.[bf.zone], scoredOpp = game.scored[opp()]?.[bf.zone];
  const myTurn = game.turn.player === me && game.turn.started;
  const canHold = myTurn && bf.controller === me && !scoredMe;
  const ctrlName = bf.controller ? game.players[bf.controller].name : 'senki';
  return `<div class="bf ${ctrl} ${game.showdown === bf.zone ? 'showdown' : ''}" data-bf="${bf.zone}">
    ${zoneHtml(`${bf.zone}.${opp()}`, `${esc(game.players[opp()].name)}`, 'units opp')}
    ${mobile() ? `<div class="bf-head m">
      <button type="button" class="bf-name" data-bf-act="menu" data-bf-zone="${bf.zone}" data-zone="${bf.zone}">${esc(bfCard ? cardName(game.objs[bfCard].code) : `${i + 1}. battlefield`)}</button>
      <span class="might"><span class="me">⚔${mightAt(`${bf.zone}.${me}`)}</span>:<span class="opp">⚔${mightAt(`${bf.zone}.${opp()}`)}</span></span>
      ${bf.controller ? `<span class="tag">${bf.controller === me ? 'tiéd' : 'övé'}</span>` : ''}${scoredMe ? '<span class="tag scored">✓</span>' : ''}
      <button data-bf-act="conquer" data-bf-zone="${bf.zone}" ${scoredMe ? 'disabled' : ''}>Conquer</button>
      <button data-bf-act="hold" data-bf-zone="${bf.zone}" class="${canHold ? 'glow' : ''}" ${scoredMe ? 'disabled' : ''}>Hold</button>
    </div>` : `<div class="bf-head">
      <div class="bf-card" data-zone="${bf.zone}">${bfCard ? cardHtml(bfCard) : '<span class="muted">Nincs battlefield</span>'}</div>
      <div class="bf-info">
        <span class="might"><span class="me">⚔${mightAt(`${bf.zone}.${me}`)}</span> vs <span class="opp">⚔${mightAt(`${bf.zone}.${opp()}`)}</span></span>
        <span class="tags"><span class="tag">Irányítja: ${esc(ctrlName)}</span>${scoredMe ? '<span class="tag scored">Pontoztál ✓</span>' : ''}${scoredOpp ? `<span class="tag scored" style="color:var(--opp)">${esc(game.players[opp()].name)} pontozott</span>` : ''}</span>
        <span class="tags">
          <button data-bf-act="conquer" data-bf-zone="${bf.zone}" ${scoredMe ? 'disabled' : ''}>Conquer</button>
          <button data-bf-act="hold" data-bf-zone="${bf.zone}" class="${canHold ? 'glow' : ''}" ${scoredMe ? 'disabled' : ''}>Hold</button>
          <button data-bf-act="menu" data-bf-zone="${bf.zone}">⋯</button>
        </span>
      </div>
    </div>`}
    ${zoneHtml(`${bf.zone}.${me}`, `${esc(game.players[me].name)}`, 'units me')}
    ${mobile() && !game.zones[`${bf.zone}.fd.${me}`].length && !game.zones[`${bf.zone}.fd.${opp()}`].length ? ''
      : `<div class="fd-row">${zoneHtml(`${bf.zone}.fd.${me}`, 'Hidden (te)')}${zoneHtml(`${bf.zone}.fd.${opp()}`, 'Hidden (ellenfél)')}</div>`}
  </div>`;
}

function render(prev) {
  if (!game) return;
  applyLayout();
  const rects = prev ? captureRects() : null;
  renderTopbar();
  renderBanner();
  const board = $('board');
  board.innerHTML = `${sideHtml(opp())}
    <div style="display:grid;gap:6px">
      <div class="chain ${game.zones.chain.length ? 'has' : ''}" data-zone="chain">${game.zones.chain.length ? `<span class="zlabel">Chain ↑ legfelső hajtódik végre először</span>${game.zones.chain.map(id => cardHtml(id)).join('')}<button data-act="resolve">Végrehajtás</button>` : ''}</div>
      <div class="field" style="--bfs:${game.bfs.length}">${game.bfs.map(bfHtml).join('')}</div>
    </div>
    ${sideHtml(me)}`;
  $('hand').innerHTML = `<span class="label">Kéz · ${game.zones[`${me}.hand`].length}</span><div class="cards" data-zone="${me}.hand" style="display:flex;gap:6px;align-items:flex-end;min-width:100%">${game.zones[`${me}.hand`].map(id => cardHtml(id)).join('')}</div>`;
  renderPool();
  renderControls();
  renderLog();
  renderMbar();
  if (rects) animateMoves(rects, prev);
  effects(prev);
}

function renderTopbar() {
  if (!game) return;
  const track = pid => {
    const points = game.players[pid].points;
    return `<span class="track">${Array.from({length: E.VICTORY}, (_, i) => `<i class="${i < points ? 'on' : ''} ${i === E.VICTORY - 1 ? 'final' : ''}"></i>`).join('')}</span>`;
  };
  const online = pid => role !== 'host' && role !== 'guest' ? '' : (pid === me || peers.some(p => p.clientId !== clientId)) ? '' : ' <span title="Nincs kapcsolatban">⚠</span>';
  $('scores').innerHTML = [me, opp()].map(pid => `<div class="score ${pid === me ? 'me' : 'opp'}" data-score="${pid}">
      <span class="who">${esc(game.players[pid].name)}${online(pid)}</span>${track(pid)}<span class="num">${game.players[pid].points}</span>
      ${game.mode === 'match' || game.players[pid].wins ? `<span class="wins">${game.players[pid].wins} nyert</span>` : ''}</div>`).join('');
  const t = game.turn;
  $('turn-info').innerHTML = `${room && room !== 'SOLO' ? `Szoba <span class="code">${room}</span> · ` : ''}${t.n ? `${t.n}. kör · <strong>${esc(game.players[t.player].name)}</strong>${t.started ? '' : ' (még nem kezdte el)'}` : 'Előkészület'}`;
  $('undo').disabled = !history.length;
  $('sound').textContent = soundOn ? '🔊' : '🔇';
}

function renderBanner() {
  const b = $('banner');
  let html = '';
  const p = game.players;
  if (game.phase === 'battlefields' && !p[me].bfPicked) html = `Match: válaszd ki a battlefieldedet. <button data-act="pick-bf">Választás</button>`;
  else if (game.phase === 'battlefields') html = `Várakozás: ${esc(p[opp()].name)} választ battlefieldet…`;
  else if (game.phase === 'mulligan' && !p[me].mulligan) html = `Mulligan: koppints legfeljebb 2 lapra a kezedben. <button class="primary" data-act="mulligan">Kész (${mulliganPick.size} csere)</button>`;
  else if (game.phase === 'mulligan') html = `Várakozás: ${esc(p[opp()].name)} mulliganje…`;
  else if (game.phase === 'over') html = `🏆 ${esc(p[game.winner].name)} nyert. ${role !== 'guest' ? '<button class="primary" data-act="rematch">Új játék</button>' : 'A házigazda indíthat új játékot.'}${game.mode === 'match' ? ' <span class="muted small">Match: a nyertes battlefieldje kimarad a következő játékból.</span>' : ''}`;
  else if (game.showdown) html = `⚔ Showdown a(z) ${Number(game.showdown.slice(2)) + 1}. battlefielden · Focus: <strong>${esc(p[game.focus]?.name || '')}</strong>${game.passes ? ` · ${game.passes} passz` : ''}
      <button data-act="sd-act">Léptem</button><button data-act="sd-pass">Passz</button><button data-act="sd-end">Showdown vége</button>`;
  else {
    const leader = game.order.find(pid => p[pid].points >= E.VICTORY && p[pid].points > p[E.other(game, pid)].points);
    if (leader) html = `${esc(p[leader].name)} elérte a ${E.VICTORY} pontot. <button class="primary" data-act="win" data-pid="${leader}">Győzelem rögzítése</button>`;
    else if (game.phase === 'ready' && !game.turn.started) html = `${esc(p[game.turn.first].name)} kezd. ${game.turn.player === me || role === 'solo' ? '<button class="primary" data-act="start-turn">Kör kezdése</button>' : ''}`;
  }
  b.innerHTML = html;
  b.hidden = !html;
}

function renderPool() {
  const pool = game.players[me].pool;
  const icon = dom => dom === 'Any' ? 'icons/rune-rainbow.svg' : `icons/rune-${dom.toLowerCase()}-filled.svg`;
  $('pool').innerHTML = `<span class="muted small">Rune Pool</span>
    <span class="chip energy">⚡ ${pool.e} Energy <button data-pool="e:-1">−</button><button data-pool="e:1">+</button></span>
    ${Object.entries(pool.p).map(([dom, n]) => `<span class="chip"><img src="${icon(dom)}" alt="">${n} ${dom} <button data-pool="p:${dom}:-1">−</button><button data-pool="p:${dom}:1">+</button></span>`).join('')}
    <button class="small" data-act="add-power" style="min-height:26px">+ Power</button>
    <label class="small muted" style="display:flex;gap:4px;align-items:center;width:auto"><input type="checkbox" id="autopay" style="width:auto" ${autoPay() ? 'checked' : ''}> Fizetés-segéd</label>`;
}

function renderControls() {
  const myTurn = game.turn.player === me;
  const t = game.turn;
  const playing = game.phase === 'play' || game.phase === 'ready';
  $('controls').innerHTML = `
    ${playing && myTurn && !t.started ? '<button class="primary" data-act="start-turn">Kör kezdése</button>' : ''}
    ${playing && myTurn && t.started ? '<button class="primary" data-act="end-turn">Kör vége</button>' : ''}
    ${role === 'solo' ? '<button data-act="swap">⇅ Oldalváltás</button>' : ''}
    <button data-act="draw">Húzás</button>
    <button data-act="channel">Channel 1</button>
    <button data-act="burn">Burn 1</button>
    <button data-act="shuffle">Keverés</button>
    <button data-act="points-minus">Pont −</button>
    <button data-act="points-plus">Pont +</button>
    <button data-act="dice">🎲 d6</button>
    <button data-act="coin">🪙 Pénz</button>`;
}

function renderMbar() {
  const bar = $('mbar');
  if (!mobile()) { bar.innerHTML = ''; return; }
  const pool = game.players[me].pool;
  const power = Object.entries(pool.p).map(([dom, n]) => `${n}${dom === 'Any' ? '◇' : dom[0]}`).join(' ');
  const t = game.turn;
  const playing = game.phase === 'play' || game.phase === 'ready';
  const myTurn = t.player === me;
  const last = [...game.log].reverse().find(e => e.kind !== 'hint') || {text: ''};
  bar.innerHTML = `<button type="button" class="mpool" data-act="panel" title="Rune Pool">⚡${pool.e}${power ? ' ◆' + esc(power) : ''}</button>
    ${playing && myTurn && !t.started ? '<button type="button" class="primary" data-act="start-turn">Kör kezdése</button>' : ''}
    ${playing && myTurn && t.started ? '<button type="button" class="primary" data-act="end-turn">Kör vége</button>' : ''}
    ${role === 'solo' ? '<button type="button" data-act="swap" title="Oldalváltás">⇅</button>' : ''}
    <button type="button" data-act="draw">Húzás</button>
    <button type="button" class="ticker" data-act="panel">${esc(last.text)}</button>
    <button type="button" data-act="panel" aria-label="Napló és vezérlők">⋯</button>`;
}

function renderLog() {
  const list = $('log');
  const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
  const canRewind = role !== 'guest' || true;
  list.innerHTML = game.log.map(entry => `<li class="${entry.kind} ${entry.by || ''} ${entry.by ? (entry.by === me ? 'me' : 'opp') : ''}">
    <span class="txt">${esc(entry.text)}</span>${canRewind && entry.kind !== 'chat' && entry.kind !== 'system' ? `<button data-rewind="${entry.n}" title="Visszatekerés e lépés elé">⟲</button>` : ''}</li>`).join('');
  if (atBottom || !lastLogN) list.scrollTop = list.scrollHeight;
}

/* ---------- effects ---------- */
function captureRects() {
  const rects = new Map();
  for (const el of document.querySelectorAll('#board .card[data-id], #hand .card[data-id]')) rects.set(el.dataset.id, el.getBoundingClientRect());
  for (const el of document.querySelectorAll('[data-pile]')) rects.set('zone:' + el.dataset.pile, el.getBoundingClientRect());
  for (const el of document.querySelectorAll('.opp-hand')) rects.set('zone:' + el.dataset.zone, el.getBoundingClientRect());
  return rects;
}

function animateMoves(rects, prev) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const el of document.querySelectorAll('#board .card[data-id], #hand .card[data-id]')) {
    const id = el.dataset.id;
    const now = el.getBoundingClientRect();
    let from = rects.get(id);
    if (!from) {
      const zone = E.zoneOf(prev, id);
      from = zone && rects.get('zone:' + zone);
      if (!from) continue;
    }
    const dx = from.left - now.left, dy = from.top - now.top;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
    const scale = from.width && now.width ? from.width / now.width : 1;
    el.animate([{transform: `translate(${dx}px, ${dy}px) scale(${scale})`, zIndex: 20}, {transform: getComputedStyle(el).transform === 'none' ? 'none' : getComputedStyle(el).transform}],
      {duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)'});
  }
}

function effects(prev) {
  const fresh = game.log.filter(e => e.n > lastLogN);
  const initial = !lastLogN;
  lastLogN = game.log.at(-1)?.n || lastLogN;
  if (initial || !prev) return;
  for (const entry of fresh) {
    switch (entry.kind) {
      case 'turn':
        if (entry.text.startsWith('──')) { turnBanner(entry.by); sound('turn'); }
        break;
      case 'score': case 'points': {
        for (const pid of game.order) {
          const delta = game.players[pid].points - prev.players[pid].points;
          if (delta > 0) pointBurst(pid, delta);
        }
        break;
      }
      case 'dmg': case 'buff': case 'mod': {
        const id = Object.keys(game.objs).find(i => game.objs[i].dmg !== prev.objs[i]?.dmg || game.objs[i].buff !== prev.objs[i]?.buff || game.objs[i].mod !== prev.objs[i]?.mod);
        if (id) {
          const o = game.objs[id], p = prev.objs[id];
          const d = (o.dmg - p.dmg) || (o.buff - p.buff) || (o.mod - p.mod);
          floatAt(id, entry.kind === 'dmg' ? (d > 0 ? `−${d}` : `+${-d}`) : `${d > 0 ? '+' : ''}${d}`, entry.kind === 'dmg' && d > 0 ? 'dmg' : 'buff');
          sound(entry.kind === 'dmg' && d > 0 ? 'hit' : 'buff');
        }
        break;
      }
      case 'shuffle':
        for (const el of document.querySelectorAll('[data-pile$=".deck"]')) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); }
        sound('shuffle');
        break;
      case 'burnout':
        fxEl('div', 'flash'); sound('bad');
        break;
      case 'win':
        for (let i = 0; i < 4; i++) setTimeout(() => sparks(innerWidth / 2, innerHeight / 2, 28), i * 220);
        sound('win');
        break;
      case 'draw': case 'move': case 'play': case 'rune': case 'channel':
        sound(entry.kind === 'play' ? 'play' : 'card');
        break;
      case 'chat':
        if (entry.by && entry.by !== me) sound('chat');
        break;
    }
  }
}

function fxEl(tag, cls, text = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  $('fx').append(el);
  el.addEventListener('animationend', () => el.remove());
  setTimeout(() => el.remove(), 3000);
  return el;
}
function floatAt(id, text, cls) {
  const card = document.querySelector(`.card[data-id="${id}"]`);
  if (!card) return;
  const r = card.getBoundingClientRect();
  const el = fxEl('div', 'float ' + cls, text);
  el.style.left = r.left + r.width / 2 - 12 + 'px';
  el.style.top = r.top + r.height / 3 + 'px';
}
function sparks(x, y, n = 16, color) {
  for (let i = 0; i < n; i++) {
    const el = fxEl('div', 'spark');
    const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 110;
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.style.background = color || ['#ffe1a3', '#9ce9ff', '#f4a4e5', '#caa4ff'][i % 4];
    el.style.setProperty('--dx', Math.cos(a) * d + 'px');
    el.style.setProperty('--dy', Math.sin(a) * d + 'px');
  }
}
function pointBurst(pid, delta) {
  const el = document.querySelector(`[data-score="${pid}"]`);
  if (!el) return;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
  const r = el.querySelector('.num').getBoundingClientRect();
  sparks(r.left + r.width / 2, r.top + r.height / 2, 18, pid === me ? '#9ce9ff' : '#f4a4e5');
  const f = fxEl('div', 'float point', `+${delta}`);
  f.style.left = r.left + 'px'; f.style.top = r.bottom + 4 + 'px';
  sound('point');
}
function turnBanner(pid) {
  const el = fxEl('div', 'turn-banner ' + (pid === me ? 'me' : 'opp'), pid === me ? 'A te köröd' : `${game.players[pid]?.name || ''} köre`);
  el.addEventListener('animationend', () => el.remove());
}

let audio;
function sound(kind) {
  if (!soundOn) return;
  try {
    audio ||= new AudioContext();
    const tones = {card: [520, .05], play: [660, .09, 880], hit: [180, .12], buff: [720, .08, 960], point: [784, .12, 1175], turn: [440, .14, 660],
      shuffle: [300, .05], bad: [140, .3], win: [523, .2, 1047], chat: [900, .06]}[kind] || [500, .05];
    const [f, len, f2] = tones;
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.type = kind === 'hit' || kind === 'bad' ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(f, audio.currentTime);
    if (f2) osc.frequency.exponentialRampToValueAtTime(f2, audio.currentTime + len);
    gain.gain.setValueAtTime(.08, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + len + .08);
    osc.connect(gain).connect(audio.destination);
    osc.start(); osc.stop(audio.currentTime + len + .1);
  } catch {}
}

/* ---------- menus, dialogs ---------- */
function closeMenu() { $('menu').hidden = true; }
function openMenu(x, y, title, items, image = null) {
  const menu = $('menu');
  const sheet = mobile();
  const buttons = items.map(item => {
    if (item === '-') return '<hr>';
    if (Array.isArray(item)) return `<div class="grp">${item.map(b => `<button data-i="${b.key}">${esc(b.label)}</button>`).join('')}</div>`;
    return `<button data-i="${item.key}">${esc(item.label)}</button>`;
  }).join('');
  menu.classList.toggle('sheet', sheet);
  menu.classList.toggle('wide', sheet && landscape());
  menu.innerHTML = sheet
    ? `<div class="sheet-body">${image ? `<img class="sheet-img" src="${esc(image)}" alt="">` : ''}<div class="sheet-actions"><div class="title">${esc(title)}</div>${buttons}<button data-i="close" class="close">Bezárás</button></div></div>`
    : `<div class="title">${esc(title)}</div>${buttons}`;
  const handlers = new Map(items.flat().filter(i => i && i !== '-').map(i => [i.key, i.run]));
  handlers.set('close', () => {});
  const openedAt = performance.now();
  menu.onclick = event => {
    // A tap opens the menu on pointerup; ignore the click that the same tap fires right after.
    if (performance.now() - openedAt < 350) return;
    const button = event.target.closest('button[data-i]');
    if (!button) return;
    const run = handlers.get(button.dataset.i);
    if (!button.dataset.keep) closeMenu();
    run?.();
  };
  menu.hidden = false;
  if (sheet) { menu.style.left = ''; menu.style.top = ''; return; }
  const r = menu.getBoundingClientRect();
  menu.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
}

function ask(title, html, buttons) {
  return new Promise(resolve => {
    const d = $('dialog');
    d.innerHTML = `<h3>${esc(title)}</h3>${html}<div class="actions">${buttons.map(([value, label], i) => `<button value="${value}" class="${i === buttons.length - 1 ? 'primary' : ''}">${esc(label)}</button>`).join('')}</div>`;
    d.onclick = event => {
      const b = event.target.closest('.actions button');
      if (b) { d.close(); resolve(b.value); }
    };
    d.onclose = () => resolve(d.returnValue || 'cancel');
    d.showModal();
  });
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 2600);
}

let item = 0;
const mk = (label, run) => ({key: 'k' + item++, label, run});

function bfTargets(build) {
  return game.bfs.map((bf, i) => build(bf, i));
}

function cardMenu(id, x, y) {
  const obj = game.objs[id];
  if (!obj) return;
  const zone = E.zoneOf(game, id) || '';
  const code = obj.code;
  const owner = obj.owner;
  const mine = owner === me || role === 'solo';
  const visible = canSee(obj);
  if (!visible && !mine) return toast(zone.endsWith('.hand') ? `${game.players[owner].name} kezében ${game.zones[zone].length} lap van.` : 'Rejtett lap.');
  const title = visible ? cardName(code) : 'Lefordított lap';
  const items = [];
  const move = (to, extra = {}) => dispatch({type: 'move', ids: [id], to, ...extra});
  if (visible && !mobile()) items.push(mk('🔍 Nagyítás', () => showPreview(id, true)));
  const pickMove = mk('↔ Mozgatás: koppints a célra', () => startPendingMove(id));

  if (zone.endsWith('.hand') && mine) {
    if (game.phase === 'mulligan' && !game.players[me].mulligan) {
      items.push(mk(mulliganPick.has(id) ? 'Mulligan: mégse' : 'Mulligan: cserélem', () => toggleMulligan(id)));
    }
    items.push(mk('Kijátszás a Base-re', () => playCard(id, `${owner}.base`)));
    items.push(...bfTargets((bf, i) => mk(`Kijátszás a(z) ${i + 1}. battlefieldre`, () => playCard(id, `${bf.zone}.${owner}`))));
    items.push(mk('Chainre (spell)', () => playCard(id, 'chain')));
    items.push(...bfTargets((bf, i) => mk(`Elrejtés (Hidden) a(z) ${i + 1}. battlefielden`, () => playCard(id, `${bf.zone}.fd.${owner}`))));
    items.push(pickMove, '-');
    items.push(mk(obj.rev ? 'Felfedés vége' : 'Felfedés (Reveal)', () => dispatch({type: 'reveal', id})));
    items.push(mk('Eldobás (Trash)', () => move(`${owner}.trash`)));
    items.push([mk('Pakli tetejére', () => move(`${owner}.deck`, {position: 'top'})), mk('Pakli aljára', () => move(`${owner}.deck`, {position: 'bottom'}))]);
    items.push(mk('Banish', () => move(`${owner}.banish`)));
  } else if (zone.endsWith('.runes')) {
    items.push(mk('⚡ Energy (exhaust)', () => dispatch({type: 'runeEnergy', id})));
    items.push(mk(`◆ ${runeDomain(id)} Power (recycle)`, () => dispatch({type: 'runePower', id, domain: runeDomain(id)})));
    items.push(mk(obj.ex ? 'Ready' : 'Exhaust (Energy nélkül)', () => dispatch({type: 'exhaust', ids: [id]})));
    items.push(mk('Rúnapakli aljára', () => move(`${owner}.runeDeck`, {position: 'bottom'})));
  } else if (zone === 'chain') {
    const top = game.zones.chain.at(-1) === id;
    if (top) items.push(mk('Végrehajtás (→ Trash)', () => dispatch({type: 'chainResolve'})));
    items.push(mk('Base-re (unit / gear)', () => move(`${owner}.base`, {enterExhausted: isUnit(code)})));
    items.push(mk('Counter (→ Trash)', () => move(`${owner}.trash`)));
    items.push(mk('Vissza kézbe', () => move(`${owner}.hand`)));
  } else if (zone.endsWith('.champ')) {
    items.push(mk('Kijátszás a Base-re', () => playCard(id, `${owner}.base`)));
    items.push(...bfTargets((bf, i) => mk(`Kijátszás a(z) ${i + 1}. battlefieldre`, () => playCard(id, `${bf.zone}.${owner}`))));
    items.push(mk('Kézbe', () => move(`${owner}.hand`)));
  } else if (zone.endsWith('.legend')) {
    items.push(mk(obj.ex ? 'Ready' : 'Exhaust', () => dispatch({type: 'exhaust', ids: [id]})));
  } else if (/^bf\d$/.test(zone)) {
    return battlefieldMenu(zone, x, y);
  } else if (zone.endsWith('.trash') || zone.endsWith('.banish') || zone.endsWith('.deck') || zone.endsWith('.side')) {
    return openPile(zone);
  } else {
    // Board: base, battlefields, hidden.
    items.push(mk(obj.ex ? 'Ready' : 'Exhaust', () => dispatch({type: 'exhaust', ids: [id]})));
    if (/\.fd\./.test(zone)) {
      items.push(mk('Kijátszás innen (felfordít)', () => move(zone.replace('.fd', ''), {})));
      items.push(mk('Felfordítás', () => dispatch({type: 'flip', id})));
    }
    const here = zone;
    const dests = [`${owner}.base`, ...game.bfs.map(bf => `${bf.zone}.${owner}`)].filter(z => z !== here);
    items.push('-');
    for (const dest of dests) items.push(mk(`Mozgás → ${dest.endsWith('.base') ? 'Base' : `${Number(dest[2]) + 1}. battlefield`} (exhaust)`, () => move(dest, {exhaust: true})));
    if (!zone.endsWith('.base')) items.push(mk('Recall (Base, nem mozgás)', () => move(`${owner}.base`)));
    items.push(pickMove);
    items.push('-');
    items.push([mk('Sebzés +1', () => dispatch({type: 'counter', id, field: 'dmg', delta: 1})), mk('−1', () => dispatch({type: 'counter', id, field: 'dmg', delta: -1}))]);
    items.push([mk('Buff +1', () => dispatch({type: 'counter', id, field: 'buff', delta: 1})), mk('−1', () => dispatch({type: 'counter', id, field: 'buff', delta: -1}))]);
    items.push([mk('Might +1', () => dispatch({type: 'counter', id, field: 'mod', delta: 1})), mk('−1', () => dispatch({type: 'counter', id, field: 'mod', delta: -1}))]);
    items.push(mk(obj.stun ? 'Stun vége' : 'Stun', () => dispatch({type: 'counter', id, field: 'stun'})));
    items.push('-');
    items.push(mk('☠ Kill (→ Trash)', () => move(`${owner}.trash`)));
    items.push(mk('Banish', () => move(`${owner}.banish`)));
    items.push(mk('Kézbe', () => move(`${owner}.hand`)));
    items.push([mk('Pakli teteje', () => move(`${owner}.deck`, {position: 'top'})), mk('Pakli alja', () => move(`${owner}.deck`, {position: 'bottom'}))]);
  }
  openMenu(x, y, title, items, visible ? info(code)?.image : null);
}

function battlefieldMenu(bfZone, x, y) {
  const n = Number(bfZone.slice(2)) + 1;
  const items = [
    ...(mobile() ? [] : [mk('🔍 Nagyítás', () => game.zones[bfZone][0] && showPreview(game.zones[bfZone][0], true))]),
    mk('Showdown indítása itt (Focus: én)', () => dispatch({type: 'showdown', bf: bfZone, focus: me})),
    mk('Irányító: én', () => dispatch({type: 'control', bf: bfZone, pid: me})),
    mk(`Irányító: ${game.players[opp()].name}`, () => dispatch({type: 'control', bf: bfZone, pid: opp()})),
    mk('Irányító: senki', () => dispatch({type: 'control', bf: bfZone, pid: null})),
    mk(`${game.players[opp()].name}: Conquer itt`, () => score(bfZone, 'conquer', opp())),
    mk(`${game.players[opp()].name}: Hold itt`, () => score(bfZone, 'hold', opp())),
  ];
  const bfCard = game.zones[bfZone][0];
  openMenu(x, y, bfCard ? cardName(game.objs[bfCard].code) : `${n}. battlefield`, items, bfCard ? info(game.objs[bfCard].code)?.image : null);
}

async function score(bf, kind, pid = me) {
  if (kind === 'conquer') {
    const check = E.finalPointCheck(game, pid, bf);
    if (check) {
      const missing = check.missing.map(z => Number(z.slice(2)) + 1).join(', ');
      const choice = await ask('Final point szabály', `<p>${esc(game.players[pid].name)} 7 ponton áll. Conquerrel a 8. pont csak akkor jár, ha ebben a körben minden más battlefieldről is pontozott.</p>
        <p>Ebben a körben még nem pontozott: <strong>${missing}. battlefield</strong>. A szabály szerint pont helyett húz egy lapot.</p>`,
        [['cancel', 'Mégse'], ['point', 'Mégis pontot adok'], ['draw', 'Lapot húz (szabály szerint)']]);
      if (choice === 'cancel') return;
      return dispatch({type: 'score', bf, kind, pid, instead: choice === 'draw' ? 'draw' : null});
    }
  }
  dispatch({type: 'score', bf, kind, pid});
}

function runeMenu(pid, dom, x, y) {
  if (pid !== me && role !== 'solo') return toast('Ezek az ellenfél rúnái.');
  const runes = game.zones[`${pid}.runes`].filter(id => runeDomain(id) === dom);
  const ready = runes.find(id => !game.objs[id].ex);
  const spent = runes.find(id => game.objs[id].ex) || ready;
  openMenu(x, y, `${dom} rúnák: ${runes.filter(id => !game.objs[id].ex).length} ready / ${runes.length}`, [
    ...(ready ? [mk('⚡ +1 Energy (egy rúna exhaust)', () => dispatch({type: 'runeEnergy', id: ready}))] : []),
    ...(spent ? [mk(`◆ +1 ${dom} Power (egy rúna recycle)`, () => dispatch({type: 'runePower', id: spent, domain: dom}))] : []),
    ...(ready ? [mk('Exhaust Energy nélkül', () => dispatch({type: 'exhaust', ids: [ready], value: true}))] : []),
    ...(runes.some(id => game.objs[id].ex) ? [mk('Ready (egy rúna)', () => dispatch({type: 'exhaust', ids: [runes.find(id => game.objs[id].ex)], value: false}))] : []),
    mk('Rúnák egyenként…', () => openRunes(pid)),
  ], info(game.objs[runes[0]]?.code)?.image);
}

function openRunes(pid) {
  const d = $('dialog');
  const ids = game.zones[`${pid}.runes`];
  d.innerHTML = `<h3>Rúnák (${ids.filter(id => !game.objs[id].ex).length} ready / ${ids.length})</h3><p class="muted small">Koppints egy rúnára.</p>
    <div class="grid">${ids.map(id => `<div class="item">${cardHtml(id)}<span>${game.objs[id].ex ? 'exhausted' : 'ready'}</span></div>`).join('')}</div><div class="actions"><button value="close">Bezárás</button></div>`;
  d.onclick = event => {
    const card = event.target.closest('.card[data-id]');
    if (card) { d.close(); const r = card.getBoundingClientRect(); return cardMenu(card.dataset.id, r.left, r.bottom); }
    if (event.target.closest('button[value="close"]')) d.close();
  };
  d.showModal();
}

let pendingMove = null;
function startPendingMove(id) {
  pendingMove = id;
  document.body.classList.add('picking');
  document.querySelector(`.card[data-id="${id}"]`)?.classList.add('lifted');
  toast('Koppints a célhelyre. Mégse: koppints újra a lapra.');
}
function finishPendingMove(zoneEl) {
  const id = pendingMove;
  pendingMove = null;
  document.body.classList.remove('picking');
  for (const el of document.querySelectorAll('.lifted')) el.classList.remove('lifted');
  if (id && zoneEl?.dataset.zone) moveCardTo(id, zoneEl.dataset.zone);
}

function toggleMulligan(id) {
  if (mulliganPick.has(id)) mulliganPick.delete(id);
  else if (mulliganPick.size < 2) mulliganPick.add(id);
  else toast('Legfeljebb 2 lapot cserélhetsz.');
  render(null);
}

function openPile(zone) {
  const ids = game.zones[zone] || [];
  const owner = E.ownerOfZone(zone);
  const mine = owner === me || role === 'solo';
  const hiddenPile = zone.endsWith('.deck') || zone.endsWith('.runeDeck') || zone.endsWith('.side');
  if (hiddenPile && !mine) return toast(`${ids.length} lap.`);
  const d = $('dialog');
  const label = {deck: 'Pakli', runeDeck: 'Rúnapakli', trash: 'Trash', banish: 'Banishment', side: 'Sideboard'}[zone.split('.')[1]] || zone;
  let peek = hiddenPile && zone.endsWith('.deck') ? 0 : ids.length;
  const draw = () => {
    const shown = zone.endsWith('.deck') ? ids.slice(0, peek) : ids;
    d.innerHTML = `<h3>${esc(game.players[owner].name)} · ${label} (${ids.length})</h3>
      ${zone.endsWith('.deck') ? `<div class="actions" style="justify-content:flex-start">
        <button data-peek="1">Felső 1</button><button data-peek="3">Felső 3</button><button data-peek="5">Felső 5</button><button data-peek="all">Az egész (keresés)</button>
        <button data-do="shuffle">Keverés</button></div>` : ''}
      <p class="muted small">${shown.length ? 'Koppints egy lapra a lehetőségekért.' : zone.endsWith('.deck') ? 'Válaszd ki, mennyit nézel meg. A napló rögzíti.' : 'Üres.'}</p>
      <div class="grid">${shown.map((id, i) => `<div class="item">${cardHtmlVisible(id)}<span>${zone.endsWith('.deck') ? `#${i + 1} ` : ''}${esc(cardName(game.objs[id].code))}</span></div>`).join('')}</div>
      <div class="actions"><button value="close">Bezárás</button></div>`;
  };
  draw();
  d.onclick = event => {
    const peekButton = event.target.closest('[data-peek]');
    if (peekButton) {
      peek = peekButton.dataset.peek === 'all' ? ids.length : Number(peekButton.dataset.peek);
      dispatch({type: 'chat', text: peek === ids.length ? 'átnézi a pakliját' : `megnézi a paklija felső ${peek} lapját`});
      return draw();
    }
    if (event.target.closest('[data-do="shuffle"]')) { d.close(); return dispatch({type: 'shuffle', zone}); }
    if (event.target.closest('.actions button[value="close"]')) return d.close();
    const card = event.target.closest('.card[data-id]');
    if (card && mine) {
      const r = card.getBoundingClientRect();
      const id = card.dataset.id;
      const go = (to, extra = {}) => { d.close(); dispatch({type: 'move', ids: [id], to, ...extra}); };
      openMenu(r.left, r.bottom, cardName(game.objs[id].code), [
        mk('Kézbe', () => go(`${owner}.hand`)),
        mk('Base-re', () => go(`${owner}.base`, {enterExhausted: isUnit(game.objs[id].code)})),
        mk('Trash', () => go(`${owner}.trash`)),
        mk('Banish', () => go(`${owner}.banish`)),
        mk('Pakli tetejére', () => go(`${owner}.deck`, {position: 'top'})),
        mk('Pakli aljára', () => go(`${owner}.deck`, {position: 'bottom'})),
        ...(zone.endsWith('.runeDeck') ? [mk('Rúnák közé (channel)', () => go(`${owner}.runes`))] : []),
      ]);
      $('menu').style.zIndex = 1000;
      d.close();
    }
  };
  d.showModal();
}
function cardHtmlVisible(id) {
  const card = info(game.objs[id].code);
  return `<div class="card" data-id="${id}">${card?.image ? `<img src="${esc(card.image)}" alt="" loading="lazy">` : textFace(card)}</div>`;
}

function formatText(text) {
  return esc(String(text || '').replace(/&(gt|lt|amp|quot|#39);/g, (_, k) => ({gt: '>', lt: '<', amp: '&', quot: '"', '#39': "'"}[k])))
    .replace(/:rb_energy_(\d+):|:rb_rune_(fury|calm|mind|body|chaos|order|rainbow):|:rb_(might|exhaust):/g, (token, energy, domain, other) => {
      if (energy !== undefined) return `<span class="energy-icon">${energy}</span>`;
      const file = domain ? `rune-${domain}${domain === 'rainbow' ? '' : '-filled'}` : other;
      return `<img src="icons/${file}.svg" alt="${domain || other}">`;
    });
}

function showPreview(id, full = false) {
  const obj = game?.objs[id];
  if (!obj || !canSee(obj)) return hidePreview();
  const card = info(obj.code);
  if (!card) return hidePreview();
  const p = $('preview');
  p.classList.toggle('full', full);
  p.innerHTML = `${card.image ? `<img src="${esc(card.image)}" alt="">` : ''}
    <div class="meta"><span class="tag">${esc(card.type)}</span>${card.cost != null ? `<span class="tag">⚡${card.cost}</span>` : ''}${card.power ? `<span class="tag">◆${card.power}</span>` : ''}${card.might != null ? `<span class="tag">⚔${card.might}</span>` : ''}${(card.domain || []).map(d => `<span class="tag">${esc(d)}</span>`).join('')}${card.banned ? '<span class="tag" style="color:var(--bad)">Tiltott</span>' : ''}</div>
    <div class="ptext">${formatText(card.text)}</div>
    ${card.errata ? `<div class="ptext muted"><strong>Errata:</strong> ${esc(card.errata)}</div>` : ''}
    ${full ? '<div class="actions"><button onclick="this.closest(\'.preview\').hidden=true">Bezárás</button></div>' : ''}`;
  p.hidden = false;
}
function hidePreview() { if (!$('preview').classList.contains('full')) $('preview').hidden = true; }

/* ---------- drag & drop ---------- */
// Mouse: drag straight away. Touch: hold ~0.3 s to lift the card (a short swipe still scrolls), then drag.
let drag = null;
function onPointerDown(event) {
  if (event.button === 2) return;
  const card = event.target.closest('.card[data-id]');
  if (!card || card.closest('dialog')) return;
  const touch = event.pointerType !== 'mouse';
  drag = {id: card.dataset.id, el: card, x: event.clientX, y: event.clientY, moved: false, armed: !touch, touch};
  if (touch) drag.timer = setTimeout(() => {
    if (drag && !drag.moved) { drag.armed = true; drag.el.classList.add('lifted'); navigator.vibrate?.(12); }
  }, 280);
}
function canDrag(id) {
  const obj = game.objs[id];
  return obj.owner === me || role === 'solo' || E.isPublic(E.zoneOf(game, id) || '');
}
function onPointerMove(event) {
  if (!drag) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.moved && Math.hypot(dx, dy) < 8) return;
  if (!drag.armed) { clearTimeout(drag.timer); drag = null; return; } // a swipe: let the page scroll
  if (!canDrag(drag.id)) return;
  if (!drag.moved) {
    drag.moved = true;
    hidePreview();
    const r = drag.el.getBoundingClientRect();
    drag.ghost = drag.el.cloneNode(true);
    drag.ghost.classList.add('ghost');
    drag.ghost.classList.remove('lifted');
    drag.ghost.style.width = r.width + 'px';
    drag.off = drag.touch ? {x: r.width / 2, y: r.height * .9} : {x: drag.x - r.left, y: drag.y - r.top};
    document.body.append(drag.ghost);
    drag.el.classList.add('dragging');
  }
  drag.ghost.style.left = event.clientX - drag.off.x + 'px';
  drag.ghost.style.top = event.clientY - drag.off.y + 'px';
  for (const z of document.querySelectorAll('.drop-ok')) z.classList.remove('drop-ok');
  zoneAt(event.clientX, event.clientY)?.classList.add('drop-ok');
}
function zoneAt(x, y) {
  if (drag?.ghost) drag.ghost.style.display = 'none';
  const el = document.elementFromPoint(x, y);
  if (drag?.ghost) drag.ghost.style.display = '';
  return el?.closest('[data-zone]');
}
function onPointerUp(event) {
  if (!drag) return;
  clearTimeout(drag.timer);
  const d = drag;
  drag = null;
  d.el.classList.remove('lifted');
  for (const z of document.querySelectorAll('.drop-ok')) z.classList.remove('drop-ok');
  if (!d.moved) {
    if (pendingMove) {
      if (d.id === pendingMove) return finishPendingMove(null);
      return finishPendingMove(event.target.closest('[data-zone]'));
    }
    const zone = E.zoneOf(game, d.id) || '';
    if (game.phase === 'mulligan' && zone === `${me}.hand` && !game.players[me].mulligan) return toggleMulligan(d.id);
    if (zone.endsWith('.runes') && event.pointerType === 'mouse' && event.altKey) return dispatch({type: 'runeEnergy', id: d.id});
    return cardMenu(d.id, event.clientX, event.clientY);
  }
  d.ghost?.remove();
  d.el.classList.remove('dragging');
  const target = zoneAt(event.clientX, event.clientY);
  if (target) moveCardTo(d.id, target.dataset.zone);
}

function moveCardTo(id, to) {
  const obj = game.objs[id];
  const from = E.zoneOf(game, id);
  if (!obj || !to || to === from) return;
  if (!canDrag(id)) return toast('Ezt a lapot nem mozgathatod.');
  if (/^bf\d$/.test(to)) to = `${to}.${obj.owner}`; // dropped on the battlefield card itself
  // A player's own areas only take their own cards (the chain is shared).
  const zoneOwner = E.ownerOfZone(to);
  if (zoneOwner && zoneOwner !== obj.owner) to = to.replace(zoneOwner, obj.owner);
  if (from?.endsWith('.hand') || from?.endsWith('.champ')) {
    if (to.endsWith('.base') || /^bf\d\.(fd\.)?p\d$/.test(to) || to === 'chain') return playCard(id, to);
  }
  const standardMove = E.isBoard(from || '') && E.isBoard(to) && (from.endsWith('.base') || to.endsWith('.base') || from.startsWith('bf')) && !to.includes('.fd.');
  dispatch({type: 'move', ids: [id], to, exhaust: standardMove && isUnit(obj.code) && !obj.ex, enterExhausted: isUnit(obj.code) && !E.isBoard(from || '') && !to.endsWith('.hand')});
}

/* ---------- table events ---------- */
function showTable() {
  $('lobby').hidden = true;
  $('table').hidden = false;
  applyLayout();
  document.title = 'Riftbound · Asztal' + (room && room !== 'SOLO' ? ' · ' + room : '');
}

async function onTableClick(event) {
  if (pendingMove && !event.target.closest('.card[data-id]')) {
    const zoneEl = event.target.closest('[data-zone]');
    if (zoneEl || !event.target.closest('button')) return finishPendingMove(zoneEl);
  }
  const runeChip = event.target.closest('[data-rune-dom]');
  if (runeChip) { const r = runeChip.getBoundingClientRect(); return runeMenu(runeChip.dataset.runeOwner, runeChip.dataset.runeDom, r.left, r.bottom); }
  const pile = event.target.closest('[data-pile]');
  if (pile && !event.target.closest('.card[data-id]')) return openPile(pile.dataset.pile);
  const poolButton = event.target.closest('[data-pool]');
  if (poolButton) {
    const [kind, a, b] = poolButton.dataset.pool.split(':');
    return dispatch(kind === 'e' ? {type: 'pool', e: Number(a)} : {type: 'pool', p: {[a]: Number(b)}});
  }
  const rewindButton = event.target.closest('[data-rewind]');
  if (rewindButton) {
    const n = Number(rewindButton.dataset.rewind);
    const ok = await ask('Visszatekerés', `<p>Visszaállítod a játékot a(z) #${n} lépés előtti állapotra? Az utána történtek elvesznek${role === 'guest' ? ' (a házigazda gépén fut a játék)' : ''}.</p>`, [['cancel', 'Mégse'], ['ok', 'Visszatekerés']]);
    if (ok === 'ok') rewind(n);
    return;
  }
  const bfButton = event.target.closest('[data-bf-act]');
  if (bfButton) {
    const zone = bfButton.dataset.bfZone;
    if (bfButton.dataset.bfAct === 'menu') { const r = bfButton.getBoundingClientRect(); return battlefieldMenu(zone, r.left, r.bottom); }
    return score(zone, bfButton.dataset.bfAct);
  }
  const act = event.target.closest('[data-act]')?.dataset.act;
  if (!act) return;
  switch (act) {
    case 'start-turn': return dispatch({type: 'startTurn', pid: game.turn.player});
    case 'end-turn': return dispatch({type: 'endTurn'});
    case 'draw': return dispatch({type: 'draw', n: 1});
    case 'channel': return dispatch({type: 'channel', n: 1});
    case 'burn': return dispatch({type: 'burn', n: 1});
    case 'shuffle': return dispatch({type: 'shuffle', zone: `${me}.deck`});
    case 'points-plus': return dispatch({type: 'points', delta: 1});
    case 'points-minus': return dispatch({type: 'points', delta: -1});
    case 'dice': return dispatch({type: 'roll', sides: 6});
    case 'coin': return dispatch({type: 'roll', sides: 2});
    case 'resolve': return dispatch({type: 'chainResolve'});
    case 'sd-pass': return dispatch({type: 'pass'});
    case 'sd-act': return dispatch({type: 'act'});
    case 'sd-end': return dispatch({type: 'showdown', bf: null});
    case 'win': return dispatch({type: 'win', pid: event.target.closest('[data-act]').dataset.pid});
    case 'mulligan': {
      const ids = [...mulliganPick];
      mulliganPick.clear();
      return dispatch({type: 'mulligan', ids});
    }
    case 'pick-bf': return pickBattlefieldDialog();
    case 'panel': return $('panel').classList.toggle('open');
    case 'swap': me = opp(); mulliganPick.clear(); return render(null);
    case 'rematch': return rematch();
    case 'add-power': {
      const r = event.target.getBoundingClientRect();
      return openMenu(r.left, r.bottom, 'Power hozzáadása', [...DOMAINS, 'Any'].map(dom => mk(dom === 'Any' ? 'Bármely (rainbow)' : dom, () => dispatch({type: 'pool', p: {[dom]: 1}}))));
    }
  }
}

async function pickBattlefieldDialog() {
  const pool = game.zones[`${me}.bfpool`];
  const d = $('dialog');
  d.innerHTML = `<h3>Válaszd ki a battlefieldedet</h3><div class="grid">${pool.map(id => `<div class="item">${cardHtmlVisible(id)}<span>${esc(cardName(game.objs[id].code))}</span></div>`).join('')}</div><div class="actions"><button value="close">Mégse</button></div>`;
  d.onclick = event => {
    const card = event.target.closest('.card[data-id]');
    if (card) { d.close(); dispatch({type: 'pickBattlefield', id: card.dataset.id}); }
    if (event.target.closest('button[value="close"]')) d.close();
  };
  d.showModal();
}

async function rematch() {
  const choice = await ask('Új játék', `<p>Ugyanazokkal a paklikkal indul. A győzelmek száma megmarad.</p>`, [['cancel', 'Mégse'], ['ok', 'Indítás']]);
  if (choice !== 'ok') return;
  if (role === 'solo') {
    const s = loadSession();
    return startGame({names: {p1: game.players.p1.name, p2: game.players.p2.name}, decks: {p1: s.deck, p2: s.oppDeck}, keepWins: true});
  }
  if (role === 'host' && guest) return startOnline(true);
  toast('Az ellenfél nincs csatlakozva.');
}

function onKey(event) {
  if (!game || $('table').hidden || event.target.closest('input, textarea, dialog')) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); return undo(); }
  const hovered = document.querySelector('.card[data-id]:hover')?.dataset.id;
  const key = event.key.toLowerCase();
  if (key === 'escape') { closeMenu(); $('preview').hidden = true; if (pendingMove) finishPendingMove(null); return; }
  if (key === 'd') return dispatch({type: 'draw', n: 1});
  if (!hovered) return;
  if (key === 'e') dispatch({type: 'exhaust', ids: [hovered]});
  else if (key === 'k') dispatch({type: 'move', ids: [hovered], to: `${game.objs[hovered].owner}.trash`});
  else if (key === '+' || key === '=') dispatch({type: 'counter', id: hovered, field: 'dmg', delta: 1});
  else if (key === '-') dispatch({type: 'counter', id: hovered, field: 'dmg', delta: -1});
  else if (key === 'b') dispatch({type: 'counter', id: hovered, field: 'buff', delta: 1});
}

/* ---------- startup ---------- */
async function init() {
  catalog = await store.loadCatalog().catch(() => ({cards: []}));
  byCode = new Map(catalog.cards.map(card => [card.code.toUpperCase(), card]));
  for (const card of catalog.cards) {
    const key = nameKey(card.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(card);
  }
  tournament = await fetch(store.dataUrl('decks.json'), {cache: 'no-cache'}).then(r => r.ok ? r.json() : {decks: []}).catch(() => ({decks: []}));
  tournament.decks ||= [];

  $('my-name').value = loadSession()?.name || store.activeProfile().name || '';
  deckOptions($('deck-select'));
  deckOptions($('opp-select'));
  if ($('deck-select').options.length > 1) $('deck-select').selectedIndex = 1;
  if ($('opp-select').options.length > 2) $('opp-select').selectedIndex = 2;
  for (const id of ['deck-select', 'deck-paste', 'opp-select', 'opp-paste']) $(id).addEventListener('input', renderDeckSummary);
  renderDeckSummary();

  $('create-room').onclick = () => createRoom().catch(() => {});
  $('join-form').onsubmit = event => {
    event.preventDefault();
    const code = $('join-code').value.trim().toUpperCase();
    if (code.length !== 5) return lobbyError('A szobakód 5 karakter.');
    joinExisting(code).catch(() => {});
  };
  $('start-online').onclick = () => guest && startOnline();
  $('start-solo').onclick = () => startSolo();
  $('copy-link').onclick = () => { navigator.clipboard?.writeText($('room-link').value); toast('Link kimásolva.'); };

  const params = new URLSearchParams(location.search);
  if (params.get('room')) $('join-code').value = params.get('room').toUpperCase();

  // Resume a game after a reload.
  const session = loadSession();
  if (session?.code) {
    const saved = (() => { try { return JSON.parse(localStorage.getItem(gameKey(session.code)) || 'null'); } catch { return null; } })();
    const canResume = session.role === 'guest' || saved?.game;
    if (canResume) {
      $('resume').hidden = false;
      $('resume').innerHTML = `<span>Félbehagyott játék: ${session.role === 'solo' ? 'egyéni gyakorlás' : `szoba <span class="code">${session.code}</span>`}</span><button class="primary" id="resume-go">Folytatás</button><button id="resume-drop">Elvetés</button>`;
      $('resume-go').onclick = async () => {
        role = session.role; room = session.code; me = role === 'guest' ? 'p2' : 'p1';
        if (role !== 'guest') { game = saved.game; history = saved.history || []; }
        if (role !== 'solo') {
          try { await connect(); } catch { return; }
          if (role === 'guest') { sendJoin(); $('room-box').hidden = false; $('room-code').textContent = room; $('start-online').hidden = true; return; }
        }
        showTable(); render(null); broadcast();
      };
      $('resume-drop').onclick = () => { localStorage.removeItem(SESSION_KEY); localStorage.removeItem(gameKey(session.code)); $('resume').hidden = true; };
    }
  }

  const tableEl = $('table');
  tableEl.addEventListener('click', onTableClick);
  tableEl.addEventListener('pointerdown', onPointerDown);
  addEventListener('pointermove', onPointerMove);
  addEventListener('pointerup', onPointerUp);
  addEventListener('touchmove', event => { if (drag?.armed) event.preventDefault(); }, {passive: false});
  addEventListener('resize', () => { if (game && !$('table').hidden) { closeMenu(); render(null); } });
  addEventListener('pointercancel', () => { if (drag) { drag.ghost?.remove(); drag.el.classList.remove('dragging'); drag = null; } });
  tableEl.addEventListener('contextmenu', event => {
    const card = event.target.closest('.card[data-id]');
    if (card) { event.preventDefault(); cardMenu(card.dataset.id, event.clientX, event.clientY); }
  });
  tableEl.addEventListener('mouseover', event => {
    const card = event.target.closest('.card[data-id]');
    if (card && matchMedia('(hover: hover)').matches) showPreview(card.dataset.id);
  });
  tableEl.addEventListener('mouseout', event => { if (event.target.closest('.card[data-id]')) hidePreview(); });
  tableEl.addEventListener('change', event => {
    if (event.target.id === 'autopay') localStorage.setItem('kp-play-autopay', event.target.checked ? '1' : '0');
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('#menu') && !event.target.closest('.card[data-id]')) closeMenu();
    if (mobile() && !event.target.closest('#panel') && !event.target.closest('#mbar') && !event.target.closest('dialog')) $('panel').classList.remove('open');
  });
  addEventListener('keydown', onKey);
  $('undo').onclick = () => undo();
  $('sound').onclick = () => { soundOn = !soundOn; localStorage.setItem('kp-play-sound', soundOn ? '1' : '0'); renderTopbar(); };
  $('panel-toggle').onclick = () => $('panel').classList.toggle('open');
  $('menu-button').onclick = event => {
    const r = event.target.getBoundingClientRect();
    openMenu(r.left, r.bottom, 'Menü', [
      mk(seeAll() ? 'Az ellenfél keze rejtve (gyakorlás)' : 'Mindkét kéz látszik (gyakorlás)', () => { localStorage.setItem('kp-play-seeall', seeAll() ? '0' : '1'); render(null); }),
      mk('Gyorsbillentyűk', () => ask('Gyorsbillentyűk', `<p>A kurzor alatti lapra: <b>E</b> exhaust/ready · <b>K</b> kill · <b>+ / −</b> sebzés · <b>B</b> buff<br><b>D</b> húzás · <b>Ctrl+Z</b> visszavonás · <b>Esc</b> bezár<br>Lap húzása: mozgatás. Koppintás vagy jobb klikk: menü. Hosszú nyomás telefonon: nagyítás.</p>`, [['ok', 'Rendben']])),
      mk('Szabálykönyv (puska)', () => ask('Gyors szabályok', `<p><b>Kör:</b> Awaken → Beginning (Hold) → Channel 2 → Draw 1 → Main → Ending (minden sebzés gyógyul).<br><b>Győzelem:</b> 8 pont és több, mint az ellenfélé.<br><b>Final point:</b> 7 pontnál a Conquer csak akkor ad pontot, ha a körben minden más battlefieldről is pontoztál, különben húzol. Hold mindig ad.<br><b>Showdown:</b> csak Action/Reaction; két passz egymás után = vége.<br><b>Combat:</b> Tank kapja először, Backline utoljára; halálos sebzést egy unitra kell rakni, mielőtt továbblépsz.</p>`, [['ok', 'Rendben']])),
      ...(role === 'host' || role === 'solo' ? [mk('Új játék', rematch)] : []),
      mk('Kilépés a lobbiba', () => { net?.close(); net = null; game = null; location.href = location.pathname; }),
    ]);
  };
  $('chat').onsubmit = event => {
    event.preventDefault();
    const text = $('chat-input').value.trim();
    if (text) dispatch({type: 'chat', text});
    $('chat-input').value = '';
  };
  $('chat').querySelector('.quick').onclick = event => {
    const say = event.target.closest('[data-say]')?.dataset.say;
    if (say) dispatch({type: 'chat', text: say});
  };
}

init();
