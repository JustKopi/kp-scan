// Deck generator: legality and budget checks on synthetic data.  node tests/builder-engine.mjs
import {prepare, buildDeck, suggestLegends, nameKey, groupOf, LIMITS} from '../public/builder-engine.js';
import {makeFixture} from './builder-fixture.mjs';

const fx = makeFixture();
const ctx = prepare(fx);
let failures = 0;
const check = (ok, msg) => { if (!ok) { failures++; console.log('  FAIL', msg); } };

function verify(result, label, {legend, mode, budget}) {
  const main = result.lines.reduce((s, l) => s + l.count, 0);
  const runes = result.runes.lines.reduce((s, l) => s + l.count, 0);
  const all = [...result.lines, ...result.runes.lines, ...result.battlefields.map(b => b.line), ...result.sideboard];
  check(main === LIMITS.main, `${label}: main ${main}`);
  check(runes === LIMITS.runes, `${label}: runes ${runes}`);
  check(result.battlefields.length === 3 && new Set(result.battlefields.map(b => b.key)).size === 3, `${label}: battlefields`);
  check(all.every(l => !l.card.banned), `${label}: banned card in deck`);
  const copies = new Map();
  for (const l of [...result.lines, ...result.sideboard]) copies.set(l.key, (copies.get(l.key) || 0) + l.count);
  check([...copies.values()].every(n => n <= 3), `${label}: more than 3 copies`);
  check(result.lines.every(l => l.card.domain.every(d => legend.domain.includes(d))), `${label}: off-domain card`);
  check(result.lines.every(l => !/token/i.test(l.card.type)), `${label}: token in deck`);
  const sig = result.lines.filter(l => /signature/i.test(l.card.supertype || '')).reduce((s, l) => s + l.count, 0);
  check(sig <= 3, `${label}: signatures ${sig}`);
  check(result.lines.some(l => /champion/i.test(l.card.supertype || '')), `${label}: no champion`);
  if (mode === 'budget') {
    const spentMain = result.lines.reduce((s, l) => s + (l.count - l.have) * (l.price || 0), 0);
    check(spentMain <= budget + 1e-6 || result.notes.some(n => n.code === 'forcedBuys'), `${label}: budget ${spentMain.toFixed(2)} > ${budget}`);
  }
  if (mode === 'own' && !result.notes.some(n => n.code === 'forcedBuys')) check(result.lines.every(l => l.have === l.count || l.reasons.some(r => r.code === 'champion')), `${label}: unowned card in own mode`);
  const units = result.lines.filter(l => l.group === 'unit').reduce((s, l) => s + l.count, 0);
  console.log(`${label}: ${result.percent}% owned, buy ${result.cost.toFixed(2)} EUR, units ${units}, runes ${result.runes.split.map(s => s.n + ' ' + s.d).join('/')}, upgrades ${result.upgrades.length}, banned notes ${result.banned.map(b => b.card.name).join(', ') || '-'}`);
}

for (const legend of [fx.ids.renekton, fx.ids.viktor]) {
  for (const mode of ['own', 'budget', 'best', 'pro']) for (const style of ['auto', 'aggro', 'control']) {
    const budget = 5;
    const result = buildDeck(ctx, {legendKey: nameKey(legend.name), mode, style, budget, sideboard: true, experimental: style === 'control' ? 0.7 : 0.2});
    verify(result, `${legend.name.split(' ')[0]} ${mode}/${style}`, {legend, mode, budget});
  }
}
// Forced and excluded cards.
const forcedName = 'Fury Unit 40';
const r = buildDeck(ctx, {legendKey: nameKey(fx.ids.renekton.name), mode: 'best', forced: new Map([[nameKey(forcedName), 2]]), exclude: new Set([nameKey('Fury Unit 0')])});
check(r.lines.find(l => l.key === nameKey(forcedName))?.count >= 2, 'forced card missing');
check(!r.lines.some(l => l.key === nameKey('Fury Unit 0')), 'excluded card present');
// The banned card must show up only as a note.
check(r.banned.some(b => b.card.name === 'Stellacorn Herder'), 'banned note missing');
// Budget grows -> owned share drops or stays, spend grows.
const cheap = buildDeck(ctx, {legendKey: nameKey(fx.ids.renekton.name), mode: 'budget', budget: 0});
const rich = buildDeck(ctx, {legendKey: nameKey(fx.ids.renekton.name), mode: 'budget', budget: 50});
const value = res => res.lines.reduce((s, l) => s + l.value * l.count, 0);
check(value(rich) >= value(cheap), 'more budget should not make a weaker deck');
console.log('value budget 0 vs 50:', value(cheap).toFixed(2), value(rich).toFixed(2));
// Pro list from before a ban: banned cards are replaced, deck stays legal and 40 cards.
const fx2 = makeFixture();
for (const d of fx2.decks.decks) d.cards.push([fx2.ids.bannedFury.code, 3]);
const ctx2 = prepare(fx2);
const pro = buildDeck(ctx2, {legendKey: nameKey(fx2.ids.renekton.name), mode: 'pro'});
verify(pro, 'pro list with banned cards', {legend: fx2.ids.renekton, mode: 'pro'});
check(pro.notes.some(n => n.code === 'proBase' && n.vars.banned === 3), 'proBase note should count banned copies');
check(pro.banned.some(b => b.card.name === 'Stellacorn Herder' && b.played > 0), 'pre-ban usage missing');
// Yardstick: a copied pro list scores like the pros, the own-only deck lower.
const cmpBest = buildDeck(ctx, {legendKey: nameKey(fx.ids.renekton.name), mode: 'best'}).compare;
const cmpOwn = buildDeck(ctx, {legendKey: nameKey(fx.ids.renekton.name), mode: 'own'}).compare;
console.log('compare best:', cmpBest.score, cmpBest.level, `pros ${cmpBest.min}-${cmpBest.median}-${cmpBest.max}`, 'closest', cmpBest.closest.overlap + '%',
  '| own:', cmpOwn.score, cmpOwn.level, 'closest', cmpOwn.closest.overlap + '%', '+' + cmpOwn.closest.onlyTheirs.length);
check(cmpBest.score >= cmpOwn.score, 'best deck should score at least the own deck');
check(cmpBest.score >= cmpBest.median - 5, 'best deck should be near pro level');
check(buildDeck(ctx, {legendKey: nameKey(fx.ids.viktor.name)}).compare === null, 'no compare without pro decks');
console.log('suggest:', suggestLegends(ctx).map(s => `${s.legend.card.name} ${s.result.percent}%`).join(' | '));
console.log('notes:', JSON.stringify(rich.notes.map(n => n.code + ':' + n.kind)));
console.log(failures ? `${failures} FAILURES` : 'all checks passed');
process.exit(failures ? 1 : 0);
