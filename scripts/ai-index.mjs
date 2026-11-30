// Experimental AI engine: fingerprints every card with DINOv2-small (the same model the phone
// runs), then calibrates the acceptance threshold on simulated phone photos and compares the
// AI engine with the classic one. Runs in the GitHub Action after the build; optional.
import {readFile, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {pipeline, RawImage} from '@huggingface/transformers';
import {AI_MODEL, AiIndex, embed} from '../public/scan/ai.js';
import {DIM, Matcher, matchGuide} from '../public/scan/core.js';
import {simulateFrame} from './simulate.mjs';

const CACHE = process.env.IMAGE_CACHE || '.cache/images';
const N = Number(process.env.AI_SELFTEST_N || 300);
const QUANT = 400;
const log = (...a) => console.log('[ai]', ...a);
let seed = 777;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const between = (a, b) => a + (b - a) * rand();

const catalog = JSON.parse(await readFile('_site/data/catalog.json', 'utf8'));
const t0 = performance.now();
const extractor = await pipeline('image-feature-extraction', AI_MODEL, {dtype: 'q8'});
const run = img => embed(extractor, RawImage, img);

const cachePath = card => `${CACHE}/${card.code.replace(/[^\w-]/g, '_')}-${createHash('sha1').update(card.image).digest('hex').slice(0, 10)}`;
async function cardPixels(bytes) {
  const m = await sharp(bytes).metadata();
  let img = sharp(bytes).flatten({background: '#000'});
  if (m.width > m.height) img = img.rotate(90);
  const {data} = await img.resize(160, 224, {fit: 'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject: true});
  return {data: new Uint8ClampedArray(data), width: 160, height: 224};
}

const codes = [], vectors = [];
for (const card of catalog.cards) {
  const path = cachePath(card);
  if (!existsSync(path)) continue;
  const v = await run(await cardPixels(await readFile(path)));
  codes.push(card.code);
  vectors.push(Int8Array.from(v, x => Math.max(-127, Math.min(127, Math.round(x * QUANT)))));
  if (codes.length % 200 === 0) log(`embedded ${codes.length}/${catalog.cards.length}`);
}
const dim = vectors[0].length;
const bin = new Int8Array(codes.length * dim);
vectors.forEach((v, i) => bin.set(v, i * dim));
log(`index: ${codes.length} cards × ${dim} in ${((performance.now() - t0) / 1000).toFixed(0)} s`);

// Calibrate on simulated photos and compare with the classic engine.
const meta = {model: AI_MODEL, dim, quant: QUANT, codes, threshold: 0.6, margin: 0.03};
const index = new AiIndex(meta, bin.buffer);
const classicMeta = JSON.parse(await readFile('_site/data/index.json', 'utf8'));
const classicBin = await readFile('_site/data/index.bin');
const matcher = new Matcher(classicMeta.codes.map((code, i) => ({code, d: new Int8Array(classicBin.buffer, classicBin.byteOffset + i * DIM, DIM)})), classicMeta.groups);
const byCode = new Map(catalog.cards.map(card => [card.code, card]));

const pool = [...codes], sample = [];
while (sample.length < Math.min(N, pool.length)) sample.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
const results = [];
let classicRight = 0, aiMs = 0;
for (const code of sample) {
  const bytes = await readFile(cachePath(byCode.get(code)));
  const m = await sharp(bytes).metadata();
  const frame = await simulateFrame(bytes, m.width > m.height, between);
  const classic = matchGuide(matcher, frame.img, frame.guide);
  classicRight += classic && (classic.code === code || classic.variants.includes(code));
  const t = performance.now();
  const ranked = index.rank(await run(frame.guideImage), 10).map(entry => ({...entry, query: null, row: 0}));
  aiMs += performance.now() - t;
  const decision = matcher.decide(ranked);
  results.push({right: decision.code === code || decision.variants.includes(code), score: decision.score, margin: decision.margin});
}
// Lowest threshold that would not have accepted any wrong card (with a small safety step).
const wrong = results.filter(r => !r.right);
let threshold = 0.5;
for (const candidate of [...new Set(results.map(r => Math.round(r.score * 100) / 100))].sort((a, b) => a - b)) {
  if (!wrong.some(r => r.score >= candidate && r.margin >= meta.margin)) { threshold = candidate + 0.01; break; }
}
meta.threshold = Number(threshold.toFixed(2));
const right = results.filter(r => r.right).length;
const accepted = results.filter(r => r.score >= meta.threshold && r.margin >= meta.margin);
log(`selftest ${results.length} simulated photos · AI top-1 ${(100 * right / results.length).toFixed(1)}% vs classic ${(100 * classicRight / results.length).toFixed(1)}%`);
log(`calibrated threshold ${meta.threshold} / margin ${meta.margin} · accepted on one frame ${(100 * accepted.length / results.length).toFixed(1)}% · wrong accepted ${accepted.filter(r => !r.right).length} · avg ${(aiMs / results.length).toFixed(0)} ms (server CPU)`);

await writeFile('_site/data/ai-index.bin', bin);
await writeFile('_site/data/ai-index.json', JSON.stringify(meta));
log('wrote data/ai-index.json + ai-index.bin');
