// node tests/play-engine.mjs — checks the manual play table's state actions.
import assert from 'node:assert/strict';
import * as E from '../public/play-engine.js';

let seed = 7;
const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const info = code => ({
  L1: {type: 'Legend', tags: ['Ahri'], domain: ['Calm', 'Mind']},
  CH: {type: 'Unit', supertype: 'Champion', tags: ['Ahri'], cost: 5, power: 1, domain: ['Calm']},
  BF1: {type: 'Battlefield'}, BF2: {type: 'Battlefield'}, BF3: {type: 'Battlefield'},
  RC: {type: 'Rune', domain: ['Calm']}, RM: {type: 'Rune', domain: ['Mind']},
  U2: {type: 'Unit', cost: 2, power: 1, domain: ['Calm']},
}[code] || {type: 'Spell', cost: 1});

const list = [['L1', 1], ['CH', 3], ['BF1', 1], ['BF2', 1], ['BF3', 1], ['RC', 6], ['RM', 6], ['U2', 37]];
const deck = E.buildDeck(list, info);
assert.equal(deck.legend, 'L1');
assert.equal(deck.champion, 'CH');
assert.equal(deck.main.length, 39);
assert.equal(deck.runes.length, 12);
assert.deepEqual(E.deckWarnings(deck, info), []);

let s = E.newGame({names: {p1: 'A', p2: 'B'}, decks: {p1: deck, p2: deck}, first: 'p1'}, rng);
const name = c => c;
const act = (a, by = 'p1') => (s = E.apply(s, {...a, by}, {name, rng}));
assert.equal(s.zones['p1.hand'].length, 4);
assert.equal(s.zones['bf0'].length, 1);
assert.equal(s.zones['p1.bfpool'].length, 2);
assert.equal(s.phase, 'mulligan');

const total = pid => Object.entries(s.zones).filter(([z]) => z.startsWith(pid + '.') || z.endsWith('.' + pid)).reduce((n, [, ids]) => n + ids.length, 0) + (s.zones['bf' + (pid === 'p1' ? 0 : 1)].length);
const before = total('p1');

act({type: 'mulligan', ids: s.zones['p1.hand'].slice(0, 2)});
act({type: 'mulligan', ids: []}, 'p2');
assert.equal(s.phase, 'ready');
assert.equal(s.zones['p1.hand'].length, 4);
assert.equal(total('p1'), before);

act({type: 'startTurn'});
assert.equal(s.zones['p1.runes'].length, 2);
assert.equal(s.zones['p1.hand'].length, 5);
act({type: 'endTurn'});
assert.equal(s.turn.player, 'p2');
act({type: 'startTurn'}, 'p2');
assert.equal(s.zones['p2.runes'].length, 3, 'second player channels 3 on their first turn');

// Payment helper: 2 Energy + 1 Calm Power with 3 ready runes.
const runeDomain = id => info(s.objs[id].code).domain[0];
const plan = E.planPayment(s, 'p2', {e: 2, p: 1, domains: ['Calm']}, runeDomain);
const calm = s.zones['p2.runes'].filter(id => runeDomain(id) === 'Calm');
if (calm.length) {
  assert.ok(plan.ok);
  assert.equal(plan.exhaust.length, 2);
  assert.equal(plan.recycle.length, 1);
  assert.ok(plan.exhaust.includes(plan.recycle[0].id), 'the recycled rune is exhausted first');
  const unit = s.zones['p2.hand'].find(id => s.objs[id].code === 'U2') || s.zones['p2.hand'][0];
  act({type: 'play', id: unit, to: 'p2.base', pay: plan, enterExhausted: true}, 'p2');
  assert.equal(s.zones['p2.runes'].length, 2);
  assert.equal(s.players.p2.pool.e, 0);
  assert.deepEqual(s.players.p2.pool.p, {});
  assert.ok(s.objs[unit].ex);
  // Standard move exhausts; on-board moves keep damage.
  act({type: 'exhaust', ids: [unit], value: false}, 'p2');
  act({type: 'counter', id: unit, field: 'dmg', delta: 1}, 'p2');
  act({type: 'move', ids: [unit], to: 'bf0.p2', exhaust: true}, 'p2');
  assert.ok(s.objs[unit].ex);
  assert.equal(s.objs[unit].dmg, 1);
  act({type: 'move', ids: [unit], to: 'p2.trash'}, 'p2');
  assert.equal(s.objs[unit].dmg, 0);
}

// Final point hint
s.players.p2.points = 7;
assert.ok(E.finalPointCheck(s, 'p2', 'bf0'));
act({type: 'score', bf: 'bf1', kind: 'hold'}, 'p2');
assert.equal(s.players.p2.points, 8);
s.players.p2.points = 7;
assert.equal(E.finalPointCheck(s, 'p2', 'bf0'), null, 'bf1 already scored this turn');
const hand = s.zones['p2.hand'].length;
act({type: 'score', bf: 'bf0', kind: 'conquer', instead: 'draw'}, 'p2');
assert.equal(s.players.p2.points, 7);
assert.equal(s.zones['p2.hand'].length, hand + 1);
assert.equal(s.bfs[0].controller, 'p2');

// Burn out
s.zones['p1.trash'].push(...s.zones['p1.deck'].splice(0));
const p2points = s.players.p2.points;
act({type: 'draw', n: 1});
assert.equal(s.players.p2.points, p2points + 1);
assert.ok(s.zones['p1.deck'].length > 0);

// Chain
const spell = s.zones['p1.hand'][0];
act({type: 'move', ids: [spell], to: 'chain'});
act({type: 'chainResolve'});
assert.ok(s.zones['p1.trash'].includes(spell));

// Hidden information never appears in the log
const secret = s.zones['p1.hand'][0];
act({type: 'move', ids: [secret], to: 'p1.deck', position: 'bottom'});
assert.ok(!s.log.at(-1).text.includes(s.objs[secret].code + ' '), s.log.at(-1).text);

assert.ok(JSON.stringify(s).length < 120000, 'state stays small enough to broadcast');
console.log('play-engine: ok', JSON.stringify(s).length, 'bytes');
