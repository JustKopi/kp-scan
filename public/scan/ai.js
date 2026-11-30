// Experimental engine 2: a small vision model (DINOv2-small, 8-bit, ~25 MB) turns the card
// into a 384-number "fingerprint", compared with fingerprints of every card made by the
// GitHub Action. Runs fully on the phone (WebAssembly); downloaded once, then cached.
export const AI_MODEL = 'Xenova/dinov2-small';
export const AI_SIZE = 256, AI_CARD_H = 224;
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

// Card pixels (RGBA, any size, portrait) → 256×256 RGB with the card 224 px tall in the middle,
// so the model's 224 centre crop keeps the whole card. Shared with the Node index builder.
export function padCard(img) {
  const out = new Uint8ClampedArray(AI_SIZE * AI_SIZE * 3);
  const h = AI_CARD_H, w = Math.round(h * img.width / img.height);
  const ox = Math.round((AI_SIZE - w) / 2), oy = Math.round((AI_SIZE - h) / 2);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) * img.height / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor((x + 0.5) * img.width / w));
      const s = (sy * img.width + sx) * 4, d = ((oy + y) * AI_SIZE + ox + x) * 3;
      out[d] = img.data[s]; out[d + 1] = img.data[s + 1]; out[d + 2] = img.data[s + 2];
    }
  }
  return out;
}

// CLS token of the last hidden state, L2-normalised.
export async function embed(extractor, RawImage, img) {
  const raw = new RawImage(padCard(img), AI_SIZE, AI_SIZE, 3);
  const output = await extractor(raw);
  const [, , dim] = output.dims;
  const v = new Float32Array(output.data.subarray(0, dim));
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < dim; i++) v[i] /= n;
  return v;
}

export class AiIndex {
  constructor(meta, bin) {
    this.codes = meta.codes; this.dim = meta.dim; this.quant = meta.quant;
    this.threshold = meta.threshold; this.margin = meta.margin;
    this.vectors = new Int8Array(bin);
  }
  rank(vector, limit = 10) {
    const {dim, codes} = this;
    const best = new Map();
    for (let row = 0; row < codes.length; row++) {
      let dot = 0;
      const base = row * dim;
      for (let i = 0; i < dim; i++) dot += this.vectors[base + i] * vector[i];
      const score = dot / this.quant;
      if (!(best.get(codes[row]) >= score)) best.set(codes[row], score);
    }
    return [...best].map(([code, score]) => ({code, score})).sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

let loading = null;
export function loadAi(base = 'data/') {
  loading ||= (async () => {
    const [{pipeline, RawImage, env}, meta, bin] = await Promise.all([
      import(/* webpackIgnore: true */ TRANSFORMERS),
      fetch(base + 'ai-index.json').then(r => { if (!r.ok) throw new Error('ai-index'); return r.json(); }),
      fetch(base + 'ai-index.bin').then(r => { if (!r.ok) throw new Error('ai-index'); return r.arrayBuffer(); }),
    ]);
    env.allowLocalModels = false;
    const extractor = await pipeline('image-feature-extraction', meta.model || AI_MODEL, {dtype: 'q8', device: 'wasm'});
    return {index: new AiIndex(meta, bin), run: img => embed(extractor, RawImage, img)};
  })();
  loading.catch(() => { loading = null; });
  return loading;
}
