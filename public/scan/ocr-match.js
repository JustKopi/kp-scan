// Picks a card among visually similar candidates using text read from the card
// (collector code / number and the card name). Pure function, shared with the build self-test.

const clean = text => String(text).toUpperCase().replace(/[^A-Z0-9/\s-]/g, ' ').replace(/\s+/g, ' ');

function codeParts(code) {
  const m = String(code).toUpperCase().match(/^([A-Z0-9]+)-([A-Z]*)(\d+)/);
  return m ? {set: m[1], prefix: m[2], number: Number(m[3])} : null;
}

// candidates: [{code, name}] — returns {code, score, reason} or null when the text decides nothing.
// Only a read set + collector number (score ≥ 4) is trusted by default; a lone number is too weak.
export function pickByText(text, candidates, {minScore = 4} = {}) {
  const t = clean(text);
  if (!t.trim()) return null;
  const pairs = [];        // SET + number, e.g. "OGN 257", "OGN-257"
  for (const m of t.matchAll(/\b([A-Z]{3})\s*[-·.\s]?\s*([A-Z]?)(\d{1,3})\b/g)) pairs.push({set: m[1], prefix: m[2], number: Number(m[3])});
  const numbers = [];      // "257/298"
  for (const m of t.matchAll(/\b(\d{1,3})\s*\/\s*(\d{2,3})\b/g)) numbers.push(Number(m[1]));
  const words = new Set(t.split(' ').filter(w => w.length >= 3));
  const scored = candidates.map(candidate => {
    const parts = codeParts(candidate.code);
    let score = 0;
    const reasons = [];
    if (parts) {
      if (pairs.some(p => p.set === parts.set && p.number === parts.number && (!parts.prefix || p.prefix === parts.prefix))) { score += 4; reasons.push('code'); }
      else if (numbers.includes(parts.number)) { score += 1.5; reasons.push('number'); }
    }
    const nameWords = clean(candidate.name || '').split(' ').filter(w => w.length >= 3);
    if (nameWords.length) {
      const hit = nameWords.filter(w => words.has(w)).length / nameWords.length;
      if (hit >= 0.5) { score += 2 * hit; reasons.push('name'); }
    }
    return {code: candidate.code, score, reason: reasons.join('+')};
  }).sort((a, b) => b.score - a.score);
  const [best, second] = scored;
  if (!best || best.score < minScore) return null;
  if (second && second.score >= best.score) return null; // the text does not separate them
  return best;
}

// Worth reading the text only if the close contenders differ in what is printed there
// (set or collector number). Base and promo printings usually share it, so text cannot help.
export function textCanDecide(decision, window = 0.1) {
  const top = codeParts(decision.code);
  if (!top) return false;
  const close = [
    ...decision.candidates.filter(c => c.score >= decision.score - window).map(c => c.code),
    ...(decision.closeVariants || []),
  ];
  return close.some(code => {
    const p = codeParts(code);
    return p && (p.set !== top.set || p.number !== top.number || p.prefix !== top.prefix);
  });
}

/* ---------- whole-catalogue lookup (when the picture alone gets nowhere) ---------- */

function similarity(a, b) {
  if (a === b) return 1;
  const m = a.length, n = b.length;
  if (!m || !n) return 0;
  let prev = Array.from({length: n + 1}, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const row = [i];
    for (let j = 1; j <= n; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return 1 - prev[n] / Math.max(m, n);
}

const nameKey = name => String(name).toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// Best catalogue name found inside the OCR text (compares word windows of the same length).
export function matchName(text, cards, {min = 0.8} = {}) {
  const words = nameKey(text).split(' ').filter(Boolean);
  if (!words.length) return null;
  const byName = new Map();
  for (const card of cards) {
    const key = nameKey(card.name);
    if (key.length >= 4) (byName.get(key) || byName.set(key, []).get(key)).push(card.code);
  }
  let best = null, second = 0;
  for (const [key, codes] of byName) {
    const size = key.split(' ').length;
    let score = 0;
    for (let i = 0; i + size <= words.length; i++) score = Math.max(score, similarity(words.slice(i, i + size).join(' '), key));
    // Long names may be split over two OCR lines; also try the main part before " - ".
    const head = key.split(' - ')[0];
    if (head !== key && head.length >= 5) {
      const hs = head.split(' ').length;
      for (let i = 0; i + hs <= words.length; i++) score = Math.max(score, similarity(words.slice(i, i + hs).join(' '), head) - 0.05);
    }
    if (!best || score > best.score) { if (best) second = Math.max(second, best.score); best = {name: key, codes, score}; }
    else second = Math.max(second, score);
  }
  if (!best || best.score < min || best.score - second < 0.08) return null;
  return best;
}

// Codes printed in the collector line, looked up in the whole catalogue.
export function matchCollector(text, cards) {
  const t = clean(text);
  const hits = new Set();
  for (const m of t.matchAll(/\b([A-Z]{3})\s*[-·.\s]?\s*([A-Z]?)(\d{1,3})\b/g)) {
    for (const card of cards) {
      const p = codeParts(card.code);
      if (p && p.set === m[1] && p.number === Number(m[3]) && (!p.prefix || p.prefix === m[2])) hits.add(card.code);
    }
  }
  return [...hits];
}
