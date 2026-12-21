// Manual play table: game state and the actions players perform on it.
// Pure functions, no DOM. The table never decides what is legal: every action is the
// player's own move. It only keeps track of cards, counters and points, and gives hints.
//
// State shape (JSON, sent over the network):
//   objs:  {id: {id, code, owner, ex, dmg, buff, stun, mod, fd, rev}}
//   zones: {'p1.hand': [ids], 'p1.deck': [...], 'bf0.p1': [...], 'chain': [...], ...}
//   players: {p1: {name, points, pool: {e, p: {Fury: 1, ...}}, ...}}

export const VICTORY = 8;
export const PLAYER_ZONES = ['hand', 'deck', 'runeDeck', 'runes', 'base', 'trash', 'banish', 'legend', 'champ', 'bfpool', 'side'];
// Zones whose cards everyone may see (unless face down).
const PUBLIC = /^(p\d\.(runes|base|trash|banish|legend|champ)|bf\d(\.p\d)?|chain)$/;
// Zones where a card is "on the board" and keeps exhaust/damage marks.
const BOARD = /^(p\d\.(runes|base|legend)|bf\d\.p\d|bf\d\.fd\.p\d)$/;

export const isPublic = zone => PUBLIC.test(zone);
export const isBoard = zone => BOARD.test(zone);
export const other = (state, pid) => state.order.find(p => p !== pid);
export const ownerOfZone = zone => (zone.match(/(?:^|\.)(p\d)$/) || zone.match(/^(p\d)\./) || [])[1] || null;

const clone = value => JSON.parse(JSON.stringify(value));
const shuffleArray = (list, rng) => {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
};

/* ---------- new game ---------- */

// decks: {p1: {legend, champion, battlefields: [codes], runes: [codes], main: [codes], side: [codes]}, p2: ...}
export function newGame({names, decks, mode = 'duel', first = 'random', wins}, rng = Math.random) {
  const state = {
    v: 1, seq: 0, nextId: 1, mode, phase: 'mulligan', order: ['p1', 'p2'],
    players: {}, objs: {}, zones: {chain: []}, bfs: [], turn: {player: null, n: 0, first: null},
    scored: {p1: {}, p2: {}}, showdown: null, focus: null, passes: 0, log: [], winner: null,
  };
  for (const pid of state.order) {
    state.players[pid] = {name: names[pid] || pid, points: 0, pool: {e: 0, p: {}}, turns: 0,
      mulligan: false, bfPicked: false, wins: wins?.[pid] || 0};
    for (const z of PLAYER_ZONES) state.zones[`${pid}.${z}`] = [];
    const deck = decks[pid];
    const make = (code, zone) => {
      const id = 'c' + state.nextId++;
      state.objs[id] = {id, code, owner: pid, ex: false, dmg: 0, buff: 0, stun: false, mod: 0, fd: false, rev: false};
      state.zones[`${pid}.${zone}`].push(id);
      return id;
    };
    if (deck.legend) make(deck.legend, 'legend');
    if (deck.champion) make(deck.champion, 'champ');
    for (const code of deck.battlefields || []) make(code, 'bfpool');
    for (const code of deck.runes || []) make(code, 'runeDeck');
    for (const code of deck.main || []) make(code, 'deck');
    for (const code of deck.side || []) make(code, 'side');
    shuffleArray(state.zones[`${pid}.deck`], rng);
    shuffleArray(state.zones[`${pid}.runeDeck`], rng);
  }
  state.order.forEach((pid, i) => {
    state.bfs.push({zone: 'bf' + i, from: pid, controller: null});
    state.zones['bf' + i] = [];
    for (const p of state.order) { state.zones[`bf${i}.${p}`] = []; state.zones[`bf${i}.fd.${p}`] = []; }
  });
  const firstPid = first === 'random' ? (rng() < .5 ? 'p1' : 'p2') : first;
  state.turn = {player: firstPid, n: 0, first: firstPid, started: false};
  log(state, null, 'system', `Új játék (${mode === 'match' ? 'Match, választott battlefield' : 'Duel, véletlen battlefield'}). ${state.players[firstPid].name} kezd.`);
  if (mode === 'match') {
    state.phase = 'battlefields';
  } else {
    for (const pid of state.order) {
      const pool = state.zones[`${pid}.bfpool`];
      if (pool.length) pickBattlefield(state, pid, pool[Math.floor(rng() * pool.length)]);
      state.players[pid].bfPicked = true;
    }
  }
  for (const pid of state.order) draw(state, pid, 4, {quiet: true});
  log(state, null, 'system', 'Mindkét játékos húzott 4 lapot. Mulligan: legfeljebb 2 lap cserélhető.');
  return state;
}

function pickBattlefield(state, pid, id) {
  const i = state.order.indexOf(pid);
  const slot = 'bf' + i;
  for (const old of state.zones[slot]) state.zones[`${pid}.bfpool`].push(old);
  state.zones[slot] = [id];
  removeFrom(state, id, `${pid}.bfpool`);
}

/* ---------- helpers ---------- */

export function zoneOf(state, id) {
  for (const [zone, ids] of Object.entries(state.zones)) if (ids.includes(id)) return zone;
  return null;
}
function removeFrom(state, id, zone = zoneOf(state, id)) {
  if (!zone) return null;
  const list = state.zones[zone];
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  return zone;
}
function log(state, by, kind, text) {
  state.log.push({n: ++state.seq, by, kind, text, t: Date.now()});
  if (state.log.length > 250) state.log.splice(0, state.log.length - 250);
}
const nameOf = (state, pid) => state.players[pid]?.name || pid;

const ZONE_LABEL = {hand: 'kézbe', deck: 'a pakliba', runeDeck: 'a rúnapakliba', runes: 'a rúnák közé', base: 'a Base-re',
  trash: 'a Trash-be', banish: 'Banishmentbe', legend: 'a Legend helyére', champ: 'a Champion Zone-ba', bfpool: 'a battlefieldek közé', side: 'a sideboardba'};
export function zoneLabel(state, zone) {
  if (zone === 'chain') return 'a Chainre';
  let m = zone.match(/^bf(\d)\.fd\.(p\d)$/);
  if (m) return `lefordítva a(z) ${Number(m[1]) + 1}. battlefieldre`;
  m = zone.match(/^bf(\d)\.(p\d)$/);
  if (m) return `a(z) ${Number(m[1]) + 1}. battlefieldre`;
  m = zone.match(/^p\d\.(\w+)$/);
  return m ? ZONE_LABEL[m[1]] || zone : zone;
}

function draw(state, pid, n, {quiet = false} = {}) {
  let drawn = 0;
  for (let i = 0; i < n; i++) {
    if (!state.zones[`${pid}.deck`].length && !burnOut(state, pid)) break;
    const id = state.zones[`${pid}.deck`].shift();
    if (!id) break;
    state.zones[`${pid}.hand`].push(id);
    drawn++;
  }
  if (!quiet && drawn) log(state, pid, 'draw', `${nameOf(state, pid)} húzott ${drawn} lapot.`);
  return drawn;
}

// Burn Out: trash goes back into the deck shuffled, the opponent gains 1 point.
function burnOut(state, pid, rng = Math.random) {
  const trash = state.zones[`${pid}.trash`];
  state.zones[`${pid}.deck`].push(...shuffleArray(trash.splice(0), rng));
  for (const id of state.zones[`${pid}.deck`]) resetMarks(state.objs[id]);
  const opp = other(state, pid);
  state.players[opp].points++;
  log(state, pid, 'burnout', `BURN OUT: ${nameOf(state, pid)} paklija elfogyott. A Trash visszakerült a pakliba, ${nameOf(state, opp)} +1 pontot kapott.`);
  return state.zones[`${pid}.deck`].length > 0;
}

function resetMarks(obj) {
  Object.assign(obj, {ex: false, dmg: 0, buff: 0, stun: false, mod: 0, fd: false, rev: false});
}

function controlledBattlefields(state, pid) {
  return state.bfs.filter(bf => bf.controller === pid).map(bf => bf.zone);
}

/* ---------- actions ---------- */
// apply(state, action, {name: code => card name, rng}) → new state. `action.by` is the acting player.

export function apply(prev, action, {name = code => code, rng = Math.random} = {}) {
  const state = clone(prev);
  const by = action.by;
  const who = nameOf(state, by);
  const cardName = id => {
    const obj = state.objs[id];
    return obj ? name(obj.code) : '?';
  };
  const visible = (id, zones) => zones.some(z => z && isPublic(z)) && !state.objs[id]?.fd;
  const objsOf = ids => (ids || []).map(id => state.objs[id]).filter(Boolean);

  switch (action.type) {
    case 'move': {
      const {ids, to, position = 'top', faceDown = false, enterExhausted = false} = action;
      if (!state.zones[to]) break;
      const moved = [];
      for (const id of ids) {
        const from = removeFrom(state, id);
        if (!from) continue;
        const obj = state.objs[id];
        // Moving on the board (move, recall) keeps exhaust and damage; any other move clears them.
        if (!(isBoard(from) && isBoard(to))) resetMarks(obj);
        obj.fd = /\.fd\./.test(to) || faceDown;
        if (to.endsWith('.hand') || to.endsWith('.deck') || to.endsWith('.runeDeck')) obj.rev = false;
        if (enterExhausted && isBoard(to) && !isBoard(from)) obj.ex = true;
        if (action.exhaust && isBoard(from) && isBoard(to)) obj.ex = true; // standard move
        const list = state.zones[to];
        if (position === 'bottom') list.push(id);
        else if (position === 'top' && (to.endsWith('.deck') || to.endsWith('.runeDeck'))) list.unshift(id);
        else if (typeof position === 'number') list.splice(position, 0, id);
        else list.push(id);
        moved.push({id, from});
      }
      if (!moved.length) break;
      const where = zoneLabel(state, to) + (to.endsWith('deck') || to.endsWith('Deck') ? (position === 'bottom' ? ' (aljára)' : ' (tetejére)') : '');
      const names = moved.map(m => visible(m.id, [m.from, to]) ? cardName(m.id) : null);
      const shown = names.filter(Boolean);
      const text = shown.length === moved.length ? shown.join(', ') : `${moved.length} lap${shown.length ? ' (' + shown.join(', ') + ')' : ''}`;
      log(state, by, 'move', `${who}: ${text} → ${where}`);
      break;
    }
    case 'play': {
      // Play from hand (or elsewhere) with an optional payment plan built by the payment helper.
      const {id, to, pay, enterExhausted} = action;
      if (pay) payPlan(state, by, pay);
      const from = removeFrom(state, id);
      if (!from || !state.zones[to]) break;
      const obj = state.objs[id];
      resetMarks(obj);
      if (/\.fd\./.test(to)) obj.fd = true;
      if (enterExhausted && isBoard(to)) obj.ex = true;
      state.zones[to].push(id);
      const paid = pay ? ` (fizetve: ${describePay(pay)})` : '';
      log(state, by, 'play', `${who} kijátszotta: ${obj.fd ? 'egy lefordított lapot' : cardName(id)} → ${zoneLabel(state, to)}${paid}`);
      break;
    }
    case 'pay': {
      payPlan(state, by, action.pay);
      log(state, by, 'pay', `${who} fizetett: ${describePay(action.pay)}`);
      break;
    }
    case 'exhaust': {
      for (const obj of objsOf(action.ids)) obj.ex = action.value ?? !obj.ex;
      const list = objsOf(action.ids);
      if (list.length) log(state, by, 'exhaust', `${who}: ${list.map(o => isPublic(zoneOf(state, o.id) || '') && !o.fd ? name(o.code) : 'lap').join(', ')} ${list[0].ex ? 'exhausted' : 'ready'}`);
      break;
    }
    case 'runeEnergy': {
      // Exhaust a ready rune → +1 Energy.
      const obj = state.objs[action.id];
      if (!obj || obj.ex) break;
      obj.ex = true;
      state.players[by].pool.e++;
      log(state, by, 'rune', `${who} exhaustolt egy rúnát: +1 Energy`);
      break;
    }
    case 'runePower': {
      // Recycle a rune → +1 Power of its domain, rune goes to the bottom of the rune deck.
      const obj = state.objs[action.id];
      if (!obj) break;
      removeFrom(state, action.id);
      resetMarks(obj);
      state.zones[`${obj.owner}.runeDeck`].push(action.id);
      const domain = action.domain || 'Any';
      state.players[by].pool.p[domain] = (state.players[by].pool.p[domain] || 0) + 1;
      log(state, by, 'rune', `${who} recycle-ölt egy rúnát: +1 ${domain} Power`);
      break;
    }
    case 'pool': {
      const pool = state.players[action.pid || by].pool;
      if (action.e) pool.e = Math.max(0, pool.e + action.e);
      for (const [dom, d] of Object.entries(action.p || {})) {
        pool.p[dom] = Math.max(0, (pool.p[dom] || 0) + d);
        if (!pool.p[dom]) delete pool.p[dom];
      }
      if (action.clear) { pool.e = 0; pool.p = {}; }
      break;
    }
    case 'counter': {
      // {id, field: 'dmg'|'buff'|'mod', delta} or {id, field: 'stun'}
      const obj = state.objs[action.id];
      if (!obj) break;
      if (action.field === 'stun') obj.stun = !obj.stun;
      else obj[action.field] = Math.max(action.field === 'mod' ? -99 : 0, (obj[action.field] || 0) + action.delta);
      const label = {dmg: 'sebzés', buff: 'buff', mod: 'Might módosító', stun: 'stun'}[action.field];
      const value = action.field === 'stun' ? (obj.stun ? 'be' : 'ki') : (action.delta > 0 ? '+' : '') + action.delta;
      log(state, by, action.field, `${who}: ${name(obj.code)} ${label} ${value}`);
      break;
    }
    case 'reveal': {
      const obj = state.objs[action.id];
      if (!obj) break;
      obj.rev = action.value ?? !obj.rev;
      if (obj.fd && obj.rev) obj.fd = false;
      log(state, by, 'reveal', obj.rev ? `${who} felfedte: ${name(obj.code)}` : `${who} elrejtette a lapot`);
      break;
    }
    case 'flip': {
      const obj = state.objs[action.id];
      if (!obj) break;
      obj.fd = !obj.fd;
      log(state, by, 'flip', obj.fd ? `${who} lefordított egy lapot` : `${who} felfordította: ${name(obj.code)}`);
      break;
    }
    case 'draw': {
      const pid = action.pid || by;
      if (!draw(state, pid, action.n || 1)) log(state, pid, 'draw', `${nameOf(state, pid)} nem tudott húzni.`);
      break;
    }
    case 'burn': {
      // Top card(s) of the main deck → trash (Burn), with Burn Out if empty.
      const pid = action.pid || by;
      const burned = [];
      for (let i = 0; i < (action.n || 1); i++) {
        if (!state.zones[`${pid}.deck`].length && !burnOut(state, pid, rng)) break;
        const id = state.zones[`${pid}.deck`].shift();
        state.zones[`${pid}.trash`].push(id);
        burned.push(name(state.objs[id].code));
      }
      log(state, by, 'burn', `${nameOf(state, pid)} Burn: ${burned.join(', ')}`);
      break;
    }
    case 'shuffle': {
      shuffleArray(state.zones[action.zone], rng);
      log(state, by, 'shuffle', `${who} megkeverte: ${action.zone.endsWith('runeDeck') ? 'rúnapakli' : 'pakli'}`);
      break;
    }
    case 'channel': {
      const pid = action.pid || by;
      const n = channel(state, pid, action.n || 1);
      log(state, by, 'channel', `${nameOf(state, pid)} channel: ${n} rúna`);
      break;
    }
    case 'points': {
      const pid = action.pid || by;
      state.players[pid].points = Math.max(0, state.players[pid].points + action.delta);
      log(state, by, 'points', `${nameOf(state, pid)} pont: ${action.delta > 0 ? '+' : ''}${action.delta} → ${state.players[pid].points}`);
      break;
    }
    case 'score': {
      // {bf, kind: 'conquer'|'hold', instead: 'draw'?}
      const pid = action.pid || by;
      state.scored[pid] ||= {};
      state.scored[pid][action.bf] = true;
      const bf = state.bfs.find(b => b.zone === action.bf);
      if (bf && action.kind === 'conquer') bf.controller = pid;
      const label = action.kind === 'hold' ? 'Hold' : 'Conquer';
      const n = Number(action.bf.slice(2)) + 1;
      if (action.instead === 'draw') {
        draw(state, pid, 1, {quiet: true});
        log(state, by, 'score', `${nameOf(state, pid)} ${label} a(z) ${n}. battlefielden. Final point szabály: pont helyett lapot húzott.`);
      } else {
        state.players[pid].points++;
        log(state, by, 'score', `${nameOf(state, pid)} ${label} a(z) ${n}. battlefielden: +1 pont → ${state.players[pid].points}`);
      }
      break;
    }
    case 'control': {
      const bf = state.bfs.find(b => b.zone === action.bf);
      if (!bf) break;
      bf.controller = action.pid || null;
      log(state, by, 'control', `A(z) ${Number(action.bf.slice(2)) + 1}. battlefield irányítója: ${action.pid ? nameOf(state, action.pid) : 'senki'}`);
      break;
    }
    case 'showdown': {
      state.showdown = action.bf || null;
      state.focus = action.bf ? (action.focus || by) : null;
      state.passes = 0;
      log(state, by, 'showdown', action.bf ? `Showdown a(z) ${Number(action.bf.slice(2)) + 1}. battlefielden. Focus: ${nameOf(state, state.focus)}` : 'Showdown vége');
      break;
    }
    case 'pass': {
      state.passes++;
      if (state.focus) state.focus = other(state, state.focus);
      log(state, by, 'pass', `${who} passzolt${state.passes >= 2 ? '. Mindketten passzoltatok: a Showdown véget érhet.' : ''}`);
      break;
    }
    case 'act': {
      // A play during a showdown resets the pass streak; focus moves after the chain closes.
      state.passes = 0;
      if (state.focus) state.focus = other(state, state.focus);
      log(state, by, 'act', `${who} lépett, a Focus átkerült: ${nameOf(state, state.focus)}`);
      break;
    }
    case 'chainResolve': {
      const id = state.zones.chain[state.zones.chain.length - 1];
      if (!id) break;
      const obj = state.objs[id];
      state.zones.chain.pop();
      state.zones[`${obj.owner}.trash`].push(id);
      resetMarks(obj);
      log(state, by, 'resolve', `Végrehajtva: ${name(obj.code)} → Trash`);
      break;
    }
    case 'startTurn': {
      const pid = action.pid || by;
      const p = state.players[pid];
      state.turn.player = pid;
      state.turn.started = true;
      state.turn.n++;
      p.turns++;
      state.scored[pid] = {};
      state.showdown = null; state.focus = null; state.passes = 0;
      // Awaken
      for (const zone of Object.keys(state.zones)) {
        if (!isBoard(zone) || ownerOfZone(zone) !== pid) continue;
        for (const id of state.zones[zone]) state.objs[id].ex = false;
      }
      p.pool = {e: 0, p: {}};
      log(state, by, 'turn', `── ${p.name} ${p.turns}. köre ──`);
      const holds = controlledBattlefields(state, pid);
      if (holds.length) log(state, by, 'hint', `Hold: a(z) ${holds.map(z => Number(z.slice(2)) + 1).join(', ')}. battlefield a tiéd, pontozhatod.`);
      const extra = pid !== state.turn.first && p.turns === 1 ? 1 : 0;
      const n = channel(state, pid, 2 + extra);
      draw(state, pid, 1, {quiet: true});
      log(state, by, 'turn', `Awaken, Channel ${n} rúna${extra ? ' (második játékos: +1)' : ''}, Draw 1.`);
      state.phase = 'play';
      break;
    }
    case 'endTurn': {
      const pid = state.turn.player;
      for (const obj of Object.values(state.objs)) { obj.dmg = 0; obj.stun = false; obj.mod = 0; }
      for (const p of Object.values(state.players)) p.pool = {e: 0, p: {}};
      state.showdown = null; state.focus = null; state.passes = 0;
      log(state, by, 'turn', `${nameOf(state, pid)} befejezte a körét. Minden sebzés gyógyult, az Energy és a Power elveszett.`);
      state.turn.player = other(state, pid);
      state.turn.started = false;
      break;
    }
    case 'mulligan': {
      const pid = by;
      const p = state.players[pid];
      if (p.mulligan) break;
      const ids = (action.ids || []).slice(0, 2).filter(id => state.zones[`${pid}.hand`].includes(id));
      for (const id of ids) removeFrom(state, id);
      draw(state, pid, ids.length, {quiet: true});
      state.zones[`${pid}.deck`].push(...shuffleArray(ids, rng));
      p.mulligan = true;
      log(state, by, 'mulligan', `${who} mulligan: ${ids.length} lapot cserélt.`);
      if (state.order.every(q => state.players[q].mulligan)) {
        state.phase = 'ready';
        log(state, null, 'system', `Kezdődhet a játék. ${nameOf(state, state.turn.first)} kezd: „Kör kezdése”.`);
      }
      break;
    }
    case 'pickBattlefield': {
      const pid = by;
      if (!state.zones[`${pid}.bfpool`].includes(action.id)) break;
      pickBattlefield(state, pid, action.id);
      state.players[pid].bfPicked = true;
      log(state, by, 'setup', `${who} kiválasztotta a battlefieldjét.`);
      if (state.order.every(q => state.players[q].bfPicked)) {
        state.phase = 'mulligan';
        log(state, null, 'system', `Battlefieldek: ${state.bfs.map(b => name(state.objs[state.zones[b.zone][0]]?.code)).join(' és ')}.`);
      }
      break;
    }
    case 'win': {
      state.winner = action.pid;
      state.phase = 'over';
      state.players[action.pid].wins++;
      log(state, by, 'win', `🏆 ${nameOf(state, action.pid)} nyerte a játékot (${state.players.p1.wins}–${state.players.p2.wins}).`);
      break;
    }
    case 'chat': {
      log(state, by, 'chat', `${who}: ${String(action.text || '').slice(0, 200)}`);
      break;
    }
    case 'roll': {
      const value = 1 + Math.floor(rng() * (action.sides || 6));
      log(state, by, 'roll', action.sides === 2 ? `${who} pénzt dobott: ${value === 1 ? 'fej' : 'írás'}` : `${who} dobott (d${action.sides || 6}): ${value}`);
      break;
    }
    case 'firstPlayer': {
      state.turn.first = action.pid;
      state.turn.player = action.pid;
      log(state, by, 'setup', `${nameOf(state, action.pid)} kezd.`);
      break;
    }
    default:
      return prev;
  }
  return state;
}

function channel(state, pid, n) {
  let done = 0;
  for (let i = 0; i < n; i++) {
    const id = state.zones[`${pid}.runeDeck`].shift();
    if (!id) break;
    state.objs[id].ex = false;
    state.zones[`${pid}.runes`].push(id);
    done++;
  }
  return done;
}

function payPlan(state, pid, pay) {
  const pool = state.players[pid].pool;
  for (const id of pay.exhaust || []) {
    const obj = state.objs[id];
    if (obj && !obj.ex) { obj.ex = true; pool.e++; }
  }
  for (const {id, domain} of pay.recycle || []) {
    const obj = state.objs[id];
    if (!obj) continue;
    removeFrom(state, id);
    resetMarks(obj);
    state.zones[`${obj.owner}.runeDeck`].push(id);
    pool.p[domain] = (pool.p[domain] || 0) + 1;
  }
  pool.e = Math.max(0, pool.e - (pay.e || 0));
  for (const [dom, n] of Object.entries(pay.p || {})) {
    pool.p[dom] = Math.max(0, (pool.p[dom] || 0) - n);
    if (!pool.p[dom]) delete pool.p[dom];
  }
}

export function describePay(pay) {
  const parts = [];
  if (pay.e) parts.push(`${pay.e} Energy`);
  for (const [dom, n] of Object.entries(pay.p || {})) parts.push(`${n} ${dom} Power`);
  return parts.join(' + ') || '0';
}

/* ---------- payment helper ---------- */
// Suggests which runes to exhaust and recycle for a cost. runeDomain: id → domain.
// cost: {e, p, domains: [...]} — p Power that may come from any of `domains` (empty = any).
export function planPayment(state, pid, cost, runeDomain) {
  const pool = clone(state.players[pid].pool);
  const domains = cost.domains?.length ? cost.domains : null;
  const fits = dom => !domains || domains.includes(dom) || dom === 'Any';
  const runes = state.zones[`${pid}.runes`].map(id => ({id, dom: runeDomain(id), ex: state.objs[id].ex}));
  const plan = {exhaust: [], recycle: [], e: cost.e || 0, p: {}, short: {e: 0, p: 0}};

  // Power: first from the pool, then recycle matching runes (exhausted ones first).
  let needP = cost.p || 0;
  for (const [dom, n] of Object.entries(pool.p)) {
    if (!needP || !fits(dom)) continue;
    const take = Math.min(n, needP);
    plan.p[dom] = (plan.p[dom] || 0) + take;
    needP -= take;
  }
  const recyclable = runes.filter(r => fits(r.dom)).sort((a, b) => Number(b.ex) - Number(a.ex));
  const recycled = [];
  for (const rune of recyclable) {
    if (!needP) break;
    recycled.push(rune);
    needP--;
  }
  plan.short.p = needP;

  // Energy: pool first, then exhaust ready runes — the ones about to be recycled first (they give both).
  let needE = Math.max(0, (cost.e || 0) - pool.e);
  const ready = runes.filter(r => !r.ex);
  const order = [...ready.filter(r => recycled.includes(r)), ...ready.filter(r => !recycled.includes(r) && !fits(r.dom)), ...ready.filter(r => !recycled.includes(r) && fits(r.dom))];
  for (const rune of order) {
    if (!needE) break;
    plan.exhaust.push(rune.id);
    needE--;
  }
  plan.short.e = needE;
  for (const rune of recycled) {
    plan.recycle.push({id: rune.id, domain: rune.dom});
    plan.p[rune.dom] = (plan.p[rune.dom] || 0) + 1;
  }
  plan.ok = !plan.short.e && !plan.short.p;
  return plan;
}

/* ---------- hints (never enforced) ---------- */

// Final point: a conquer at VICTORY-1 only gives the point if every other battlefield was scored this turn.
export function finalPointCheck(state, pid, bfZone) {
  const p = state.players[pid];
  if (p.points !== VICTORY - 1) return null;
  const others = state.bfs.map(b => b.zone).filter(z => z !== bfZone);
  const missing = others.filter(z => !state.scored[pid]?.[z]);
  return missing.length ? {missing} : null;
}

export function deckWarnings(deck, info) {
  const out = [];
  if (!deck.legend) out.push('Nincs Legend.');
  if (!deck.champion) out.push('Nincs Chosen Champion.');
  const mainCount = deck.main.length + (deck.champion ? 1 : 0);
  if (mainCount !== 40) out.push(`A Main Deck ${mainCount} lap (versenyen pontosan 40).`);
  if (deck.runes.length !== 12) out.push(`${deck.runes.length} rúna (12 kell).`);
  if (deck.battlefields.length !== 3) out.push(`${deck.battlefields.length} battlefield (3 kell).`);
  const banned = [...new Set([deck.legend, deck.champion, ...deck.main, ...deck.battlefields].filter(code => code && info(code)?.banned))];
  if (banned.length) out.push(`Tiltott lap: ${banned.map(c => info(c)?.name || c).join(', ')}.`);
  return out;
}

// Sorts a flat [code, count] list into the deck parts using card types.
export function buildDeck(cards, info, champion = null) {
  const deck = {legend: null, champion: null, battlefields: [], runes: [], main: [], side: []};
  const flat = [];
  for (const [code, count] of cards) for (let i = 0; i < count; i++) flat.push(code);
  for (const code of flat) {
    const card = info(code);
    const type = card?.type || '';
    if (type === 'Legend' && !deck.legend) deck.legend = code;
    else if (type === 'Battlefield') deck.battlefields.push(code);
    else if (type === 'Rune') deck.runes.push(code);
    else deck.main.push(code);
  }
  let champ = champion && deck.main.includes(champion) ? champion : null;
  if (!champ && deck.legend) {
    const tag = info(deck.legend)?.tags?.[0];
    champ = deck.main.find(code => info(code)?.supertype === 'Champion' && info(code)?.tags?.includes(tag)) || null;
  }
  if (champ) {
    deck.champion = champ;
    deck.main.splice(deck.main.indexOf(champ), 1);
  }
  return deck;
}
