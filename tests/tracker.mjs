// ScanTracker: a lap beolvasása után csak akkor olvas újra, ha a keretben lévő kép megváltozott
// (kivették a lapot, kéz/asztal látszik, vagy másik lapot tartanak be). Futtatás: node tests/tracker.mjs
import assert from 'node:assert/strict';
import {ScanTracker, similarity} from '../public/scan/core.js';

// A kamera képe egy lapról: minden "látvány" (lap, kéz, asztal) más irányú vektor.
const SCENES = ['A', 'A2', 'B', 'C', 'hand', 'mat'];
const view = (scene, noise = 0) => {
  const v = SCENES.map(s => (s === scene ? 1 : 0));
  return v.map((x, i) => x + noise * Math.sin(i * 7.3 + scene.length)); // elmosódás ~ zaj
};
const card = (code, score = 0.8, margin = 0.2, variants = [], query = view(code)) => ({code, score, margin, variants, query});
const blurred = code => card(code, 0.4, 0.01, [], view(code, 0.35)); // ugyanaz a lap, homályosan
// Kéz vagy minta a keretben: van "valami", de egyik lapra sem hasonlít.
const scene = name => card('X', 0.3, 0.01, [], view(name));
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

test('a homályos képkocka hasonlít a laphoz, a kéz nem', () => {
  assert.ok(similarity(view('A'), view('A', 0.35)) > 0.5);
  assert.ok(similarity(view('A'), view('hand')) < 0.3);
});

test('egy lap egyszer', () => {
  assert.deepEqual(run(new ScanTracker(), repeat(30, card('A'))), ['A']);
});

test('elmosódott képkockák közben nem olvassa újra (Tovább után)', () => {
  const frames = [...repeat(3, card('A')), ...repeat(5, blurred('A')), null, null, null, null, ...repeat(10, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A']);
});

test('a megerősítés alatt sem oldódik fel bizonytalan képtől', () => {
  const frames = [...repeat(2, card('A')), ...repeat(8, blurred('A')), ...repeat(10, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames, i => i >= 2 && i < 12), ['A']);
});

test('kivétel után ugyanaz a lap újra számít', () => {
  const frames = [...repeat(5, card('A')), ...repeat(2, EMPTY), ...repeat(5, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A', 'A']);
});

test('nem kell teljesen kivenni: ha kéz vagy playmat látszik, ugyanaz a lap újra számít', () => {
  const frames = [...repeat(5, card('A')), ...repeat(3, scene('hand')), ...repeat(5, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A', 'A']);
  const mat = [...repeat(5, card('A')), ...repeat(3, scene('mat')), ...repeat(5, card('B'))];
  assert.deepEqual(run(new ScanTracker(), mat), ['A', 'B']);
});

test('egy-két rossz képkocka másik lapra nem old fel', () => {
  const frames = [...repeat(5, card('A')), card('B'), card('B'), ...repeat(5, card('A')), card('B'), ...repeat(5, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A']);
});

test('másik lap kivétel nélkül, gyors cserével is', () => {
  const frames = [...repeat(5, card('A')), ...repeat(5, card('B'))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A', 'B']);
  // csere közben homályos, bizonytalan képkockák: nem nullázzák a váltást
  const swap = [...repeat(5, card('A')), card('B', 0.5, 0.02, [], view('B')), card('B'), blurred('B'), card('B'), ...repeat(3, card('B'))];
  assert.deepEqual(run(new ScanTracker(), swap), ['A', 'B']);
});

test('"Nem ez" után: amíg ugyanaz a lap van bent, semmi; másik lapra igen', () => {
  const tracker = new ScanTracker();
  assert.deepEqual(run(tracker, repeat(3, card('A'))), ['A']);
  tracker.hold(); // "✕ Nem ez"
  // ugyanaz a fizikai lap, de most más kódnak tűnik: nem olvassa
  assert.deepEqual(run(tracker, repeat(10, card('C', 0.8, 0.2, [], view('A', 0.2)))), [], 'amíg bent van a lap, semmi');
  assert.deepEqual(run(tracker, repeat(6, card('B'))), ['B'], 'másik lapot betartva olvas');
});

test('szöveg alapján olvasott lap után a következő lap kivétel nélkül számít', () => {
  const tracker = new ScanTracker();
  run(tracker, repeat(3, blurred('A')));
  tracker.hold('A', view('A')); // a kód a lap szövegéből jött
  assert.deepEqual(run(tracker, [...repeat(5, blurred('A')), ...repeat(6, card('B'))]), ['B']);
});

test('a megerősítés alatt kivett és újra betett lap számít', () => {
  const frames = [...repeat(2, card('A')), ...repeat(4, EMPTY), ...repeat(6, card('A')), ...repeat(4, card('A'))];
  assert.deepEqual(run(new ScanTracker(), frames, i => i >= 2 && i < 12), ['A', 'A']);
});

test('megerősítés alatt nem olvas; utána ugyanaz a lap nem, a közben áthúzott másik igen', () => {
  const confirm = i => i >= 2 && i < 30; // ~3 mp megerősítés a 2. képkockától
  // ugyanaz a lap végig bent: a megerősítés után sem olvassa újra
  assert.deepEqual(run(new ScanTracker(), repeat(40, card('A')), confirm), ['A']);
  // a megerősítés alatt áthúzza a szomszéd lapra (közben félig-félig kép), az a végén számít, de csak egyszer
  const slide = [...repeat(10, card('A')), ...repeat(3, scene('mat')), ...repeat(27, card('B'))];
  const tracker = new ScanTracker();
  const accepted = [];
  slide.forEach((frame, i) => {
    if (confirm(i)) { tracker.observe(frame, true); return; }
    const result = tracker.push(frame, true);
    if (result.state === 'accepted') accepted.push([result.decision.code, i]);
  });
  assert.deepEqual(accepted, [['A', 1], ['B', 31]]);
});

test('változat (variants) nem számít másik lapnak', () => {
  const frames = [...repeat(4, card('A')), ...repeat(10, card('A2', 0.8, 0.2, ['A']))];
  assert.deepEqual(run(new ScanTracker(), frames), ['A']);
});

test('gombos mód: csak a Következő lap gomb után olvas, akár ugyanazt a lapot is', () => {
  const tracker = new ScanTracker({manual: true});
  assert.deepEqual(run(tracker, [...repeat(4, card('A')), ...repeat(3, EMPTY), ...repeat(5, card('B'))]), ['A']);
  tracker.advance();
  assert.deepEqual(run(tracker, repeat(5, card('B'))), ['B']);
  tracker.advance();
  assert.deepEqual(run(tracker, repeat(5, card('B'))), ['B'], 'második példány ugyanabból a lapból');
});

console.log(`\n${passed} teszt rendben`);
