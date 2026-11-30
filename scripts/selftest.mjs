// Recognition self-test on the REAL card images (runs in the GitHub Action after the build).
// Each sampled card is turned into a simulated phone-camera frame (tilt, offset, lighting,
// colour cast, blur, glare, noise, JPEG) and run through the same matcher as the scanner.
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {DIM, Matcher, matchGuide} from '../public/scan/core.js';
import {pickByText, textCanDecide} from '../public/scan/ocr-match.js';
import {simulateFrame} from './simulate.mjs';
import Tesseract from 'tesseract.js';
import {createRequire} from 'node:module';
import {detectInGuide, recognise} from '../public/scan/multi.js';

// Edge detection engine (OpenCV). The module object is thenable: never resolve a promise with it.
let cv = null;
try {
  const mod = createRequire(import.meta.url)('@techstark/opencv-js');
  // Emscripten installs process-wide handlers that abort on any unhandled rejection.
  process.removeAllListeners('uncaughtException'); process.removeAllListeners('unhandledRejection');
  cv = (await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), 60000);
    const ready = () => { clearTimeout(timer); resolve({cv: mod}); };
    if (mod.Mat) ready(); else mod.onRuntimeInitialized = ready;
  })).cv;
} catch (error) { console.log('[selftest] OpenCV not available:', error.message); }
const edgeStats = {found: 0, right: 0, combinedRight: 0, combinedAccepted: 0, combinedWrong: 0, ms: 0};

const N = Number(process.env.SELFTEST_N || 400);
const CACHE = process.env.IMAGE_CACHE || '.cache/images';
const THRESHOLD = 0.55, MARGIN = 0.05;
let seed = 12345;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const between = (a, b) => a + (b - a) * rand();

const meta = JSON.parse(await readFile('_site/data/index.json', 'utf8'));
const bin = await readFile('_site/data/index.bin');
const catalog = JSON.parse(await readFile('_site/data/catalog.json', 'utf8'));
const byCode = new Map(catalog.cards.map(card => [card.code, card]));
const matcher = new Matcher(meta.codes.map((code, i) => ({code, d: new Int8Array(bin.buffer, bin.byteOffset + i * DIM, DIM)})), meta.groups);

// Text tie-break: the collector line ("VEN • 002/166 • EN") as a ~1080p phone camera would see it.
let ocr = null;
if (!process.env.SKIP_OCR) try { ocr = await Tesseract.createWorker('eng'); } catch (error) { console.log('[selftest] OCR not available:', error.message); }
if (ocr) await ocr.setParameters({tessedit_pageseg_mode: '6', tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-•· '});
async function stripText(bytes, landscape) {
  let img = sharp(bytes).flatten({background: '#000'});
  if (landscape) img = img.rotate(90);
  const card = await img.resize(800).rotate(between(-1.5, 1.5), {background: '#000'})
    .modulate({brightness: between(0.7, 1.15)}).blur(between(0.3, 0.9)).jpeg({quality: 75}).toBuffer();
  const m = await sharp(card).metadata();
  const top = Math.round(m.height * between(0.885, 0.905)), height = Math.round(m.height * 0.12);
  const strip = await sharp(card).extract({left: 0, top, width: m.width, height: Math.min(height, m.height - top)})
    .resize(1200).greyscale().linear(1.8, -100).png().toBuffer();
  const t0 = performance.now();
  const {data} = await ocr.recognize(strip);
  return {text: data.text || '', ms: performance.now() - t0};
}
const ocrStats = {ambiguous: 0, picked: 0, pickedRight: 0, pickedWrong: 0, rightBefore: 0, rightAfter: 0, ms: 0, runs: 0};
const ocrSamples = [];

const codes = [...meta.codes];
const sample = [];
while (sample.length < Math.min(N, codes.length)) sample.push(codes.splice(Math.floor(rand() * codes.length), 1)[0]);
let ok = 0, accepted = 0, wrongAccepted = 0, missing = 0, ms = 0;
const confusions = [];
for (const code of sample) {
  const card = byCode.get(code);
  const path = `${CACHE}/${code.replace(/[^\w-]/g, '_')}-${createHash('sha1').update(card.image).digest('hex').slice(0, 10)}`;
  if (!existsSync(path)) { missing++; continue; }
  const bytes = await readFile(path);
  const m = await sharp(bytes).metadata();
  const {img, guide} = await simulateFrame(bytes, m.width > m.height, between);
  const t = performance.now();
  const d = matchGuide(matcher, img, guide);
  ms += performance.now() - t;
  const right = d.code === code || d.variants.includes(code);
  if (cv) {
    // Same choice as the scanner: the straightened card when it is confident, else the better score.
    const te = performance.now();
    const edgeCard = detectInGuide(cv, img, guide);
    const edge = edgeCard ? recognise(matcher, [edgeCard])[0].decision : null;
    edgeStats.ms += performance.now() - te;
    const isRight = x => x && (x.code === code || x.variants.includes(code));
    if (edge) { edgeStats.found++; edgeStats.right += isRight(edge); }
    const best = edge && ((edge.score >= THRESHOLD && edge.margin >= MARGIN) || edge.score > d.score) ? edge : d;
    const accBest = best.score >= THRESHOLD && best.margin >= MARGIN;
    edgeStats.combinedRight += isRight(best); edgeStats.combinedAccepted += accBest; edgeStats.combinedWrong += accBest && !isRight(best);
  }
  const acc = d.score >= THRESHOLD && d.margin >= MARGIN;
  ok += right; accepted += acc; wrongAccepted += acc && !right;
  if (!right) confusions.push(`${code} → ${d.code} (${d.score.toFixed(2)}/${d.margin.toFixed(2)})${acc ? ' ACCEPTED' : ''}`);
  if (ocr && textCanDecide(d)) {
    ocrStats.ambiguous++;
    const {text, ms: took} = await stripText(bytes, m.width > m.height);
    ocrStats.ms += took; ocrStats.runs++;
    if (ocrSamples.length < 10) ocrSamples.push(`${code}: "${text.replace(/\s+/g, ' ').trim()}"`);
    const pool = [...new Set([...d.candidates.map(c => c.code), ...d.variants])];
    const picked = pickByText(text, pool.map(c => ({code: c, name: byCode.get(c)?.name || ''})));
    const finalCode = picked?.code || d.code;
    ocrStats.rightBefore += d.code === code;
    ocrStats.rightAfter += finalCode === code;
    if (picked) { ocrStats.picked++; if (picked.code === code) ocrStats.pickedRight++; else ocrStats.pickedWrong++; }
  }
}
const n = sample.length - missing;
console.log(`[selftest] ${n} simulated photos of real cards`);
console.log(`[selftest] top-1 correct: ${ok} (${(100 * ok / n).toFixed(1)}%) · accepted on a single frame: ${accepted} (${(100 * accepted / n).toFixed(1)}%) · wrongly accepted: ${wrongAccepted} · avg ${(ms / n).toFixed(1)} ms`);
if (cv) console.log(`[selftest] edge engine: outline found ${edgeStats.found}/${n}, right when found ${edgeStats.right} · combined top-1 ${(100 * edgeStats.combinedRight / n).toFixed(1)}% (classic alone ${(100 * ok / n).toFixed(1)}%) · accepted ${(100 * edgeStats.combinedAccepted / n).toFixed(1)}% · wrongly accepted ${edgeStats.combinedWrong} · +${(edgeStats.ms / n).toFixed(1)} ms`);
console.log('[selftest] confusions:\n  ' + confusions.slice(0, 40).join('\n  '));
console.log(`[selftest] text tie-break: ran on ${ocrStats.ambiguous} of ${n} scans · text decided ${ocrStats.picked} (right ${ocrStats.pickedRight}, wrong ${ocrStats.pickedWrong}) · exact card right before ${ocrStats.rightBefore} → after ${ocrStats.rightAfter} · avg ${(ocrStats.ms / Math.max(1, ocrStats.runs)).toFixed(0)} ms (Node, server CPU)`);
console.log('[selftest] sample OCR text:\n  ' + ocrSamples.join('\n  '));
await ocr?.terminate();
