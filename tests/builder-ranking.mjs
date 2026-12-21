// Ranking tests for the deck generator on REAL data (the build's snapshot on the "data" branch):
//   git fetch --depth 1 origin data && git worktree add /tmp/kpdata FETCH_HEAD
//   SNAP=/tmp/kpdata/snapshot node tests/builder-ranking.mjs
// Every test states what "a good ranking" means and fails loudly when it does not hold.
import {readFileSync} from 'node:fs';
import {existsSync} from 'node:fs';
import {prepare, buildDeck, analyzeDeck, learnScheme, compareToPros, suggestLegends, nameKey, groupOf, championOf, LIMITS, MODES} from '../public/builder-engine.js';

const SNAP = process.env.SNAP || '/tmp/kpdata/snapshot';
const read = f => JSON.parse(readFileSync(`${SNAP}/${f}`, 'utf8'));
const catalog = read('catalog.json'), decks = read('decks.json'), prices = read('prices.json').prices;
const banlist = JSON.parse(readFileSync(new URL('../public/banlist.json', import.meta.url))).cards;
// The bundled collection (Minotauruszx profile) as "owned".
const owned = new Map();
for (const c of JSON.parse(readFileSync(new URL('../public/data.json', import.meta.url))).cards) owned.set(nameKey(c.name), (owned.get(nameKey(c.name)) || 0) + c.normal + c.foil);
const community = existsSync(SNAP + '/community.json') ? JSON.parse(readFileSync(SNAP + '/community.json', 'utf8')) : {decks: []};
console.log(`community decks: ${community.decks.length}`);
const ctx = prepare({catalog, prices, decks, community, owned, banlist});

let fails = 0;
const results = [];
const test = (name, fn) => {
  const t0 = Date.now();
  let detail = '', ok = false;
  try { [ok, detail] = fn(); } catch (e) { ok = false; detail = 'ERROR ' + e.stack.split('\n').slice(0, 3).join(' | '); }
  if (!ok) fails++;
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}  (${Date.now() - t0} ms)\n      ${detail}`);
};
const mainLines = deck => deck.lines.filter(l => ['unit', 'spell', 'gear', 'other'].includes(l.group));
const legalDeck = d => !d.lines.some(l => ctx.isBanned(l.key));
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const mulberry = seed => { let a = seed; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
const legends = ctx.legends.filter(l => !l.banned && l.decks >= 3);
const scoreLines = (scheme, lines) => compareToPros(ctx, scheme, lines).score;
// Legal main-deck cards of a Legend that tournament decks of that Legend never play.
const unplayed = (scheme) => {
  const out = [];
  for (const [key, list] of ctx.byName) {
    const card = ctx.printing(key);
    const g = groupOf(card);
    if (!['unit', 'spell', 'gear'].includes(g) || scheme.cards.has(key) || ctx.isBanned(key) || /token|champion|signature/i.test(`${card.type} ${card.supertype || ''}`)) continue;
    if (!(card.domain || []).filter(d => !/colorless/i.test(d)).every(d => scheme.legend.domain.includes(d))) continue;
    out.push({key, card, group: g});
  }
  return out;
};

console.log(`data: ${ctx.tournament.length} decks, ${ctx.events.size} events, ${ctx.byName.size} cards, ${legends.length} legends with 3+ decks\n`);

test('T1 the score does not depend on the chosen style (same deck, any style -> same score)', () => {
  const bad = [];
  for (const l of legends) {
    const deck = buildDeck(ctx, {legendKey: l.key, mode: 'best'});
    const scores = ['auto', 'aggro', 'midrange', 'control'].map(style => scoreLines(learnScheme(ctx, l.key, {style}), deck.lines));
    if (new Set(scores).size > 1) bad.push(`${l.card.name}: ${scores.join('/')}`);
  }
  return [!bad.length, bad.length ? bad.slice(0, 5).join('; ') : `${legends.length} legends identical across styles`];
});

test('T2 tournament decks form a clear band (legal pro median >= 70 for legends with 4+ legal decks)', () => {
  const rows = [];
  let bad = 0;
  for (const l of legends) {
    const c = compareToPros(ctx, learnScheme(ctx, l.key), mainLines(ctx.tournament.find(d => d.legendKey === l.key)));
    if (c.count < 4 || !c.legalOnly) continue;
    rows.push(`${l.card.name.split(' - ')[0]} ${c.min}-${c.median}-${c.max}`);
    if (c.median < 70) bad++;
  }
  return [bad === 0, rows.join(' | ')];
});

test('T3 the ranking generalises: a scheme learned on the OTHER events orders held-out decks like the full scheme (Spearman >= 0.8)', () => {
  // Placement inside one legend and event is decided by players and pairings, not the list: with this data a
  // permutation test puts list-vs-placement agreement inside the noise band, so we test stability instead.
  const rho = [];
  for (const ev of ctx.events) {
    const c2 = prepare({catalog, prices, decks: {...decks, decks: decks.decks.filter(d => d.event !== ev)}, community, owned, banlist});
    const held = ctx.tournament.filter(d => d.raw.event === ev && legalDeck(d));
    const by = new Map();
    for (const d of held) { if (!by.has(d.legendKey)) by.set(d.legendKey, []); by.get(d.legendKey).push(d); }
    for (const [key, list] of by) {
      if (list.length < 4) continue;
      const s2 = learnScheme(c2, key);
      if (s2.decks.length < 3) continue;
      const full = learnScheme(ctx, key);
      const a = list.map(d => compareToPros(c2, s2, mainLines(d)).score), b = list.map(d => compareToPros(ctx, full, mainLines(d)).score);
      rho.push(spearman(a, b));
    }
  }
  const avg = rho.reduce((x, y) => x + y, 0) / (rho.length || 1);
  return [rho.length >= 3 && avg >= 0.8, `${rho.length} event/legend groups, mean Spearman ${avg.toFixed(2)} (min ${Math.min(...rho).toFixed(2)})`];
});
function spearman(a, b) {
  const rank = v => { const idx = v.map((x, i) => [x, i]).sort((p, q) => p[0] - q[0]); const r = []; for (let i = 0; i < idx.length;) { let j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2; i = j + 1; } return r; };
  const ra = rank(a), rb = rank(b), n = a.length, ma = ra.reduce((x, y) => x + y) / n, mb = rb.reduce((x, y) => x + y) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (ra[i] - ma) * (rb[i] - mb); da += (ra[i] - ma) ** 2; db += (rb[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 1;
}

test('T4 a random legal deck scores far below tournament decks (< pro min - 15)', () => {
  const bad = [], rows = [];
  const rand = mulberry(42);
  for (const l of legends) {
    const scheme = learnScheme(ctx, l.key);
    const pool = unplayed(scheme);
    if (pool.length < 20) continue;
    const lines = [];
    let n = 0;
    while (n < LIMITS.main) { const p = pool[Math.floor(rand() * pool.length)]; const e = lines.find(x => x.key === p.key); if (e) { if (e.count < 3) { e.count++; n++; } } else { lines.push({...p, count: 1}); n++; } }
    const c = compareToPros(ctx, scheme, lines);
    rows.push(`${l.card.name.split(' - ')[0]} ${c.score} vs min ${c.min}`);
    if (c.score > c.min - 15) bad.push(rows.at(-1));
  }
  return [!bad.length, bad.length ? bad.join('; ') : rows.slice(0, 6).join(' | ')];
});

test('T5 monotonic: swapping more core copies of a typical pro deck for unplayed cards lowers the score every time', () => {
  const bad = [], rows = [];
  for (const l of legends) {
    const scheme = learnScheme(ctx, l.key);
    const legal = scheme.decks.map((d, i) => ({d, i})).filter(x => legalDeck(x.d));
    if (!legal.length) continue;
    const base = legal.map(x => ({x, s: scoreLines(scheme, mainLines(x.d))})).sort((a, b) => b.s - a.s)[Math.floor(legal.length / 2)].x.d;
    const pool = unplayed(scheme);
    if (pool.length < 8) continue;
    const scores = [0, 2, 4, 8, 16].map(k => {
      const lines = mainLines(base).map(l => ({...l}));
      // remove k copies from the most played cards first
      const order = [...lines].sort((a, b) => (scheme.cards.get(b.key)?.inc || 0) - (scheme.cards.get(a.key)?.inc || 0));
      let removed = 0;
      for (const l of order) while (removed < k && l.count > 0 && !/champion/i.test(l.card.supertype || '')) { l.count--; removed++; }
      for (let i = 0; i < removed; i++) lines.push({...pool[i % pool.length], count: 1});
      return scoreLines(scheme, lines.filter(l => l.count > 0));
    });
    rows.push(`${l.card.name.split(' - ')[0]} ${scores.join('>')}`);
    if (scores.some((s, i) => i && s >= scores[i - 1])) bad.push(rows.at(-1));
  }
  return [!bad.length, bad.length ? bad.join('; ') : rows.slice(0, 5).join(' | ')];
});

test('T6 generated decks: own <= budget <= best; best >= pro median; pro-list >= pro median - 5', () => {
  const bad = [], rows = [];
  for (const l of legends) {
    const s = {};
    for (const mode of MODES) s[mode] = buildDeck(ctx, {legendKey: l.key, mode, budget: 15}).compare;
    const med = s.best.median;
    rows.push(`${l.card.name.split(' - ')[0]} own ${s.own.score} budget ${s.budget.score} best ${s.best.score} pro ${s.pro.score} (median ${med})`);
    if (!(s.own.score <= s.budget.score + 1 && s.budget.score <= s.best.score + 1 && s.best.score >= med && s.pro.score >= med - 5)) bad.push(rows.at(-1));
  }
  return [!bad.length, bad.length ? bad.join('\n      ') : rows.slice(0, 4).join('\n      ')];
});

test('T7 more budget never gives a lower score (0 / 10 / 30 / 100 EUR)', () => {
  const bad = [];
  for (const l of legends) {
    const sc = [0, 10, 30, 100].map(b => buildDeck(ctx, {legendKey: l.key, mode: 'budget', budget: b}).compare.score);
    if (sc.some((v, i) => i && v + 1 < sc[i - 1])) bad.push(`${l.card.name.split(' - ')[0]} ${sc.join('/')}`);
  }
  return [!bad.length, bad.length ? bad.join('; ') : 'monotone for all legends'];
});

test('T8 pro-list mode starts from a legal, typical list (score >= legal pro median)', () => {
  const bad = [];
  for (const l of legends) {
    const r = buildDeck(ctx, {legendKey: l.key, mode: 'pro'});
    const base = ctx.tournament.find(d => d.raw === r.proDeck);
    const c = r.compare;
    const baseScore = c.closest.deck === r.proDeck ? c.closest.score : null;
    const anyLegal = ctx.tournament.some(d => d.legendKey === l.key && legalDeck(d));
    if (anyLegal && !legalDeck(base)) bad.push(`${l.card.name.split(' - ')[0]}: base list has banned cards`);
    else if (baseScore != null && baseScore < c.median - 2) bad.push(`${l.card.name.split(' - ')[0]}: base ${baseScore} < median ${c.median}`);
  }
  return [!bad.length, bad.length ? bad.join('; ') : 'all bases legal and typical'];
});

test('T9 legality: every legend x mode x style gives 40 main / 12 runes / 3 battlefields, <=3 copies, no banned card', () => {
  const bad = [];
  let n = 0;
  for (const l of ctx.legends.filter(x => !x.banned)) for (const mode of MODES) for (const style of ['auto', 'aggro', 'control']) {
    const r = buildDeck(ctx, {legendKey: l.key, mode, style, budget: 10, sideboard: true});
    n++;
    const main = r.lines.reduce((s, x) => s + x.count, 0), runes = r.runes.lines.reduce((s, x) => s + x.count, 0);
    const all = [...r.lines, ...r.runes.lines, ...r.battlefields.map(b => b.line), ...r.sideboard];
    const copies = new Map();
    for (const x of [...r.lines, ...r.sideboard]) copies.set(x.key, (copies.get(x.key) || 0) + x.count);
    const issue = main !== 40 ? `main ${main}` : runes !== 12 ? `runes ${runes}` : r.battlefields.length !== 3 ? 'battlefields'
      : all.some(x => ctx.isBanned(x.key)) ? 'BANNED' : [...copies.values()].some(c => c > 3) ? '>3 copies' : '';
    if (issue) bad.push(`${l.card.name.split(' - ')[0]}/${mode}/${style}: ${issue}`);
  }
  return [!bad.length, bad.length ? bad.slice(0, 8).join('; ') : `${n} decks OK`];
});

test('T10 labels: >= 75% of legal tournament decks (leave-one-out) are labelled tournament level or close', () => {
  let ok = 0, all = 0;
  for (const l of legends) {
    const scheme = learnScheme(ctx, l.key);
    const c = compareToPros(ctx, scheme, mainLines(scheme.decks[0]));
    scheme.decks.forEach((d, i) => { if (!legalDeck(d)) return; all++; if (c.proScores[i] >= c.lowClose) ok++; });
  }
  return [all > 0 && ok / all >= 0.75, `${ok}/${all} = ${Math.round(ok / all * 100)}%`];
});

test('T11 experimental slider: score falls (or stays) as it moves away from the meta; variants stay close', () => {
  const bad = [];
  for (const l of legends) {
    const sc = [0, 0.5, 1].map(e => buildDeck(ctx, {legendKey: l.key, mode: 'best', experimental: e}).compare.score);
    const variant = buildDeck(ctx, {legendKey: l.key, mode: 'best', seed: 3}).compare.score;
    if (sc[1] > sc[0] + 1 || sc[2] > sc[1] + 1 || Math.abs(variant - sc[0]) > 12) bad.push(`${l.card.name.split(' - ')[0]} ${sc.join('>')} variant ${variant}`);
  }
  return [!bad.length, bad.length ? bad.join('; ') : 'ok'];
});

test('T12 legend suggestions are ordered and finish fast (< 4 s for all legends)', () => {
  const t0 = Date.now();
  const s = suggestLegends(ctx, {limit: 5});
  const ms = Date.now() - t0;
  const ordered = s.every((x, i) => !i || x.score <= s[i - 1].score);
  return [ordered && ms < 4000, `${ms} ms: ${s.map(x => `${x.legend.card.name.split(' - ')[0]} (${x.result.compare?.score ?? '—'}, ${x.result.percent}%)`).join(', ')}`];
});

test('T13 suggestions put the legend whose own-card deck measures best first', () => {
  const s = suggestLegends(ctx, {limit: 30});
  const measured = s.filter(x => x.result.compare);
  // Same rule as suggestLegends: fewer decks = less certain; community / same-domain yardsticks are estimates.
  const trust = c => c.source === 'tournament' ? 1 : c.source === 'community' ? 0.45 : 0.25;
  const adj = x => x.result.compare.score * x.result.compare.count / (x.result.compare.count + 2) * trust(x.result.compare);
  const ok = measured.every((x, i) => !i || adj(x) <= adj(measured[i - 1]) + 1)
    && (s.findIndex(x => !x.result.compare) === -1 || s.findIndex(x => !x.result.compare) >= measured.length);
  return [ok, measured.slice(0, 5).map(x => `${x.legend.card.name.split(' - ')[0]} ${x.result.compare.score}`).join(', ')];
});

test('T14 uncertain legends (1-2 tournament decks) do not outrank well-measured ones with a similar raw score', () => {
  const s = suggestLegends(ctx, {limit: 40}).filter(x => x.result.compare && x.result.compare.source === 'tournament');
  const bad = [];
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
    const a = s[i].result.compare, b = s[j].result.compare;
    if (a.count <= 2 && b.count >= 4 && a.score <= b.score + 5) bad.push(`${s[i].legend.card.name.split(' - ')[0]} (${a.score}, ${a.count} decks) above ${s[j].legend.card.name.split(' - ')[0]} (${b.score}, ${b.count} decks)`);
  }
  return [!bad.length, bad.length ? bad.slice(0, 4).join('; ') : s.slice(0, 5).map(x => `${x.legend.card.name.split(' - ')[0]} ${x.result.compare.score} (${x.result.compare.count})`).join(', ')];
});

// Below 20 both decks are far from anything playable, so their order carries no information.
test('T15 estimates never outrank a tournament-measured legend (score >= 20) with a similar or better score', () => {
  const s = suggestLegends(ctx, {limit: 60}).filter(x => x.result.compare);
  const bad = [];
  for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
    const a = s[i].result.compare, b = s[j].result.compare;
    if (a.source !== 'tournament' && b.source === 'tournament' && b.count >= 3 && b.score >= 20 && a.score <= b.score + 5)
      bad.push(`${s[i].legend.card.name.split(' - ')[0]} (${a.source} ${a.score}) above ${s[j].legend.card.name.split(' - ')[0]} (${b.score})`);
  }
  const est = s.filter(x => x.result.compare.source !== 'tournament');
  return [!bad.length, bad.length ? bad.slice(0, 4).join('; ') : `${est.length} estimated legends, e.g. ${est.slice(0, 3).map(x => `${x.legend.card.name.split(' - ')[0]} ${x.result.compare.score} (${x.result.compare.source}, ${x.result.compare.count})`).join(', ')}`];
});

test('T16 fallback yardsticks: legends without results get community or same-domain scores; every deck stays legal', () => {
  const bad = [], seen = {community: 0, domain: 0, none: 0};
  for (const l of ctx.legends.filter(l => !l.decks && !l.banned)) {
    const r = buildDeck(ctx, {legendKey: l.key, mode: 'best'});
    const src = r.compare?.source || 'none';
    seen[src] = (seen[src] || 0) + 1;
    if (r.compare && (r.compare.score < 0 || r.compare.score > 100)) bad.push(l.key + ' score out of range');
    if (src === 'domain' && r.proDeck) bad.push(l.key + ' copies another legend\'s list');
    const main = r.lines.reduce((n, x) => n + x.count, 0);
    if (main !== 40 || r.lines.some(x => x.count > 3 || ctx.isBanned(x.key))) bad.push(l.key + ' illegal');
    if (r.champion && championOf(r.champion) !== championOf(r.legend.card)) bad.push(l.key + ' wrong chosen champion ' + r.champion.name);
  }
  return [!bad.length, bad.length ? bad.slice(0, 4).join('; ') : JSON.stringify(seen)];
});

test('T17 "goes with" rules are true on the data they come from (confidence recomputed from the lists)', () => {
  const bad = [];
  let checked = 0;
  for (const l of ctx.legends.filter(l => l.decks + l.community >= 8).slice(0, 12)) {
    const r = buildDeck(ctx, {legendKey: l.key, mode: 'best'});
    const lists = [...ctx.tournament, ...ctx.community].filter(d => d.legendKey === l.key)
      .map(d => new Set(d.lines.filter(x => ['unit', 'spell', 'gear', 'other'].includes(x.group)).map(x => x.key)));
    const keyOf = name => [...ctx.byName.keys()].find(k => ctx.printing(k)?.name === name);
    for (const line of r.lines) for (const reason of line.reasons.filter(x => x.code === 'pair')) {
      const x = keyOf(reason.vars.with);
      const withX = lists.filter(s => s.has(x));
      const pct = Math.round(withX.filter(s => s.has(line.key)).length / withX.length * 100);
      checked++;
      if (withX.length !== reason.vars.n || pct !== reason.vars.pct || pct < 85 || !r.lines.some(o => o.key === x)) bad.push(`${line.card.name} with ${reason.vars.with}: says ${reason.vars.pct}% of ${reason.vars.n}, is ${pct}% of ${withX.length}`);
    }
    for (const p of r.partners) if (r.lines.some(o => o.key === nameKey(p.card.name)) || p.pct < 85 || ctx.isBanned(nameKey(p.card.name))) bad.push('partner ' + p.card.name);
  }
  return [!bad.length, bad.length ? bad.slice(0, 4).join('; ') : `${checked} rules checked`];
});

test('T18 analysing real tournament decks: no false rule warnings on legal lists, every card explained', () => {
  const bad = [];
  let checked = 0;
  for (const d of decks.decks) {
    const r = analyzeDeck(ctx, {cards: d.cards, sideboard: d.sideboard || [], champion: d.champion});
    if (r.error) { bad.push(`${d.player}: ${r.error}`); continue; }
    const banned = r.lines.some(l => ctx.isBanned(l.key)) || r.battlefields.some(b => ctx.isBanned(b.key)) || ctx.isBanned(r.legend.key);
    const rule = r.notes.filter(n => ['mainCount', 'bfCount', 'runeCount', 'tooMany', 'illegalIn', 'tooManySignatures', 'noChampion'].includes(n.code));
    checked++;
    if (!banned && rule.length) bad.push(`${d.player} (${r.legend.card.name.split(' - ')[0]}): ${rule.map(n => n.code + JSON.stringify(n.vars || {})).join(', ')}`);
    if (r.lines.some(l => !l.reasons.length)) bad.push(`${d.player}: card without a reason`);
  }
  return [!bad.length, bad.length ? `${bad.length} of ${checked}: ` + bad.slice(0, 4).join('; ') : `${checked} decks, no false warnings`];
});

console.log(results.join('\n'));
console.log(`\n${fails ? fails + ' FAILED' : 'ALL PASSED'}`);
process.exit(fails ? 1 : 0);
