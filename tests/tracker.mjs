// ScanTracker: a lap beolvasása után csak akkor olvas újra, ha a lapot kivették a keretből
// (vagy egy másik lapot tartanak be elég sokáig). Futtatás: node tests/tracker.mjs
import assert from 'node:assert/strict';
import {ScanTracker} from '../public/scan/core.js';

const card = (code, score = 0.8, margin = 0.2, variants = []) => ({code, score, margin, variants, query: [code]});
const EMPTY = Symbol('empty'); // nothing in the guide (presence check failed)
// Feeds frames: a decision, null (card there but no match), or EMPTY. Returns the accepted codes.
function run(tracker, frames, during = null) {
  const accepted = [];
  frames.forEach((frame, i) => {
    const present = frame !== EMPTY;
    const decision = present ? frame : null;
    if (during?.(i)) { tracker.observe(decision, present); return; }
    const result = tracker.push(decision, present);
    if (result.state === 'accepted') accepted.push(result.decision.code);
  });
  return accepted;
}
const repeat = (n, frame) => Array.from({length: n}, () => frame);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok -', name); };

test('egy lap egyszer', () => {
  assert.deepEqual(run(new ScanTracker(), repeat(30, card('A'))), ['A']);
});

test('elmosódott képkockák közben nem olvassa újra (Tovább után)', () => {
  const frames = [...repeat(3, card('A')), ...repeat(5, card('A', 0.4, 0.01)), null, null, null, null, ...repeat(10, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A']);
});

test('a megerősítés alatt sem oldódik fel bizonytalan képtől', () => {
  const frames = [...repeat(2, card('A')), ...repeat(8, card('A', 0.3, 0.01)), ...repeat(10, card('A'))];
  // a 2. képkocka után 20 képkockán át látszik a megerősítő kártya
  assert.deepEqual(run(new ScanTracker(), frames, i => i >= 2 && i < 12), ['A']);
});

test('kivétel után ugyanaz a lap újra számít', () => {
  const frames = [...repeat(5, card('A')), ...repeat(3, EMPTY), ...repeat(5, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A', 'A']);
});

test('egy-két rossz képkocka másik lapra nem old fel', () => {
  const frames = [...repeat(5, card('A')), card('B'), card('B'), ...repeat(5, card('A')), card('B'), ...repeat(5, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A']);
});

test('másik lap kivétel nélkül, ha elég sokáig látszik', () => {
  const frames = [...repeat(5, card('A')), ...repeat(8, card('B'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A', 'B']);
});

test('elutasítás után (hold) nem olvas azonnal, a következő betartásra igen', () => {
  const tracker = new ScanTracker();
  assert.deepEqual(run(tracker, repeat(3, card('A'))), ['A']);
  tracker.hold(); // "✕ Nem ez"
  assert.deepEqual(run(tracker, [...repeat(10, card('B')), ...repeat(10, card('A'))]), [], 'amíg bent van a lap, semmi');
  assert.deepEqual(run(tracker, [...repeat(3, EMPTY), ...repeat(5, card('B'))]), ['B'], 'kivétel és újra betartás után olvas');
});

test('a megerősítés alatt kivett és újra betett lap számít', () => {
  const frames = [...repeat(2, card('A')), ...repeat(4, EMPTY), ...repeat(6, card('A')), ...repeat(4, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames, i => i >= 2 && i < 12), ['A', 'A']);
});

test('változat (variants) nem számít másik lapnak', () => {
  const frames = [...repeat(4, card('A')), ...repeat(10, card('A2', 0.8, 0.2, ['A']))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A']);
});

console.log(`\n${passed} teszt rendben`);
