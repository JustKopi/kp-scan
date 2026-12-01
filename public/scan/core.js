// Card recognition core. Pure functions over RGBA buffers ({data, width, height}),
// so the same code runs in the browser and in Node tests.

export const DESCRIPTOR_VERSION = 1;
export const GRID_W = 20;
export const GRID_H = 28;
export const CARD_ASPECT = 744 / 1039; // width / height of a portrait card
const CELLS = GRID_W * GRID_H;
export const DIM = CELLS * 5;
const QUANT = 600;
const GRAD_W = 0.8;

// Bilinear sample of one channel set at (x, y) in pixel coordinates.
function sample(img, x, y, out) {
  const {data, width, height} = img;
  x = Math.min(Math.max(x, 0), width - 1.001);
  y = Math.min(Math.max(y, 0), height - 1.001);
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
  const i00 = (y0 * width + x0) * 4, i10 = i00 + 4, i01 = i00 + width * 4, i11 = i01 + 4;
  for (let c = 0; c < 3; c++) {
    const top = data[i00 + c] * (1 - fx) + data[i10 + c] * fx;
    const bottom = data[i01 + c] * (1 - fx) + data[i11 + c] * fx;
    out[c] = top * (1 - fy) + bottom * fy;
  }
}

// Average colour per grid cell of an axis-aligned rectangle. rot = 0 | 180.
export function gridColors(img, x, y, w, h, rot = 0) {
  const cells = new Float32Array(CELLS * 3);
  const px = [0, 0, 0];
  const cw = w / GRID_W, ch = h / GRID_H;
  for (let gy = 0; gy < GRID_H; gy++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          sample(img, x + (gx + (sx + 0.5) / 3) * cw, y + (gy + (sy + 0.5) / 3) * ch, px);
          r += px[0]; g += px[1]; b += px[2];
        }
      }
      const cell = rot === 180 ? CELLS - 1 - (gy * GRID_W + gx) : gy * GRID_W + gx;
      cells[cell * 3] = r / 9; cells[cell * 3 + 1] = g / 9; cells[cell * 3 + 2] = b / 9;
    }
  }
  return cells;
}

// Lighting-tolerant descriptor: luminance + two opponent-colour channels, each
// z-normalised over the card, art area weighted higher, L2-normalised.
export function descriptorFromCells(cells) {
  const L = new Float32Array(CELLS), A = new Float32Array(CELLS), B = new Float32Array(CELLS);
  for (let i = 0; i < CELLS; i++) {
    const r = cells[i * 3], g = cells[i * 3 + 1], b = cells[i * 3 + 2];
    L[i] = (r + g + b) / 3;
    A[i] = r - g;
    B[i] = (r + g) / 2 - b;
  }
  // Luminance gradients ignore smooth lighting changes across the card.
  const GX = new Float32Array(CELLS), GY = new Float32Array(CELLS);
  for (let y = 0; y < GRID_H; y++) {
    for (let x = 0; x < GRID_W; x++) {
      const i = y * GRID_W + x;
      GX[i] = L[y * GRID_W + Math.min(x + 1, GRID_W - 1)] - L[y * GRID_W + Math.max(x - 1, 0)];
      GY[i] = L[Math.min(y + 1, GRID_H - 1) * GRID_W + x] - L[Math.max(y - 1, 0) * GRID_W + x];
    }
  }
  const out = new Float32Array(DIM);
  const channels = [[L, 8, 1], [A, 10, 0.45], [B, 10, 0.45], [GX, 6, GRAD_W], [GY, 6, GRAD_W]];
  channels.forEach(([channel, floor, weight], c) => {
    let mean = 0;
    for (let i = 0; i < CELLS; i++) mean += channel[i];
    mean /= CELLS;
    let variance = 0;
    for (let i = 0; i < CELLS; i++) variance += (channel[i] - mean) ** 2;
    const std = Math.max(Math.sqrt(variance / CELLS), floor);
    for (let i = 0; i < CELLS; i++) {
      const row = Math.floor(i / GRID_W) / GRID_H;
      const rowWeight = row < 0.56 ? 1 : 0.6;
      out[c * CELLS + i] = (channel[i] - mean) / std * weight * rowWeight;
    }
  });
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += out[i] * out[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < DIM; i++) out[i] /= norm;
  return out;
}

export function describe(img, x = 0, y = 0, w = img.width, h = img.height, rot = 0) {
  return descriptorFromCells(gridColors(img, x, y, w, h, rot));
}

export function quantize(vector) {
  const q = new Int8Array(vector.length);
  for (let i = 0; i < vector.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(vector[i] * QUANT)));
  return q;
}

// Rotate an RGBA buffer by 90° clockwise (landscape battlefields → portrait).
export function rotate90(img) {
  const {data, width, height} = img;
  const out = new Uint8ClampedArray(data.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      const dst = (x * height + (height - 1 - y)) * 4;
      out[dst] = data[src]; out[dst + 1] = data[src + 1]; out[dst + 2] = data[src + 2]; out[dst + 3] = 255;
    }
  }
  return {data: out, width: height, height: width};
}

export function toBase64(int8) {
  const bytes = new Uint8Array(int8.buffer, int8.byteOffset, int8.byteLength);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const out = new Int8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = (binary.charCodeAt(i) << 24) >> 24;
  return out;
}

// Reference entry for one catalogue image (already decoded to RGBA).
export function referenceEntries(code, img) {
  const portrait = img.width > img.height ? rotate90(img) : img;
  return [{code, d: quantize(describe(portrait))}];
}

/* ---------- matcher ---------- */

// "VEN-002-P" → "VEN-002", "OGN-066a" → "OGN-066"; basic runes share one family across sets.
export function familyKey(code) {
  const upper = String(code).toUpperCase();
  const rune = upper.match(/^[A-Z0-9]+-(R\d+)/);
  if (rune) return 'RUNE-' + rune[1];
  return upper.match(/^[A-Z0-9]+-[A-Z]*\d+/)?.[0] || upper;
}

export class Matcher {
  constructor(entries, groups = null) {
    const usable = entries.filter(entry => entry.d.length === DIM);
    this.n = usable.length;
    this.codes = usable.map(entry => entry.code);
    this.matrix = new Int8Array(this.n * DIM);
    this.norms = new Float32Array(this.n);
    usable.forEach((entry, row) => {
      this.matrix.set(entry.d, row * DIM);
      let norm = 0;
      for (let i = 0; i < DIM; i++) norm += entry.d[i] * entry.d[i];
      this.norms[row] = Math.sqrt(norm) || 1;
    });
    this.groups = groups ? new Map(Object.entries(groups).map(([code, list]) => [code, new Set(list)]))
      : new Map();
    // Printings of the same card (promo stamps, alt arts) and basic runes across sets look
    // almost the same, so they are offered as one-tap alternatives instead of competing.
    this.families = new Map();
    for (const code of new Set(this.codes)) {
      const key = familyKey(code);
      if (!this.families.has(key)) this.families.set(key, []);
      this.families.get(key).push(code);
    }
  }

  score(query, row) {
    const m = this.matrix, base = row * DIM;
    let dot = 0;
    for (let i = 0; i < DIM; i++) dot += query[i] * m[base + i];
    return dot / this.norms[row];
  }

  // Cards whose printed images are nearly identical (promo stamps, reprints).
  // Luminance-only prefilter, exact check on the survivors. Run once when building the index.
  computeGroups(threshold = 0.95) {
    const groups = {};
    const unit = row => {
      const v = new Float32Array(DIM);
      for (let i = 0; i < DIM; i++) v[i] = this.matrix[row * DIM + i] / this.norms[row];
      return v;
    };
    const luma = [];
    for (let row = 0; row < this.n; row++) {
      const v = unit(row).subarray(0, CELLS);
      let norm = 0;
      for (let i = 0; i < CELLS; i++) norm += v[i] * v[i];
      norm = Math.sqrt(norm) || 1;
      luma.push(v.map(x => x / norm));
    }
    for (let a = 0; a < this.n; a++) {
      const va = luma[a];
      for (let b = a + 1; b < this.n; b++) {
        if (this.codes[a] === this.codes[b]) continue;
        const vb = luma[b];
        let dot = 0;
        for (let i = 0; i < CELLS; i++) dot += va[i] * vb[i];
        if (dot < threshold - 0.03 || this.score(unit(a), b) < threshold) continue;
        (groups[this.codes[a]] ||= []).push(this.codes[b]);
        (groups[this.codes[b]] ||= []).push(this.codes[a]);
      }
    }
    this.groups = new Map(Object.entries(groups).map(([code, list]) => [code, new Set(list)]));
    return groups;
  }

  // Best rows for each query vector; returns [{code, score}] sorted, one per code.
  rank(queries, rows = null, limit = 12) {
    const best = new Map();
    const candidates = rows || Array.from({length: this.n}, (_, i) => i);
    for (const query of queries) {
      for (const row of candidates) {
        const s = this.score(query, row);
        const code = this.codes[row];
        const previous = best.get(code);
        if (!previous || s > previous.score) best.set(code, {code, score: s, row, query});
      }
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  rowsFor(codes) {
    const wanted = new Set(codes);
    const rows = [];
    for (let row = 0; row < this.n; row++) if (wanted.has(this.codes[row])) rows.push(row);
    return rows;
  }

  // Decide: top match, its look-alike variants and the margin to the nearest different card.
  decide(ranked) {
    if (!ranked.length) return null;
    const top = ranked[0];
    const family = familyKey(top.code);
    const related = new Set([...(this.groups.get(top.code) || []), ...(this.families.get(family) || [])]);
    related.delete(top.code);
    const rival = ranked.find(entry => entry.code !== top.code && !related.has(entry.code));
    // Offer the related printings that came close; they are one tap away in the scan list.
    const close = ranked.filter(entry => related.has(entry.code) && entry.score >= top.score - 0.1).map(entry => entry.code);
    // A small family (base + promo, alt art) is always offered: those printings are near-identical.
    const smallFamily = (this.families.get(family) || []).length <= 4 ? [...related] : [];
    const variants = [...new Set([...close, ...smallFamily])].slice(0, 6);
    // Related printings that scored almost the same: the picture alone cannot tell them apart.
    const closeVariants = ranked.filter(entry => related.has(entry.code) && entry.score >= top.score - 0.05).map(entry => entry.code);
    return {
      code: top.code, score: top.score, margin: top.score - (rival?.score ?? 0),
      rival: rival?.code ?? null, variants, closeVariants, query: top.query, row: top.row,
      candidates: ranked.slice(0, 8).map(entry => ({code: entry.code, score: entry.score})),
    };
  }
}

/* ---------- single-card (guide frame) search ---------- */

// Real cards (in sleeves, held a little away) often fill only 70-80% of the guide.
const COARSE = [[0.72, 0], [0.82, 0], [0.92, 0], [1.02, 0], [1.12, 0], [0.82, 180], [0.97, 180]];
const FINE_STEPS = [0.94, 1, 1.06];
const FINE_SHIFTS = [-0.05, 0, 0.05];

// `img` holds the guide region plus margin; `guide` is the card rectangle inside it.
export function matchGuide(matcher, img, guide) {
  const cx = guide.x + guide.w / 2, cy = guide.y + guide.h / 2;
  const rect = (scale, dx, dy) => {
    const w = guide.w * scale, h = guide.h * scale;
    return [cx + dx * guide.w - w / 2, cy + dy * guide.h - h / 2, w, h];
  };
  const coarse = COARSE.map(([s, rot]) => ({s, rot, q: describe(img, ...rect(s, 0, 0), rot)}));
  const shortlist = matcher.rank(coarse.map(c => c.q), null, 10);
  if (!shortlist.length) return null;
  // Refine around the scale that matched best.
  const best = coarse.find(c => c.q === shortlist[0].query) || coarse[2];
  const rows = matcher.rowsFor(shortlist.map(entry => entry.code));
  const fine = [];
  for (const rot of [0, 180]) {
    for (const step of FINE_STEPS) for (const dx of FINE_SHIFTS) for (const dy of FINE_SHIFTS) {
      fine.push(describe(img, ...rect(best.s * step, dx, dy), rot));
    }
  }
  const ranked = matcher.rank(fine, rows, 10);
  // Merge coarse scores of cards outside the refined set so the margin stays honest.
  const merged = new Map(shortlist.map(entry => [entry.code, entry]));
  for (const entry of ranked) merged.set(entry.code, entry);
  const decision = matcher.decide([...merged.values()].sort((a, b) => b.score - a.score));
  if (decision) decision.scale = best.s;
  return decision;
}

// Is there a card in the frame at all? Dark or flat (empty mat) frames say no.
export function presence(img, guide) {
  const n = 24, m = 32;
  const lum = new Float32Array(n * m);
  const px = [0, 0, 0];
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < n; x++) {
      sample(img, guide.x + (x + 0.5) / n * guide.w, guide.y + (y + 0.5) / m * guide.h, px);
      lum[y * n + x] = (px[0] + px[1] + px[2]) / 3;
    }
  }
  let mean = 0;
  for (const v of lum) mean += v;
  mean /= lum.length;
  let variance = 0, edges = 0;
  for (let i = 0; i < lum.length; i++) {
    variance += (lum[i] - mean) ** 2;
    if (i % n) edges += Math.abs(lum[i] - lum[i - 1]);
    if (i >= n) edges += Math.abs(lum[i] - lum[i - n]);
  }
  const std = Math.sqrt(variance / lum.length);
  edges /= lum.length * 2;
  return {mean, std, edges, present: mean >= 28 && std >= 16 && edges >= 5};
}

/* ---------- foil estimate (experimental) ---------- */
// Foil prints shimmer: colour changes between frames while the card stays put, and the
// colour channels drift from the reference more than the brightness does.
export function foilSignal(matcher, row, queries) {
  if (!queries.length) return 0;
  const ref = new Float32Array(DIM);
  for (let i = 0; i < DIM; i++) ref[i] = matcher.matrix[row * DIM + i] / matcher.norms[row];
  let chromaResidual = 0, lumaResidual = 0;
  for (const q of queries) {
    for (let i = 0; i < CELLS; i++) lumaResidual += (q[i] - ref[i]) ** 2;
    for (let i = CELLS; i < 3 * CELLS; i++) chromaResidual += (q[i] - ref[i]) ** 2;
  }
  let temporal = 0;
  if (queries.length > 1) {
    for (let i = CELLS; i < 3 * CELLS; i++) {
      let mean = 0;
      for (const q of queries) mean += q[i];
      mean /= queries.length;
      for (const q of queries) temporal += (q[i] - mean) ** 2;
    }
    temporal /= queries.length;
  }
  const ratio = chromaResidual / (2 * lumaResidual + 1e-6); // two chroma channels vs one luma
  return Math.min(1, Math.max(0, (ratio - 0.9) * 0.8 + temporal * 40));
}

/* ---------- scan session state machine ---------- */
// Cosine similarity of two descriptors (scanner frames, not catalogue rows).
export function similarity(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// Emits a card after it is seen confidently in `confirmFrames` consecutive frames, then
// stays locked on it until the picture in the guide changes:
// - the guide is empty for `releaseFrames` frames (card taken out, too dark), or
// - for `changeFrames` frames the guide shows something that no longer looks like the locked
//   card (hand, playmat, the next card), or a different card is recognised confidently.
// The lock remembers what the card looked like in the camera (`ref`), so a blurred or weak
// frame of the same card still holds it and the same card is not read twice. After an undo
// or a text-based read the code is unknown (`hold`), and only the picture decides.
// With `manual: true` nothing releases the lock but `advance()` (the "Next card" button).
export class ScanTracker {
  constructor({threshold = 0.6, margin = 0.07, confirmFrames = 2, releaseFrames = 2, changeFrames = 3,
    keepSim = 0.5, releaseSim = 0.3, manual = false} = {}) {
    Object.assign(this, {threshold, margin, confirmFrames, releaseFrames, changeFrames, keepSim, releaseSim, manual});
    this.candidate = null;
    this.streak = 0;
    this.locked = null;
    this.anyCard = false;
    this.waiting = false;
    this.ref = null;
    this.last = null;
    this.absent = 0;
    this.changed = 0;
    this.queries = [];
  }

  release() {
    this.locked = null;
    this.anyCard = false;
    this.waiting = false;
    this.ref = null;
    this.absent = 0;
    this.changed = 0;
  }

  // Manual mode: the user asked for the next card. Whatever is in the guide now is read.
  advance() {
    this.release();
    this.candidate = null; this.streak = 0; this.queries = [];
  }

  #lock(code, ref, anyCard) {
    this.locked = code;
    this.anyCard = anyCard;
    this.waiting = this.manual;
    this.ref = ref || null;
    this.absent = 0;
    this.changed = 0;
    this.candidate = null;
    this.streak = 0;
    this.queries = [];
  }

  // Lock on the card in the guide without a confident code (undo, text read). `ref` is how
  // that card looks in the camera; by default the current lock's or the last frame's.
  hold(code = this.locked || '*', ref = this.ref || this.last) {
    this.#lock(code, ref, true);
  }

  #confident(decision) {
    return Boolean(decision) && decision.score >= this.threshold && decision.margin >= this.margin;
  }

  // One frame while locked. `present` is false when the guide is empty (no card, too dark).
  // Returns true when the lock still holds.
  #stillLocked(decision, present) {
    if (this.waiting) return true;
    if (!present) {
      this.changed = 0;
      if (++this.absent >= this.releaseFrames) this.release();
      return Boolean(this.locked);
    }
    this.absent = 0;
    if (!decision) return true;
    const confident = this.#confident(decision);
    const same = !this.anyCard && confident
      && (decision.code === this.locked || (decision.variants || []).includes(this.locked));
    const sim = similarity(decision.query, this.ref);
    if (same || (sim != null && sim >= this.keepSim)) {
      this.changed = 0;
      if (same && decision.query) this.ref = decision.query; // follow slow lighting/position changes
      return true;
    }
    const other = !this.anyCard && confident;   // a different card, recognised clearly
    const gone = sim != null && sim < this.releaseSim; // the picture no longer shows the locked card
    if (!other && !gone) return true;           // unsure frame (motion blur): neither way
    if (++this.changed < this.changeFrames) return true;
    this.release();
    return false;
  }

  // While the confirmation is on screen only follow the lock (nothing is emitted), so a
  // card swapped in during the pause still counts afterwards.
  observe(decision, present = decision != null) {
    if (decision?.query) this.last = decision.query;
    if (this.locked) this.#stillLocked(decision, present);
  }

  push(decision, present = decision != null) {
    if (decision?.query) this.last = decision.query;
    if (this.locked) {
      if (this.#stillLocked(decision, present)) return {state: 'locked', code: this.locked, waiting: this.waiting};
      if (!present) return {state: 'idle'};
    }
    if (!this.#confident(decision)) {
      this.candidate = null; this.streak = 0; this.queries = [];
      return {state: decision && decision.score >= this.threshold - 0.12 ? 'seeking' : 'idle', decision};
    }
    if (this.candidate === decision.code) this.streak++;
    else { this.candidate = decision.code; this.streak = 1; this.queries = []; }
    this.queries.push(decision.query);
    if (this.streak >= this.confirmFrames) {
      const queries = this.queries;
      this.#lock(decision.code, decision.query, false);
      return {state: 'accepted', decision, queries};
    }
    return {state: 'confirming', decision};
  }
}
