// Deck generator engine (no DOM). It learns a build scheme for each Legend from the tournament decks
// (what pros include, how many copies, type split, cost curve, rune split, battlefields) and builds new
// decks from that scheme, the user's collection and a budget. Every decision carries a reason code
// that the page turns into a sentence. Banned cards are never put into a deck.

export const LIMITS = {main: 40, runes: 12, battlefields: 3, copies: 3, signatures: 3, sideboard: 8};
export const MODES = ['own', 'budget', 'best', 'pro'];
export const STYLES = ['auto', 'aggro', 'midrange', 'control'];

// Printings share one key: "Stellacorn Herder (Spiritforged Nexus Night Promo)" = "Stellacorn Herder".
export const nameKey = name => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/\s+/g, ' ').trim();
const lower = card => `${card?.type || ''} ${card?.supertype || ''}`.toLowerCase();

export function groupOf(card) {
  const type = lower(card);
  for (const key of ['legend', 'battlefield', 'rune', 'unit', 'spell', 'gear']) if (type.includes(key)) return key;
  return 'other';
}
const isMainGroup = group => group === 'unit' || group === 'spell' || group === 'gear' || group === 'other';
export const isChampion = card => /champion/.test(lower(card)) && groupOf(card) === 'unit';
export const isSignature = card => /signature/.test(lower(card)) || /signature/i.test(card?.rarity || '');
const realDomains = card => (card?.domain || []).filter(d => d && !/colorless/i.test(d));

// "Renekton - Butcher of the Sands" -> "renekton"; "Jinx, Loose Cannon" -> "jinx"
export const championOf = card => nameKey(String(card?.name || '').split(/\s+-\s+|,\s+/)[0]);
const tagKeys = card => new Set((card?.tags || []).map(nameKey));
const belongsTo = (card, champion) => champion && (tagKeys(card).has(champion) || championOf(card) === champion);

/* ---------- card roles read from the card text ---------- */
const KEYWORD_RE = /\[([A-Za-z][A-Za-z ']{1,24}?)(?:\s+\d+)?\]/g;
export function rolesOf(card) {
  const text = String(card?.text || '').replace(/&gt;/g, '>');
  const roles = new Set();
  if (/\b(kill|banish|destroy)\b|\bdeals? \d+|\bstun\b|\brecall\b|return .{0,30} to (its owner'?s )?hand/i.test(text)) roles.add('removal');
  if (/\bdraw\b/i.test(text)) roles.add('draw');
  if (/\[add\]|\bchannel\b/i.test(text)) roles.add('ramp');
  if (groupOf(card) === 'spell' && /\+\d+\s*:rb_might:/i.test(text)) roles.add('trick');
  if (/\brecruit\b|\btoken\b/i.test(text)) roles.add('tokens');
  if (/\bmove\b/i.test(text)) roles.add('move');
  if (/\bconquer\b/i.test(text)) roles.add('conquer');
  if (/\bhold\b/i.test(text)) roles.add('hold');
  return roles;
}
export function keywordsOf(card) {
  const text = String(card?.text || '');
  const out = new Set();
  for (const m of text.matchAll(KEYWORD_RE)) {
    const word = m[1].trim().toLowerCase();
    if (!['reaction', 'action', 'add', 'equip', 'empower', 'empowered'].includes(word)) out.add(word);
  }
  for (const word of ['recruit', 'gear', 'spell', 'equipment', 'hidden', 'trash', 'discard', 'move', 'buff', 'conquer', 'hold', 'draw', 'rune', 'mech', 'dragon', 'poro', 'yordle', 'bird'])
    if (new RegExp(`\\b${word}s?\\b`, 'i').test(text)) out.add(word);
  return out;
}

/* ---------- preparation: indexes over catalogue, prices, collection and tournament decks ---------- */
// owned: Map(nameKey -> copies). banlist: [{name, type, date, format}] (dates for the notes; the
// catalogue's own `banned` flag decides legality).
export function prepare({catalog, prices = {}, decks = {decks: []}, community = {decks: []}, owned = new Map(), banlist = []}) {
  const byCode = new Map(), byName = new Map();
  for (const card of catalog.cards || []) {
    byCode.set(String(card.code).toUpperCase(), card);
    const key = nameKey(card.name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(card);
  }
  const banDates = new Map(banlist.filter(b => !b.format || /constructed/i.test(b.format)).map(b => [nameKey(b.name), b.date]));
  const isBanned = key => (byName.get(key) || []).some(card => card.banned) || banDates.has(key);
  const priceOf = new Map();
  const cheapest = key => {
    if (priceOf.has(key)) return priceOf.get(key);
    let best = null;
    for (const card of byName.get(key) || []) {
      const [trend, foil] = prices[card.cmid] || [];
      for (const v of [card.hasNormal !== false ? trend : null, card.hasFoil !== false ? foil : null])
        if (v > 0 && (best == null || v < best)) best = v;
    }
    priceOf.set(key, best);
    return best;
  };
  // The printing shown for a name: one the user owns, else the plain (non-promo) printing.
  const ownedCodes = new Set();
  const printing = key => {
    const list = byName.get(key) || [];
    return list.find(card => ownedCodes.has(card.code)) || list.find(card => !card.promo && !/\(/.test(card.name))
      || list.find(card => !/\(/.test(card.name)) || list.find(card => !card.promo) || list[0];
  };
  const prepareDeck = source => deck => {
    const legend = byCode.get(String(deck.legend || '').toUpperCase());
    const lines = [];
    for (const [code, count] of deck.cards || []) {
      const card = byCode.get(String(code).toUpperCase());
      if (card) lines.push({key: nameKey(card.name), card, count, group: groupOf(card)});
    }
    const side = (deck.sideboard || []).map(([code, count]) => byCode.get(String(code).toUpperCase()) && {key: nameKey(byCode.get(String(code).toUpperCase()).name), count}).filter(Boolean);
    const champion = byCode.get(String(deck.champion || '').toUpperCase());
    return {raw: deck, source, legend, legendKey: legend ? nameKey(legend.name) : null, lines, side, champion: champion ? nameKey(champion.name) : null};
  };
  const tournament = (decks.decks || []).map(prepareDeck('tournament')).filter(d => d.legend && d.lines.length);
  // Trending community lists (RiftAtlas): a weaker signal than results, used to fill gaps and to show
  // which cards go together. Popularity = clones and likes, fading with age.
  const now = Date.parse(community.fetchedAt || '') || Date.now();
  const communityDecks = (community.decks || []).map(prepareDeck('community')).filter(d => d.legend && d.lines.length >= 20).map(d => {
    const age = d.raw.date ? Math.max(0, (now - Date.parse(d.raw.date)) / 86400000) : 60;
    d.popularity = (1 + Math.log10(1 + (d.raw.clones || 0) + 5 * (d.raw.likes || 0))) * Math.exp(-age / 150);
    return d;
  });
  const events = new Set(tournament.map(d => d.raw.event));
  const legends = [];
  const seenLegend = new Set();
  for (const card of catalog.cards || []) {
    if (groupOf(card) !== 'legend') continue;
    const key = nameKey(card.name);
    if (seenLegend.has(key)) continue;
    seenLegend.add(key);
    const decksFor = tournament.filter(d => d.legendKey === key).length;
    const communityFor = communityDecks.filter(d => d.legendKey === key).length;
    legends.push({key, card: printing(key) || card, banned: isBanned(key), decks: decksFor, community: communityFor, domains: realDomains(card)});
  }
  legends.sort((a, b) => b.decks - a.decks || b.community - a.community || a.card.name.localeCompare(b.card.name));
  const ctx = {catalog, byCode, byName, owned, cheapest, printing, isBanned, banDates, tournament, community: communityDecks, events, legends,
    ownedCount: key => owned.get(key) || 0};
  for (const [key, n] of owned) if (n > 0) for (const card of byName.get(key) || []) ownedCodes.add(card.code);
  ctx.ownedCodes = ownedCodes;
  ctx.global = globalStats(ctx);
  return ctx;
}

// How often each card is played by decks whose domains allow it (any Legend). Helps Legends with few decks.
function globalStats(ctx) {
  const stats = new Map();
  for (const deck of ctx.tournament) {
    const domains = new Set(realDomains(deck.legend));
    for (const line of deck.lines) {
      if (!isMainGroup(line.group) && line.group !== 'battlefield') continue;
      const s = stats.get(line.key) || {decks: 0, copies: 0};
      s.decks++; s.copies += line.count;
      stats.set(line.key, s);
    }
    deck.domainSet = domains;
  }
  const result = new Map();
  for (const [key, s] of stats) {
    const card = ctx.printing(key);
    const need = realDomains(card);
    const eligible = ctx.tournament.filter(d => need.every(x => d.domainSet.has(x))).length || 1;
    result.set(key, {inc: Math.min(1, s.decks / eligible), avgCopies: s.copies / s.decks});
  }
  return result;
}

/* ---------- legality ---------- */
export function legalFor(ctx, card, legend) {
  if (!card) return false;
  const key = nameKey(card.name);
  if (ctx.isBanned(key)) return false;
  const group = groupOf(card);
  if (group === 'legend') return false;
  if (group === 'battlefield') return true;
  const allowed = new Set(realDomains(legend));
  if (!realDomains(card).every(d => allowed.has(d))) return false;
  const champion = championOf(legend);
  // Other champions' units are fine in the main deck (tournament decks play them); only signature cards
  // must belong to this Legend's champion. The Chosen Champion is picked among this champion's units.
  if (isSignature(card) && !belongsTo(card, champion)) return false;
  return true;
}

/* ---------- the scheme: what tournament decks of this Legend look like ---------- */
const DEFAULT_TEMPLATES = {
  aggro: {unit: 26, spell: 11, gear: 3, avgCost: 2.6},
  midrange: {unit: 23, spell: 13, gear: 4, avgCost: 3.0},
  control: {unit: 18, spell: 18, gear: 4, avgCost: 3.4},
};
const deckShape = deck => {
  let units = 0, main = 0, costSum = 0, costN = 0;
  for (const line of deck.lines) {
    if (!isMainGroup(line.group)) continue;
    main += line.count;
    if (line.group === 'unit') units += line.count;
    if (line.card.cost != null) { costSum += line.card.cost * line.count; costN += line.count; }
  }
  return {unitShare: main ? units / main : 0, avgCost: costN ? costSum / costN : 3};
};
// Higher = more aggressive: cheaper curve and more units.
const aggroIndex = shape => (3.1 - shape.avgCost) * 1.6 + (shape.unitShare - 0.58) * 4;

// Where the yardstick comes from, best first: this Legend's tournament decks; else its trending community
// decks (at least 3); else tournament decks of other Legends with the same two domains (at least 3).
export const MIN_FALLBACK = 3;
const sameDomains = (a, b) => { const x = realDomains(a).sort().join('|'); return x && x === realDomains(b).sort().join('|'); };
export function basisFor(ctx, legendKey) {
  const legend = ctx.printing(legendKey);
  const tournament = ctx.tournament.filter(d => d.legendKey === legendKey);
  if (tournament.length) return {source: 'tournament', decks: tournament};
  const community = (ctx.community || []).filter(d => d.legendKey === legendKey);
  if (community.length >= MIN_FALLBACK) return {source: 'community', decks: community};
  const domain = legend ? ctx.tournament.filter(d => sameDomains(d.legend, legend)) : [];
  if (domain.length >= MIN_FALLBACK) return {source: 'domain', decks: domain};
  return {source: 'none', decks: []};
}
// Which cards go together: every list of this Legend we know (tournament and community), main deck only.
function pairData(ctx, legendKey) {
  const decks = [...ctx.tournament, ...(ctx.community || [])].filter(d => d.legendKey === legendKey);
  const sets = decks.map(d => new Set(d.lines.filter(l => isMainGroup(l.group)).map(l => l.key)));
  const count = new Map();
  for (const set of sets) for (const k of set) count.set(k, (count.get(k) || 0) + 1);
  return {sets, count, total: sets.length};
}
// "Lists with X also play Y in p% of cases" — only for X seen in 5+ lists, p >= 85% and Y clearly more
// common next to X than in general (lift), so it says something beyond "everyone plays Y".
export const PAIR = {minSupport: 5, minConf: 0.85, minLift: 1.15};
export function pairRule(pairs, x, y) {
  const nx = pairs.count.get(x) || 0, ny = pairs.count.get(y) || 0;
  if (x === y || nx < PAIR.minSupport || !pairs.total) return null;
  let both = 0;
  for (const set of pairs.sets) if (set.has(x) && set.has(y)) both++;
  const conf = both / nx, base = ny / pairs.total, lift = base ? conf / base : 0;
  return conf >= PAIR.minConf && lift >= PAIR.minLift ? {x, y, conf, lift, support: nx, both} : null;
}

export function learnScheme(ctx, legendKey, {style = 'auto'} = {}) {
  const legend = ctx.printing(legendKey);
  const basis = basisFor(ctx, legendKey);
  const decks = basis.decks;
  const shapes = decks.map(deckShape);
  const indexes = shapes.map(aggroIndex);
  const natural = !decks.length ? 'midrange'
    : (avg => avg > 0.35 ? 'aggro' : avg < -0.35 ? 'control' : 'midrange')(indexes.reduce((a, b) => a + b, 0) / indexes.length);
  const target = style === 'auto' ? natural : style;
  const weights = decks.map((deck, i) => {
    const rank = Number(deck.raw.rank) || 16;
    let w = deck.source === 'community' ? deck.popularity : 1 / (1 + 0.12 * (rank - 1));
    if (target === 'aggro') w *= 1 / (1 + Math.exp(-2.2 * indexes[i]));
    if (target === 'control') w *= 1 / (1 + Math.exp(2.2 * indexes[i]));
    if (target === 'midrange' && style !== 'auto') w *= Math.exp(-Math.abs(indexes[i]));
    return w;
  });
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const cards = new Map(), side = new Map(), champions = new Map(), battlefields = new Map(), runes = new Map(), runeCards = new Map();
  const comp = {unit: 0, spell: 0, gear: 0, other: 0};
  const curve = new Array(8).fill(0);
  decks.forEach((deck, i) => {
    const w = weights[i] / total;
    const seen = new Set();
    for (const line of deck.lines) {
      if (line.group === 'battlefield') { battlefields.set(line.key, (battlefields.get(line.key) || 0) + w); continue; }
      if (line.group === 'rune') {
        const domain = realDomains(line.card)[0] || 'Colorless';
        runes.set(domain, (runes.get(domain) || 0) + w * line.count);
        runeCards.set(line.key, (runeCards.get(line.key) || 0) + w * line.count);
        continue;
      }
      if (!isMainGroup(line.group)) continue;
      comp[line.group] += w * line.count;
      if (line.card.cost != null) curve[Math.min(7, line.card.cost)] += w * line.count;
      const entry = cards.get(line.key) || {inc: 0, copiesW: 0};
      if (!seen.has(line.key)) entry.inc += w;
      seen.add(line.key);
      entry.copiesW += w * line.count;
      cards.set(line.key, entry);
    }
    for (const s of deck.side) side.set(s.key, (side.get(s.key) || 0) + w * Math.min(1, s.count / 2));
    if (deck.champion) champions.set(deck.champion, (champions.get(deck.champion) || 0) + w);
  });
  for (const entry of cards.values()) entry.avgCopies = entry.inc ? entry.copiesW / entry.inc : 0;
  // This Legend's trending community lists as a second, weaker signal next to tournament results.
  const communityDecks = basis.source === 'community' ? [] : (ctx.community || []).filter(d => d.legendKey === legendKey);
  const communityCards = new Map();
  const cTotal = communityDecks.reduce((s, d) => s + d.popularity, 0) || 1;
  for (const deck of communityDecks) {
    const w = deck.popularity / cTotal, seen = new Set();
    for (const line of deck.lines) {
      if (!isMainGroup(line.group)) continue;
      const entry = communityCards.get(line.key) || {inc: 0, copiesW: 0};
      if (!seen.has(line.key)) entry.inc += w;
      seen.add(line.key);
      entry.copiesW += w * line.count;
      communityCards.set(line.key, entry);
    }
  }
  for (const entry of communityCards.values()) entry.avgCopies = entry.inc ? entry.copiesW / entry.inc : 0;
  // Template: what the pros do, nudged towards the chosen style when it differs from the Legend's nature.
  const base = DEFAULT_TEMPLATES[target];
  let template;
  if (decks.length) {
    const sum = comp.unit + comp.spell + comp.gear + comp.other || 1;
    const scale = LIMITS.main / sum;
    template = {unit: comp.unit * scale, spell: comp.spell * scale, gear: (comp.gear + comp.other) * scale, curve: curve.map(n => n * scale)};
    if (style !== 'auto' && style !== natural) {
      const blend = 0.45;
      for (const k of ['unit', 'spell', 'gear']) template[k] = template[k] * (1 - blend) + base[k] * blend;
      const shift = (base.avgCost - DEFAULT_TEMPLATES[natural].avgCost) * blend;
      template.curve = shiftCurve(template.curve, shift);
    }
  } else {
    template = {unit: base.unit, spell: base.spell, gear: base.gear, curve: curveFor(base.avgCost)};
  }
  const runeShare = new Map();
  const runeTotal = [...runes.values()].reduce((a, b) => a + b, 0);
  for (const [d, n] of runes) runeShare.set(d, n / (runeTotal || 1));
  const champText = [...(ctx.byName.get(legendKey) || []), ...[...champions.keys()].flatMap(k => ctx.byName.get(k) || [])];
  const synergyWords = new Set();
  for (const card of champText) for (const k of keywordsOf(card)) synergyWords.add(k);
  return {requestedStyle: style, legendKey, legend, decks, source: basis.source, events: new Set(decks.map(d => d.raw.event).filter(Boolean)).size, natural, style: target, weights: weights.map(w => w / total),
    cards, side, champions, battlefields, runeShare, runeCards, template, synergyWords, champion: championOf(legend),
    community: {cards: communityCards, count: communityDecks.length}, pairs: pairData(ctx, legendKey)};
}
const curveFor = avg => {
  // A rough bell around the average cost, 0..7 buckets, summing to 40.
  const raw = [0, 1, 2, 3, 4, 5, 6, 7].map(c => Math.exp(-((c - avg) ** 2) / 2.2) * (c === 0 ? 0.25 : 1));
  const s = raw.reduce((a, b) => a + b, 0);
  return raw.map(v => v / s * LIMITS.main);
};
const shiftCurve = (curve, shift) => {
  const out = new Array(8).fill(0);
  curve.forEach((n, c) => {
    const pos = Math.max(0, Math.min(7, c + shift));
    const lo = Math.floor(pos), hi = Math.min(7, lo + 1), f = pos - lo;
    out[lo] += n * (1 - f); out[hi] += n * f;
  });
  return out;
};

/* ---------- card value ---------- */
const RARITY = {common: 0.08, uncommon: 0.12, rare: 0.18, epic: 0.24, showcase: 0.24, overnumbered: 0.24};
function heuristic(card, scheme) {
  let v = RARITY[String(card.rarity || '').toLowerCase()] ?? 0.1;
  const roles = rolesOf(card);
  if (roles.has('removal')) v += 0.12;
  if (roles.has('draw')) v += 0.06;
  if (groupOf(card) === 'unit' && card.cost != null && card.might != null) v += Math.max(-0.1, Math.min(0.15, (card.might - card.cost) * 0.05));
  const style = scheme.style;
  if (style === 'aggro') v += card.cost != null && card.cost <= 3 ? 0.06 : card.cost >= 6 ? -0.08 : 0;
  if (style === 'control') v += (roles.has('removal') || roles.has('draw') ? 0.06 : 0) + (card.cost != null && card.cost <= 1 ? -0.04 : 0);
  return v;
}
function synergyOf(card, scheme) {
  const words = [...keywordsOf(card)].filter(w => scheme.synergyWords.has(w));
  return {score: Math.min(0.3, words.length * 0.08), words};
}

// How much a card is worth in this deck: what the pros do (meta), fit with the Legend (synergy) and
// raw card quality (heuristic). `experimental` moves weight from meta to synergy.
// Banned cards get an assumed meta of 0.6: they were banned for being strong (only used for the notes).
export function valueOf(ctx, scheme, card, {experimental = 0.2} = {}) {
  const key = nameKey(card.name);
  const pro = scheme.cards.get(key);
  const glob = ctx.global.get(key);
  const deckCount = scheme.decks.length;
  const trust = scheme.source === 'tournament' ? 1 : scheme.source === 'community' ? 0.85 : 0.6;
  const legendWeight = deckCount ? Math.min(1, deckCount / 4) * trust : 0;
  let meta = (pro?.inc || 0) * legendWeight + (glob?.inc || 0) * 0.35 * (1 - legendWeight * 0.6);
  const com = scheme.community?.cards.get(key);
  if (com) meta += com.inc * 0.25 * Math.min(1, scheme.community.count / 8) * (1 - legendWeight * 0.5);
  if (ctx.isBanned(key)) meta = Math.max(meta, 0.6);
  const syn = synergyOf(card, scheme);
  const h = heuristic(card, scheme);
  const e = Math.max(0, Math.min(1, experimental));
  return {value: (1 - e * 0.65) * meta * 1.6 + (0.35 + e * 0.9) * (syn.score + h), meta, pro, glob, syn, com};
}

// One entry per card name the deck could use, with its value and the facts behind it.
export function candidates(ctx, scheme, {experimental = 0.2, exclude = new Set(), seed = 0} = {}) {
  const legend = scheme.legend;
  const rand = mulberry(seed);
  const e = Math.max(0, Math.min(1, experimental));
  const out = [];
  for (const [key, list] of ctx.byName) {
    const card = ctx.printing(key) || list[0];
    const group = groupOf(card);
    if (!isMainGroup(group) || exclude.has(key) || /token/.test(lower(card)) || !legalFor(ctx, card, legend)) continue;
    let {value, meta, pro, glob, syn, com} = valueOf(ctx, scheme, card, {experimental});
    if (seed) value *= 1 + (rand() - 0.5) * (0.12 + e * 0.3);
    const avgCopies = pro?.avgCopies || glob?.avgCopies || 0;
    out.push({key, card, group, value, meta, pro, glob, syn, com, roles: rolesOf(card), avgCopies,
      champion: isChampion(card), signature: isSignature(card), price: ctx.cheapest(key), owned: ctx.ownedCount(key)});
  }
  return out;
}
// Value of the k-th copy (1..3): cards the pros play as 3-ofs keep their value, 1-ofs drop fast.
const copyFactor = (cand, k, experimental) => {
  if (k === 1) return 1;
  const a = cand.avgCopies || (cand.meta > 0.05 ? 2 : 1.6);
  const keep = Math.max(0.15, Math.min(0.97, (a - 1) / 2 + 0.12 - experimental * 0.12));
  return k === 2 ? keep : keep * keep * (a >= 2.6 ? 1.05 : 0.8);
};

/* ---------- deck assembly ---------- */
// mode 'own': only owned copies. 'best': ignore ownership. 'budget': own first, then buy upgrades.
function assemble(ctx, scheme, cands, {mode, experimental, forced = new Map(), championKey, seedLines = null}) {
  const t = scheme.template;
  const deck = new Map(); // key -> {cand, count, reasons:Set}
  const groupCount = {unit: 0, spell: 0, gear: 0, other: 0};
  const curve = new Array(8).fill(0);
  let size = 0, signatures = 0;
  const byKey = new Map(cands.map(c => [c.key, c]));
  const add = (cand, why) => {
    const entry = deck.get(cand.key) || {cand, count: 0, reasons: new Set()};
    entry.count++; entry.reasons.add(why);
    deck.set(cand.key, entry);
    groupCount[cand.group === 'gear' || cand.group === 'other' ? 'gear' : cand.group]++;
    if (cand.card.cost != null) curve[Math.min(7, cand.card.cost)]++;
    if (cand.signature) signatures++;
    size++;
  };
  const allowed = (cand, k) => {
    if (k > LIMITS.copies) return false;
    if (cand.signature && signatures >= LIMITS.signatures) return false;
    if (mode === 'own' && k > cand.owned) return false;
    return true;
  };
  const champ = byKey.get(championKey);
  if (champ) add(champ, 'champion');
  if (seedLines) for (const [key, n] of seedLines) {  // pro list or consensus slots
    const cand = byKey.get(key);
    if (!cand) continue;
    while ((deck.get(key)?.count || 0) < n && size < LIMITS.main && allowed(cand, (deck.get(key)?.count || 0) + 1)) add(cand, 'pro');
  }
  for (const [key, n] of forced) {
    const cand = byKey.get(key);
    if (!cand) continue;
    while ((deck.get(key)?.count || 0) < n && allowed(cand, (deck.get(key)?.count || 0) + 1)) add(cand, 'forced');
  }
  const groupTarget = g => g === 'unit' ? t.unit : g === 'spell' ? t.spell : t.gear;
  const slotValue = (cand, k) => {
    const g = cand.group === 'other' ? 'gear' : cand.group;
    let v = cand.value * copyFactor(cand, k, experimental);
    const have = groupCount[g], aim = groupTarget(g);
    if (have >= aim) v *= Math.pow(0.55, have - aim + 1);
    else if (have < aim * 0.7) v *= 1.12;
    if (cand.card.cost != null) {
      const b = Math.min(7, cand.card.cost), over = curve[b] - (t.curve[b] || 0);
      if (over >= 0.5) v *= Math.pow(0.78, over + 0.5);
    }
    // Riot's primer: 9+ units costing 2-4 and 6+ interactive spells.
    if (cand.group === 'unit' && cand.card.cost >= 2 && cand.card.cost <= 4 && cheapUnits() < 9) v *= 1.15;
    if (cand.group === 'spell' && (cand.roles.has('removal') || cand.roles.has('trick')) && interaction() < 6) v *= 1.15;
    return v;
  };
  const cheapUnits = () => [...deck.values()].filter(e => e.cand.group === 'unit' && e.cand.card.cost >= 2 && e.cand.card.cost <= 4).reduce((s, e) => s + e.count, 0);
  const interaction = () => [...deck.values()].filter(e => e.cand.group === 'spell' && (e.cand.roles.has('removal') || e.cand.roles.has('trick'))).reduce((s, e) => s + e.count, 0);
  while (size < LIMITS.main) {
    let best = null, bestV = -Infinity;
    for (const cand of cands) {
      const k = (deck.get(cand.key)?.count || 0) + 1;
      if (!allowed(cand, k)) continue;
      const v = slotValue(cand, k);
      if (v > bestV) { bestV = v; best = cand; }
    }
    if (!best) break;
    add(best, 'pick');
  }
  return {deck, size};
}

// Lowest-value removable copy of a group (never the champion's own copy or forced cards).
// The list the yardstick likes most: the most played copies of this Legend's tournament decks.
// "best" and the budget's target start from it; the experimental slider keeps fewer of its slots.
function consensusSeed(ctx, scheme, cands, experimental) {
  if (!scheme.decks.length) return null;
  const byKey = new Map(cands.map(c => [c.key, c]));
  const slots = [];
  for (const [key, e] of scheme.cards) {
    if (!byKey.has(key)) continue;
    const copies = Math.max(1, Math.round(e.avgCopies));
    for (let k = 1; k <= LIMITS.copies; k++) slots.push({key, v: e.inc * (k <= copies ? 1 : 0.3)});
  }
  slots.sort((a, b) => b.v - a.v);
  const keep = Math.round(LIMITS.main * (1 - Math.max(0, Math.min(1, experimental))));
  const seed = new Map();
  for (const sl of slots.slice(0, keep)) seed.set(sl.key, (seed.get(sl.key) || 0) + 1);
  return seed;
}

function weakest(deck, group, experimental) {
  let worst = null;
  for (const entry of deck.values()) {
    if (group && entry.cand.group !== group) continue;
    if (entry.reasons.has('forced')) continue;
    const minCount = entry.reasons.has('champion') ? 2 : 1;
    if (entry.count < minCount) continue;
    const v = entry.cand.value * copyFactor(entry.cand, entry.count, experimental);
    if (!worst || v < worst.v) worst = {entry, v};
  }
  return worst;
}

export function buildDeck(ctx, {legendKey, style = 'auto', mode = 'budget', budget = 10, experimental = 0.2,
  forced = new Map(), exclude = new Set(), sideboard = false, seed = 0} = {}) {
  const scheme = learnScheme(ctx, legendKey, {style});
  const legend = scheme.legend;
  const notes = [];
  if (!legend) return {error: 'noLegend'};
  if (ctx.isBanned(legendKey)) notes.push({kind: 'warn', code: 'legendBanned'});
  const cands = candidates(ctx, scheme, {experimental, exclude, seed});
  // Chosen champion: the pros' favourite; with "own" the owned one wins.
  const champs = cands.filter(c => c.champion && belongsTo(c.card, scheme.champion));
  const champScore = c => (scheme.champions.get(c.key) || 0) * 2 + c.value + (c.owned ? (mode === 'own' ? 5 : 0.3) : 0);
  const championCand = champs.sort((a, b) => champScore(b) - champScore(a))[0];
  if (!championCand) notes.push({kind: 'warn', code: 'noChampion'});
  else if (mode === 'own' && !championCand.owned) notes.push({kind: 'warn', code: 'championMissing', vars: {name: championCand.card.name}});

  let proDeck = null;
  let result;
  if (mode === 'pro') {
    // Lists of other Legends (domain yardstick) are no base for this Legend's list.
    proDeck = scheme.source === 'domain' ? null : pickProDeck(ctx, scheme);
    if (!proDeck) return buildDeck(ctx, {legendKey, style, mode: 'best', budget, experimental, forced, exclude, sideboard, seed});
    result = fromProDeck(ctx, scheme, cands, proDeck, experimental, championCand?.key);
  } else {
    const own = mode === 'own' || mode === 'budget';
    result = assemble(ctx, scheme, cands, {mode: own ? 'own' : 'best', experimental, forced, championKey: championCand?.key,
      seedLines: own ? null : consensusSeed(ctx, scheme, cands, experimental)});
    // Not enough legal owned cards: fill with the cheapest useful buys.
    if (result.size < LIMITS.main) {
      const fill = assemble(ctx, scheme, cands, {mode: 'best', experimental, forced, championKey: championCand?.key});
      const missingByKey = new Map();
      for (const [key, e] of fill.deck) missingByKey.set(key, e.count - (result.deck.get(key)?.count || 0));
      const extra = [...missingByKey.entries()].filter(([, n]) => n > 0)
        .map(([key, n]) => ({cand: fill.deck.get(key).cand, n}))
        .sort((a, b) => (a.cand.price ?? 99) / (a.cand.value + 0.05) - (b.cand.price ?? 99) / (b.cand.value + 0.05));
      let added = 0;
      for (const {cand, n} of extra) for (let i = 0; i < n && result.size < LIMITS.main; i++) {
        const entry = result.deck.get(cand.key) || {cand, count: 0, reasons: new Set()};
        entry.count++; entry.reasons.add('fill'); result.deck.set(cand.key, entry); result.size++; added++;
      }
      if (added) notes.push({kind: 'warn', code: 'forcedBuys', vars: {count: added}});
    }
  }
  const ideal = assemble(ctx, scheme, cands, {mode: 'best', experimental, forced, championKey: championCand?.key,
    seedLines: consensusSeed(ctx, scheme, cands, experimental)});

  // Budget: swap in the upgrades that bring the most value per euro until the budget runs out.
  const upgrades = [];
  if (mode === 'budget' || mode === 'own') {
    // The budget pays for the Legend and missing runes first, then for main-deck upgrades.
    const legendCost = ctx.ownedCount(legendKey) ? 0 : (ctx.cheapest(legendKey) ?? 0);
    const runeCost = runeEstimate(ctx, scheme);
    const fieldCost = chooseBattlefields(ctx, scheme, mode).reduce((s, b) => s + (b.owned ? 0 : (ctx.cheapest(b.key) ?? 0)), 0);
    let left = mode === 'budget' ? Math.max(0, budget - legendCost - runeCost - fieldCost) - spent(result.deck) : 0;
    const wanted = () => {
      const list = [];
      for (const [key, e] of ideal.deck) {
        const have = result.deck.get(key)?.count || 0;
        for (let k = have + 1; k <= e.count; k++) list.push({cand: e.cand, k});
      }
      return list;
    };
    for (let guard = 0; guard < 60; guard++) {
      let best = null;
      for (const w of wanted()) {
        const out = weakest(result.deck, w.cand.group === 'other' ? 'gear' : w.cand.group, experimental) || weakest(result.deck, null, experimental);
        if (!out || out.entry.cand.key === w.cand.key) continue;
        const gain = w.cand.value * copyFactor(w.cand, w.k, experimental) - out.v;
        const needsBuy = w.k > w.cand.owned;
        const cost = needsBuy ? (w.cand.price ?? Infinity) : 0;
        if (gain <= 0.02) continue;
        const ratio = cost ? gain / cost : gain * 1000;
        if (!best || ratio > best.ratio) best = {...w, out, gain, cost, ratio, needsBuy};
      }
      if (!best) break;
      if (best.cost > left + 1e-9) {
        // Remember it as a "would be even better" suggestion and stop considering it.
        upgrades.push({key: best.cand.key, card: best.cand.card, price: best.cost, gain: best.gain, replaces: best.out.entry.cand.card, cand: best.cand});
        ideal.deck.get(best.cand.key).count = best.k - 1; // drop from wanted
        continue;
      }
      left -= best.cost;
      const outEntry = best.out.entry;
      outEntry.count--;
      if (!outEntry.count) result.deck.delete(outEntry.cand.key);
      const entry = result.deck.get(best.cand.key) || {cand: best.cand, count: 0, reasons: new Set()};
      entry.count++; entry.reasons.add(best.needsBuy ? 'bought' : 'pick');
      result.deck.set(best.cand.key, entry);
    }
  } else {
    // best / pro: what the ideal deck would add on top of a pro list is shown as ideas.
    for (const [key, e] of ideal.deck) {
      const have = result.deck.get(key)?.count || 0;
      if (e.count > have && e.cand.value > 0.3) upgrades.push({key, card: e.cand.card, price: e.cand.price, gain: e.cand.value, cand: e.cand, idea: true, extra: e.count - have});
    }
  }
  upgrades.sort((a, b) => b.gain - a.gain);
  // Each suggested copy pushes out a different weak copy (same card type first).
  const pool = [];
  for (const e of result.deck.values()) {
    if (e.reasons.has('forced')) continue;
    const keep = e.reasons.has('champion') ? 1 : 0;
    for (let k = e.count; k > keep; k--) pool.push({cand: e.cand, v: e.cand.value * copyFactor(e.cand, k, experimental)});
  }
  pool.sort((a, b) => a.v - b.v);
  for (const u of upgrades) {
    if (u.idea) continue;
    const i = Math.max(0, pool.findIndex(p => p.cand.group === u.cand.group && p.cand.key !== u.key));
    const out = pool.splice(i, 1)[0];
    u.replaces = out ? out.cand.card : null;
  }
  const deckKeys = new Set(result.deck.keys());
  const lines = [...result.deck.values()].map(e => lineOf(ctx, scheme, e, deckKeys));
  const partners = missingPartners(ctx, scheme, cands, deckKeys);
  const runes = chooseRunes(ctx, scheme, lines, mode);
  const battlefields = chooseBattlefields(ctx, scheme, mode);
  const sideboardLines = sideboard ? chooseSideboard(ctx, scheme, cands, result.deck, mode) : [];
  const all = [...lines, ...runes.lines, ...battlefields.map(b => b.line)];
  const legendLine = {key: legendKey, card: legend, count: 1, group: 'legend', have: Math.min(1, ctx.ownedCount(legendKey)), price: ctx.cheapest(legendKey), reasons: []};
  all.unshift(legendLine);
  const money = all.reduce((s, l) => s + Math.max(0, l.count - l.have) * (l.price ?? 0), 0);
  const unpriced = all.filter(l => l.count > l.have && l.price == null).length;
  const need = all.reduce((s, l) => s + l.count, 0), have = all.reduce((s, l) => s + Math.min(l.count, l.have), 0);
  notes.push(...deckNotes(ctx, scheme, lines, runes, mode, proDeck));
  if (mode === 'budget' && money > budget + 0.01) notes.push({kind: 'warn', code: 'overBudget', vars: {over: (money - budget).toFixed(2)}});
  const banned = bannedNotes(ctx, scheme, lines, battlefields, experimental);
  // The yardstick ignores the chosen style, so the same deck always gets the same score.
  const compare = compareToPros(ctx, scheme, lines);
  return {compare, scheme, legend: legendLine, champion: championCand?.card || null, lines, runes, battlefields, sideboard: sideboardLines,
    notes, banned, partners, upgrades: dedupeUpgrades(upgrades).slice(0, 8), cost: money, unpriced, need, have, proDeck: proDeck?.raw || null,
    percent: need ? Math.floor(have / need * 100) : 0};
}

/* ---------- analysing a deck the user brings ---------- */
// Explains a given list as it is (nothing swapped): why each card is there by the same yardsticks,
// what breaks the rules, how it compares, and what the ideal list would add.
// cards: [[code, count]] with legend, battlefields, runes and main deck; sideboard: [[code, count]].
export function analyzeDeck(ctx, {cards = [], sideboard = [], champion = null, experimental = 0.2} = {}) {
  const resolved = [];
  for (const [code, count] of cards) {
    const card = ctx.byCode.get(String(code).toUpperCase());
    if (card) resolved.push({card, key: nameKey(card.name), count, group: groupOf(card)});
  }
  const legendLine = resolved.find(r => r.group === 'legend');
  if (!legendLine) return {error: 'noLegend'};
  const legendKey = legendLine.key;
  const scheme = learnScheme(ctx, legendKey);
  const legend = scheme.legend;
  const notes = [];
  if (ctx.isBanned(legendKey)) notes.push({kind: 'warn', code: 'legendBanned'});
  const cands = candidates(ctx, scheme, {experimental});
  const byKey = new Map(cands.map(c => [c.key, c]));
  // Cards the candidate list leaves out (illegal, banned) still get explained.
  const candFor = (key, card) => byKey.get(key) || {key, card, group: groupOf(card), value: 0, meta: 0,
    pro: scheme.cards.get(key) || null, glob: ctx.global.get(key) || null, com: scheme.community?.cards.get(key) || null,
    syn: synergyOf(card, scheme), roles: rolesOf(card), owned: ctx.ownedCount(key), price: ctx.cheapest(key)};
  // Main deck as given (printings of one card merged).
  const deck = new Map();
  for (const r of resolved) {
    if (!isMainGroup(r.group)) continue;
    const entry = deck.get(r.key) || {cand: candFor(r.key, ctx.printing(r.key) || r.card), count: 0, reasons: new Set()};
    entry.count += r.count;
    deck.set(r.key, entry);
  }
  // Chosen champion: the deck code says it; a text list gets the first matching champion unit.
  let champKey = champion ? nameKey(ctx.byCode.get(String(champion).toUpperCase())?.name || '') : null;
  if (!champKey || !deck.has(champKey)) champKey = [...deck.keys()].find(k => isChampion(deck.get(k).cand.card) && belongsTo(deck.get(k).cand.card, scheme.champion)) || null;
  if (champKey) deck.get(champKey).reasons.add('champion');
  else notes.push({kind: 'warn', code: 'noChampion'});
  // Rule checks.
  const mainCount = [...deck.values()].reduce((n, e) => n + e.count, 0);
  if (mainCount !== LIMITS.main) notes.push({kind: 'warn', code: 'mainCount', vars: {n: mainCount, need: LIMITS.main}});
  for (const [key, e] of deck) {
    const name = e.cand.card.name;
    if (ctx.isBanned(key)) notes.push({kind: 'warn', code: 'bannedIn', vars: {name}});
    else if (!legalFor(ctx, e.cand.card, legend)) notes.push({kind: 'warn', code: 'illegalIn', vars: {name}});
    if (e.count > LIMITS.copies) notes.push({kind: 'warn', code: 'tooMany', vars: {name, n: e.count}});
  }
  const signatures = [...deck.values()].filter(e => isSignature(e.cand.card)).reduce((n, e) => n + e.count, 0);
  if (signatures > LIMITS.signatures) notes.push({kind: 'warn', code: 'tooManySignatures', vars: {n: signatures}});
  const deckKeys = new Set(deck.keys());
  const lines = [...deck.values()].map(e => {
    const line = lineOf(ctx, scheme, e, deckKeys);
    if (ctx.isBanned(e.cand.key)) line.reasons.unshift({code: 'bannedCard'});
    else if (!legalFor(ctx, e.cand.card, legend)) line.reasons.unshift({code: 'illegalCard'});
    return line;
  });
  // Battlefields and runes as given, with the same kind of reasons the generator uses.
  const battlefields = resolved.filter(r => r.group === 'battlefield').map(r => {
    const pro = scheme.battlefields.get(r.key) || 0, glob = ctx.global.get(r.key)?.inc || 0, syn = synergyOf(r.card, scheme);
    const reasons = [];
    if (ctx.isBanned(r.key)) reasons.push({code: 'bannedCard'});
    if (pro >= 0.1) reasons.push({code: 'bfPro', vars: {pct: Math.round(pro * 100), src: scheme.source}});
    else if (glob >= 0.1) reasons.push({code: 'bfGlobal', vars: {pct: Math.round(glob * 100)}});
    else reasons.push({code: 'bfRare'});
    if (syn.words.length) reasons.push({code: 'synergy', vars: {words: syn.words.slice(0, 2).join(', ')}});
    const owned = ctx.ownedCount(r.key) > 0;
    return {key: r.key, card: r.card, pro, glob, syn, owned, line: {key: r.key, card: r.card, count: 1, group: 'battlefield', have: owned ? 1 : 0, price: ctx.cheapest(r.key), reasons}};
  });
  if (battlefields.length !== LIMITS.battlefields) notes.push({kind: 'warn', code: 'bfCount', vars: {n: battlefields.length, need: LIMITS.battlefields}});
  const ideal = chooseRunes(ctx, scheme, lines, 'best');
  const runeLines = resolved.filter(r => r.group === 'rune').map(r => {
    const d = realDomains(r.card)[0];
    const want = ideal.lines.find(l => realDomains(l.card)[0] === d)?.count;
    return {key: r.key, card: r.card, count: r.count, group: 'rune', have: Math.min(r.count, ctx.ownedCount(r.key)), price: ctx.cheapest(r.key),
      reasons: [want != null ? {code: 'runeVs', vars: {domain: d, want}} : {code: 'runeOff', vars: {domain: d}}]};
  });
  const runeTotal = runeLines.reduce((n, l) => n + l.count, 0);
  if (runeTotal !== LIMITS.runes) notes.push({kind: 'warn', code: 'runeCount', vars: {n: runeTotal, need: LIMITS.runes}});
  const runes = {...ideal, lines: runeLines};
  const sideboardLines = sideboard.map(([code, count]) => {
    const card = ctx.byCode.get(String(code).toUpperCase());
    if (!card) return null;
    const key = nameKey(card.name), share = scheme.side.get(key);
    return {key, card, count, group: groupOf(card), have: Math.min(count, ctx.ownedCount(key)), price: ctx.cheapest(key),
      reasons: share ? [{code: 'side', vars: {pct: Math.round(Math.min(1, share) * 100), src: scheme.source}}] : []};
  }).filter(Boolean);
  const partners = missingPartners(ctx, scheme, cands, deckKeys);
  const legendOut = {key: legendKey, card: legend, count: 1, group: 'legend', have: Math.min(1, ctx.ownedCount(legendKey)), price: ctx.cheapest(legendKey), reasons: []};
  const all = [legendOut, ...lines, ...runeLines, ...battlefields.map(b => b.line)];
  const money = all.reduce((s, l) => s + Math.max(0, l.count - l.have) * (l.price ?? 0), 0);
  const unpriced = all.filter(l => l.count > l.have && l.price == null).length;
  const need = all.reduce((s, l) => s + l.count, 0), have = all.reduce((s, l) => s + Math.min(l.count, l.have), 0);
  notes.push(...deckNotes(ctx, scheme, lines, runes, 'best', null));
  // What the strongest list by the same scheme would add: "how it could be better".
  const best = assemble(ctx, scheme, cands, {mode: 'best', experimental, championKey: champKey || undefined, seedLines: consensusSeed(ctx, scheme, cands, experimental)});
  const upgrades = [];
  for (const [key, e] of best.deck) {
    const now = deck.get(key)?.count || 0;
    if (e.count > now && e.cand.value > 0.3) upgrades.push({key, card: e.cand.card, price: e.cand.price, gain: e.cand.value, cand: e.cand, idea: true, extra: e.count - now});
  }
  upgrades.sort((a, b) => b.gain - a.gain);
  const banned = bannedNotes(ctx, scheme, lines, battlefields, experimental);
  const compare = compareToPros(ctx, scheme, lines);
  return {analyzed: true, compare, scheme, legend: legendOut, champion: champKey ? deck.get(champKey).cand.card : null, lines, runes, battlefields,
    sideboard: sideboardLines, notes, banned, partners, upgrades: upgrades.slice(0, 8), cost: money, unpriced, need, have, proDeck: null,
    percent: need ? Math.floor(have / need * 100) : 0};
}

const runeEstimate = (ctx, scheme) => {
  let cost = 0;
  for (const d of realDomains(scheme.legend)) {
    const runes = [...ctx.byName.keys()].map(k => ctx.printing(k)).filter(c => groupOf(c) === 'rune' && realDomains(c)[0] === d);
    const have = runes.reduce((s, c) => s + ctx.ownedCount(nameKey(c.name)), 0);
    const price = Math.min(...runes.map(c => ctx.cheapest(nameKey(c.name)) ?? 0.1), 1);
    cost += Math.max(0, Math.round(LIMITS.runes * (scheme.runeShare.get(d) ?? 0.5)) + 1 - have) * price;
  }
  return cost;
};
const spent = deck => [...deck.values()].reduce((s, e) => s + Math.max(0, e.count - e.cand.owned) * (e.cand.price ?? 0), 0);
const dedupeUpgrades = list => {
  const seen = new Map();
  for (const u of list) {
    const prev = seen.get(u.key);
    if (prev) { prev.count++; prev.price = u.price; if (u.replaces) prev.replacesAll.push(u.replaces); }
    else seen.set(u.key, {...u, count: 1, replacesAll: u.replaces ? [u.replaces] : []});
  }
  return [...seen.values()];
};

function lineOf(ctx, scheme, entry, deckKeys = null) {
  const {cand, count} = entry;
  const reasons = [];
  const src = scheme.source;
  if (entry.reasons.has('champion')) reasons.push({code: 'champion'});
  if (entry.reasons.has('forced')) reasons.push({code: 'forced'});
  const pro = cand.pro, pct = pro ? Math.round(pro.inc * 100) : 0;
  if (pro && pro.inc >= 0.7) reasons.push({code: 'core', vars: {pct, copies: pro.avgCopies.toFixed(1), src}});
  else if (pro && pro.inc >= 0.3) reasons.push({code: 'flex', vars: {pct, src}});
  else if (pro && pro.inc > 0) reasons.push({code: 'tech', vars: {pct, src}});
  else if (cand.glob?.inc >= 0.15) reasons.push({code: 'global', vars: {pct: Math.round(cand.glob.inc * 100)}});
  if (cand.com && cand.com.inc >= 0.3 && scheme.community.count >= MIN_FALLBACK)
    reasons.push({code: 'community', vars: {pct: Math.round(cand.com.inc * 100), n: scheme.community.count}});
  // The strongest "goes with" rule whose other card is in this deck too.
  if (deckKeys) {
    let best = null;
    for (const x of deckKeys) {
      const rule = pairRule(scheme.pairs, x, cand.key);
      if (rule && (!best || rule.conf * Math.log(1 + rule.support) > best.conf * Math.log(1 + best.support))) best = rule;
    }
    if (best) reasons.push({code: 'pair', vars: {with: ctx.printing(best.x)?.name || best.x, pct: Math.round(best.conf * 100), n: best.support}});
  }
  if (cand.syn.words.length) reasons.push({code: 'synergy', vars: {words: cand.syn.words.slice(0, 3).join(', ')}});
  for (const role of ['removal', 'draw', 'ramp', 'trick']) if (cand.roles.has(role)) { reasons.push({code: 'role', vars: {role}}); break; }
  if (!pro && !cand.glob && !cand.com && !cand.syn.words.length) reasons.push({code: 'filler'});
  if (entry.reasons.has('bought')) reasons.push({code: 'bought'});
  if (entry.reasons.has('fill')) reasons.push({code: 'fill'});
  if (entry.reasons.has('pro') && reasons.length < 3) reasons.push({code: 'pro', vars: {src}});
  return {key: cand.key, card: cand.card, count, group: cand.group === 'other' ? 'gear' : cand.group, have: Math.min(count, cand.owned),
    price: cand.price, value: cand.value, reasons};
}
// Cards the deck lacks although lists with one of its cards nearly always play them.
function missingPartners(ctx, scheme, cands, deckKeys) {
  const byKey = new Map(cands.map(c => [c.key, c]));
  const out = new Map();
  for (const x of deckKeys) for (const y of scheme.pairs.count.keys()) {
    if (deckKeys.has(y) || !byKey.has(y) || ctx.isBanned(y)) continue;
    const rule = pairRule(scheme.pairs, x, y);
    if (!rule) continue;
    const prev = out.get(y);
    if (!prev || rule.conf * rule.support > prev.conf * prev.support) out.set(y, rule);
  }
  return [...out.values()].sort((a, b) => b.conf * b.support - a.conf * a.support).slice(0, 4).map(r => ({
    card: byKey.get(r.y).card, with: ctx.printing(r.x)?.name || r.x, pct: Math.round(r.conf * 100), n: r.support,
    price: byKey.get(r.y).price, have: byKey.get(r.y).owned}));
}

/* ---------- pro list mode ---------- */
// Which real list to start from: legal ones first; then how typical it is for this Legend (meta score,
// so a one-off list does not win on placement alone), placement, and how much of it the user owns.
function pickProDeck(ctx, scheme) {
  const rows = scheme.decks.map((deck, i) => {
    const bannedCopies = deck.lines.filter(l => ctx.isBanned(l.key)).reduce((n, l) => n + l.count, 0);
    let need = 0, have = 0;
    for (const l of deck.lines) { need += l.count; have += Math.min(l.count, ctx.ownedCount(l.key)); }
    return {deck, bannedCopies, rank: Number(deck.raw.rank) || 16, owned: have / (need || 1),
      typical: metaScore(ctx, mainCounts(deck.lines), incWithout(scheme, i))};
  });
  if (!rows.length) return null;
  const legal = rows.filter(r => !r.bannedCopies);
  let pool = legal.length ? legal : rows;
  // Only lists at least as typical as the median one: a one-off list should not win on placement alone.
  const sorted = pool.map(r => r.typical).sort((a, b) => a - b);
  const median = sorted[Math.min(sorted.length - 1, Math.floor(0.5 * (sorted.length - 1) + 0.5))]; // same median as compareToPros
  pool = pool.filter(r => r.typical >= median);
  pool.sort((a, b) => (0.6 / (1 + 0.15 * (b.rank - 1)) + 0.4 * b.owned + b.typical / 1000)
    - (0.6 / (1 + 0.15 * (a.rank - 1)) + 0.4 * a.owned + a.typical / 1000));
  return pool[0].deck;
}

function fromProDeck(ctx, scheme, cands, deck, experimental, championKey) {
  // The list's own legal cards go in first; slots freed by banned cards are filled the normal way
  // (type split, curve and copy values of the scheme), not just with the highest values.
  const seedLines = new Map();
  for (const line of deck.lines) if (isMainGroup(line.group)) seedLines.set(line.key, (seedLines.get(line.key) || 0) + line.count);
  const champion = deck.champion && cands.some(c => c.key === deck.champion && belongsTo(c.card, scheme.champion)) ? deck.champion : championKey;
  const result = assemble(ctx, scheme, cands, {mode: 'best', experimental, championKey: champion, seedLines});
  const replaced = [...seedLines.keys()].filter(key => ctx.isBanned(key));
  return {...result, replaced};
}

/* ---------- runes, battlefields, sideboard ---------- */
function chooseRunes(ctx, scheme, lines, mode) {
  const domains = realDomains(scheme.legend);
  const demand = new Map(domains.map(d => [d, 0.5]));
  for (const line of lines) {
    const d = realDomains(line.card);
    if (d.length !== 1 || !demand.has(d[0])) continue;
    demand.set(d[0], demand.get(d[0]) + line.count * (0.35 + (line.card.power || 0)));
  }
  const totalDemand = [...demand.values()].reduce((a, b) => a + b, 0);
  const split = new Map();
  for (const d of domains) {
    const fromDemand = demand.get(d) / totalDemand;
    const fromPros = scheme.runeShare.get(d);
    split.set(d, fromPros == null ? fromDemand : fromPros * 0.65 + fromDemand * 0.35);
  }
  let counts = domains.map(d => ({d, n: Math.max(2, Math.round(split.get(d) * LIMITS.runes))}));
  let sum = counts.reduce((s, c) => s + c.n, 0);
  while (sum > LIMITS.runes) { counts.sort((a, b) => b.n - a.n); counts[0].n--; sum--; }
  while (sum < LIMITS.runes) { counts.sort((a, b) => split.get(b.d) - split.get(a.d)); counts[0].n++; sum++; }
  const runeLines = [];
  for (const {d, n} of counts) {
    const options = [...ctx.byName.keys()].map(k => ctx.printing(k)).filter(card => groupOf(card) === 'rune' && realDomains(card)[0] === d && !ctx.isBanned(nameKey(card.name)));
    options.sort((a, b) => (scheme.runeCards.get(nameKey(b.name)) || 0) - (scheme.runeCards.get(nameKey(a.name)) || 0)
      || ctx.ownedCount(nameKey(b.name)) - ctx.ownedCount(nameKey(a.name)));
    const card = options[0];
    if (!card) continue;
    const key = nameKey(card.name);
    runeLines.push({key, card, count: n, group: 'rune', have: Math.min(n, ctx.ownedCount(key)), price: ctx.cheapest(key),
      reasons: [{code: 'runeSplit', vars: {domain: d, power: Math.round(demand.get(d) - 0.5)}}]});
  }
  return {lines: runeLines, split: counts, demand};
}
function chooseBattlefields(ctx, scheme, mode) {
  const list = [];
  for (const key of ctx.byName.keys()) {
    const card = ctx.printing(key);
    if (groupOf(card) !== 'battlefield' || ctx.isBanned(key)) continue;
    const pro = scheme.battlefields.get(key) || 0, glob = ctx.global.get(key)?.inc || 0;
    const owned = ctx.ownedCount(key) > 0;
    const syn = synergyOf(card, scheme);
    let score = pro * 2 + glob * 0.6 + syn.score + (owned ? (mode === 'own' ? 3 : mode === 'budget' ? 1 : 0) : 0);
    list.push({key, card, pro, glob, syn, owned, score});
  }
  list.sort((a, b) => b.score - a.score);
  return list.slice(0, LIMITS.battlefields).map(b => {
    const reasons = [];
    if (b.pro >= 0.1) reasons.push({code: 'bfPro', vars: {pct: Math.round(b.pro * 100), src: scheme.source}});
    else if (b.glob >= 0.1) reasons.push({code: 'bfGlobal', vars: {pct: Math.round(b.glob * 100)}});
    if (b.syn.words.length) reasons.push({code: 'synergy', vars: {words: b.syn.words.slice(0, 2).join(', ')}});
    if (!reasons.length) reasons.push({code: b.owned ? 'bfOwned' : 'bfFiller'});
    return {...b, line: {key: b.key, card: b.card, count: 1, group: 'battlefield', have: b.owned ? 1 : 0, price: ctx.cheapest(b.key), reasons}};
  });
}
function chooseSideboard(ctx, scheme, cands, deck, mode) {
  const byKey = new Map(cands.map(c => [c.key, c]));
  const picks = [...scheme.side.entries()].map(([key, w]) => ({cand: byKey.get(key), w})).filter(p => p.cand).sort((a, b) => b.w - a.w);
  const out = [];
  let size = 0;
  for (const {cand, w} of picks) {
    const inMain = deck.get(cand.key)?.count || 0;
    let n = Math.min(w > 0.5 ? 2 : 1, LIMITS.copies - inMain, LIMITS.sideboard - size);
    if (mode === 'own') n = Math.min(n, Math.max(0, cand.owned - inMain));
    if (n <= 0) continue;
    out.push({key: cand.key, card: cand.card, count: n, group: cand.group, have: Math.min(n, Math.max(0, cand.owned - inMain)), price: cand.price,
      reasons: [{code: 'side', vars: {pct: Math.round(Math.min(1, w) * 100), src: scheme.source}}, ...[...cand.roles].slice(0, 1).map(role => ({code: 'role', vars: {role}}))]});
    size += n;
    if (size >= LIMITS.sideboard) break;
  }
  return out;
}

/* ---------- explanations ---------- */
function deckNotes(ctx, scheme, lines, runes, mode, proDeck) {
  const notes = [];
  const count = g => lines.filter(l => l.group === g).reduce((s, l) => s + l.count, 0);
  if (scheme.decks.length) notes.push({kind: 'info', code: scheme.source === 'tournament' ? 'source' : scheme.source === 'community' ? 'sourceCommunity' : 'sourceDomain',
    vars: {decks: scheme.decks.length, events: scheme.events, style: scheme.style, natural: scheme.natural, community: scheme.community.count}});
  else notes.push({kind: 'warn', code: 'noData', vars: {style: scheme.style}});
  if (proDeck) notes.push({kind: 'info', code: proDeck.source === 'community' ? 'communityBase' : 'proBase', vars: {player: proDeck.raw.player || '?', rank: proDeck.raw.rank || '?', event: proDeck.raw.event,
    title: proDeck.raw.title || '', clones: proDeck.raw.clones || 0,
    banned: proDeck.lines.filter(l => ctx.isBanned(l.key)).reduce((n, l) => n + l.count, 0)}});
  const t = scheme.template;
  notes.push({kind: 'info', code: 'composition', vars: {unit: count('unit'), spell: count('spell'), gear: count('gear'),
    pUnit: Math.round(t.unit), pSpell: Math.round(t.spell), pGear: Math.round(t.gear)}});
  let costSum = 0, costN = 0;
  for (const l of lines) if (l.card.cost != null) { costSum += l.card.cost * l.count; costN += l.count; }
  const proAvg = t.curve.reduce((s, n, c) => s + n * c, 0) / (t.curve.reduce((a, b) => a + b, 0) || 1);
  notes.push({kind: 'info', code: 'avgCost', vars: {mine: (costSum / (costN || 1)).toFixed(1), pro: proAvg.toFixed(1)}});
  const cheapUnits = lines.filter(l => l.group === 'unit' && l.card.cost >= 2 && l.card.cost <= 4).reduce((s, l) => s + l.count, 0);
  notes.push({kind: cheapUnits >= 9 ? 'ok' : 'warn', code: 'cheapUnits', vars: {n: cheapUnits}});
  const interaction = lines.filter(l => l.group === 'spell' && (rolesOf(l.card).has('removal') || rolesOf(l.card).has('trick'))).reduce((s, l) => s + l.count, 0);
  notes.push({kind: interaction >= 6 ? 'ok' : 'warn', code: 'interaction', vars: {n: interaction}});
  const removal = lines.filter(l => rolesOf(l.card).has('removal')).reduce((s, l) => s + l.count, 0);
  if (removal < 4) notes.push({kind: 'warn', code: 'lowRemoval', vars: {n: removal}});
  const core = [...scheme.cards.entries()].filter(([key, e]) => e.inc >= 0.7 && !ctx.isBanned(key));
  const missingCore = core.filter(([key]) => !lines.some(l => l.key === key));
  if (core.length) notes.push({kind: missingCore.length ? 'warn' : 'ok', code: 'core', vars: {have: core.length - missingCore.length, all: core.length,
    names: missingCore.slice(0, 3).map(([key]) => ctx.printing(key)?.name || key).join(', ')}});
  notes.push({kind: 'info', code: 'runes', vars: {split: runes.split.map(s => `${s.n} ${s.d}`).join(' / '),
    detail: runes.split.map(s => `${s.d}: ${Math.round((runes.demand.get(s.d) || 0.5) - 0.5)}`).join(', ')}});
  return notes;
}
// Banned cards that would fit this Legend and would beat a card the deck now plays (their champion
// or signature cards, or on-domain cards). Shown only as history, with the deck's own picks as replacements.
function bannedNotes(ctx, scheme, lines, battlefields, experimental) {
  const out = [];
  const legend = scheme.legend, domains = new Set(realDomains(legend));
  for (const [key, list] of ctx.byName) {
    if (!ctx.isBanned(key)) continue;
    const card = ctx.printing(key) || list[0];
    const group = groupOf(card);
    if (group === 'legend' || group === 'rune' || /token/.test(lower(card))) continue;
    const own = isChampion(card) || isSignature(card);
    const played = scheme.cards.get(key)?.inc || scheme.battlefields.get(key) || 0; // pre-ban decks of this Legend
    let pool;
    if (group === 'battlefield') {
      if (synergyOf(card, scheme).words.length < 2 && !scheme.battlefields.get(key)) continue;
      pool = battlefields.map(b => ({...b.line, value: b.score}));
    } else {
      if (!realDomains(card).every(d => domains.has(d))) continue;
      if (own && !belongsTo(card, scheme.champion)) continue;
      if (!own && !played && !synergyOf(card, scheme).words.length && !(ctx.global.get(key)?.inc > 0)) continue;
      pool = lines.filter(l => l.group === (group === 'other' ? 'gear' : group) && !isChampion(l.card));
      const weakestValue = Math.min(...pool.map(l => l.value));
      if (!own && !played && valueOf(ctx, scheme, card, {experimental}).value <= weakestValue) continue;
    }
    if (!pool.length) continue;
    const replacements = [...pool].sort((a, b) => Number(rolesOfSame(b.card, card)) - Number(rolesOfSame(a.card, card))
      || Math.abs((a.card.cost ?? 3) - (card.cost ?? 3)) - Math.abs((b.card.cost ?? 3) - (card.cost ?? 3)) || (b.value || 0) - (a.value || 0))
      .slice(0, 2).map(l => l.card.name);
    out.push({card, group, date: ctx.banDates.get(key) || null, replacements, own, played: Math.round(played * 100), syn: synergyOf(card, scheme).words.length});
  }
  out.sort((a, b) => b.played - a.played || Number(b.own) - Number(a.own) || Number(a.group === 'battlefield') - Number(b.group === 'battlefield') || b.syn - a.syn);
  const result = [];
  let fields = 0;
  for (const note of out) {
    if (note.group === 'battlefield' && fields++ >= 1) continue;
    result.push(note);
    if (result.length >= 3) break;
  }
  return result;
}
const rolesOfSame = (a, b) => [...rolesOf(a)].some(r => rolesOf(b).has(r));

/* ---------- how good is it: the same yardstick for this deck and every tournament deck ---------- */
// Meta score 0-100: each copy earns the share of this Legend's tournament decks that play the card
// (copies beyond what pros usually play earn 30%), divided by the best possible 40 cards.
// Tournament decks are scored leave-one-out (without their own vote), banned cards earn nothing.
const mainCounts = lines => {
  const m = new Map();
  for (const l of lines) if (isMainGroup(l.group)) m.set(l.key, (m.get(l.key) || 0) + l.count);
  return m;
};
function incWithout(scheme, deckIndex, share = 1) {
  const out = new Map();
  const w = deckIndex == null ? 0 : scheme.weights[deckIndex] * share;
  const own = deckIndex == null ? null : new Set(scheme.decks[deckIndex].lines.map(l => l.key));
  for (const [key, e] of scheme.cards) {
    const inc = w >= 1 ? 0 : (e.inc - (own?.has(key) ? w : 0)) / (1 - w);
    if (inc > 0) out.set(key, {inc, copies: Math.max(1, Math.round(e.avgCopies))});
  }
  return out;
}
function metaScore(ctx, counts, incs) {
  const slot = (e, k) => e.inc * (k <= e.copies ? 1 : 0.3);
  const best = [];
  for (const [key, e] of incs) if (!ctx.isBanned(key)) for (let k = 1; k <= LIMITS.copies; k++) best.push(slot(e, k));
  best.sort((a, b) => b - a);
  const max = best.slice(0, LIMITS.main).reduce((a, b) => a + b, 0) || 1;
  let got = 0;
  for (const [key, n] of counts) {
    const e = incs.get(key);
    if (!e || ctx.isBanned(key)) continue;
    for (let k = 1; k <= Math.min(n, LIMITS.copies); k++) got += slot(e, k);
  }
  return Math.round(Math.min(1, got / max) * 100);
}
export function compareToPros(ctx, scheme, lines) {
  if (scheme.requestedStyle && scheme.requestedStyle !== 'auto') scheme = learnScheme(ctx, scheme.legendKey);
  if (!scheme.decks.length) return null;
  const mine = mainCounts(lines);
  let score = metaScore(ctx, mine, incWithout(scheme, null));
  const pros = scheme.decks.map((deck, i) => {
    const counts = mainCounts(deck.lines);
    let same = 0, total = 0;
    for (const [key, n] of counts) { total += n; same += Math.min(n, mine.get(key) || 0); }
    const banned = deck.lines.filter(l => ctx.isBanned(l.key)).reduce((n, l) => n + l.count, 0);
    return {deck: {...deck.raw, source: deck.source, legendName: deck.legend?.name}, score: metaScore(ctx, counts, incWithout(scheme, i)), overlap: Math.round(same / (total || LIMITS.main) * 100), banned, counts};
  });
  // Every yardstick deck is measured without itself (leave-one-out). Your list is measured with its
  // nearest yardstick deck down-weighted by how much of it your list copies (identical = left out,
  // half the same = barely touched). So a copy of a tournament list gets exactly that list's score,
  // no list is propped up by its own near-copy, and the score moves smoothly as cards change.
  // With 4 or fewer decks one deck is too large a share of the yardstick to set aside.
  if (pros.length >= 5) {
    const nearest = pros.reduce((best, p, i) => (best < 0 || p.overlap > pros[best].overlap ? i : best), -1);
    score = metaScore(ctx, mine, incWithout(scheme, nearest, (pros[nearest].overlap / 100) ** 4));
  }
  const legal = pros.filter(p => !p.banned);
  const pool = legal.length >= 3 ? legal : pros;
  const sorted = pool.map(p => p.score).sort((a, b) => a - b);
  const q = f => sorted[Math.min(sorted.length - 1, Math.floor(f * (sorted.length - 1) + 0.5))];
  const beaten = Math.round(pool.filter(p => p.score <= score).length / pool.length * 100);
  const level = score >= q(0.5) ? 'pro' : score >= q(0.1) ? 'close' : score >= q(0) - 12 ? 'near' : 'far';
  // Closest real list: most cards in common, better placements win ties.
  const closest = [...pool].sort((a, b) => b.overlap - a.overlap || (a.deck.rank || 99) - (b.deck.rank || 99))[0];
  const diff = (from, to) => {
    const out = [];
    for (const [key, n] of from) { const d = n - (to.get(key) || 0); if (d > 0) out.push({card: ctx.printing(key), count: d, price: ctx.cheapest(key), have: ctx.ownedCount(key)}); }
    return out.sort((a, b) => b.count - a.count || a.card.name.localeCompare(b.card.name));
  };
  const best = [...pool].sort((a, b) => b.score - a.score)[0];
  return {score, beaten, level, source: scheme.source, min: sorted[0], median: q(0.5), max: sorted[sorted.length - 1], count: pool.length, legalOnly: pool === legal,
    proScores: pros.map(p => p.score), lowClose: q(0.1),
    best: {deck: best.deck, score: best.score},
    closest: {deck: closest.deck, score: closest.score, overlap: closest.overlap,
      onlyMine: diff(mine, closest.counts), onlyTheirs: diff(closest.counts, mine).filter(x => !ctx.isBanned(nameKey(x.card.name)))}};
}

/* ---------- Legend suggestions for the collection ---------- */
export function suggestLegends(ctx, {style = 'auto', budget = 0, limit = 3} = {}) {
  const out = [];
  for (const legend of ctx.legends) {
    if (legend.banned || legend.domains.length < 1) continue;
    const result = buildDeck(ctx, {legendKey: legend.key, style, mode: budget ? 'budget' : 'own', budget});
    if (result.error) continue;
    // Legends without tournament decks cannot be measured: they rank below measured ones with the same score.
    // Fewer tournament decks = less certain score: shrink it towards 0 (1 deck -> x0.33, 4 -> x0.67, 9 -> x0.82).
    // Community or same-domain yardsticks are estimates: they count half / a third.
    const n = result.compare ? result.compare.count : 0;
    const trust = !result.compare ? 0 : result.compare.source === 'tournament' ? 1 : result.compare.source === 'community' ? 0.45 : 0.25;
    const measured = result.compare ? result.compare.score * n / (n + 2) * trust : 0;
    out.push({legend, result, score: measured + result.percent / 100 + trust});
  }
  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

/* ---------- small helpers ---------- */
function mulberry(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
