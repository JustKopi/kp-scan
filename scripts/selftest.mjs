// Recognition self-test on the REAL card images (runs in the GitHub Action after the build).
// Each sampled card is turned into a simulated phone-camera frame (tilt, offset, lighting,
// colour cast, blur, glare, noise, JPEG) and run through the same matcher as the scanner.
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import sharp from 'sharp';
import {DIM, Matcher, matchGuide} from '../public/scan/core.js';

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

const VW = 540, VH = 960, GW = 454, GH = 634, MARGIN_CROP = 0.12, CROP_W = 150;

async function frame(bytes, landscape) {
  const scale = between(0.92, 1.08);
  const w = Math.round(GW * scale), h = Math.round(GH * scale);
  let card = sharp(bytes).flatten({background: '#000'});
  if (landscape) card = card.rotate(between(0, 1) < 0.5 ? 90 : 270);
  card = await card.resize(w, h, {fit: 'fill'})
    .rotate(between(-4, 4), {background: {r: 0, g: 0, b: 0, alpha: 0}})
    .modulate({brightness: between(0.6, 1.2), saturation: between(0.8, 1.15)})
    .tint({r: Math.round(between(225, 255)), g: 240, b: Math.round(between(215, 255))})
    .png().toBuffer();
  const info = await sharp(card).metadata();
  const left = Math.round((VW - info.width) / 2 + between(-0.04, 0.04) * GW);
  const top = Math.round((VH - info.height) / 2 + between(-0.04, 0.04) * GH);
  const gx = Math.round(between(0, VW)), gy = Math.round(between(0, VH)), gr = Math.round(between(40, 120));
  const glare = Buffer.from(`<svg width="${VW}" height="${VH}"><defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="${between(0, 0.55).toFixed(2)}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><circle cx="${gx}" cy="${gy}" r="${gr}" fill="url(#g)"/></svg>`);
  const bg = {r: Math.round(between(30, 170)), g: Math.round(between(30, 150)), b: Math.round(between(30, 140))};
  const composed = await sharp({create: {width: VW, height: VH, channels: 3, background: bg}})
    .composite([{input: card, left: Math.max(-200, left), top: Math.max(-200, top)}, {input: glare}])
    .blur(between(0.3, 1.4)).jpeg({quality: 70}).toBuffer();
  // Same crop the scanner takes around its guide frame.
  const rx = (VW - GW) / 2 - GW * MARGIN_CROP, ry = (VH - GH) / 2 - GH * MARGIN_CROP;
  const rw = GW * (1 + 2 * MARGIN_CROP), rh = GH * (1 + 2 * MARGIN_CROP);
  const x0 = Math.max(0, rx), y0 = Math.max(0, ry), x1 = Math.min(VW, rx + rw), y1 = Math.min(VH, ry + rh);
  const k = CROP_W / (x1 - x0);
  const cropH = Math.round((y1 - y0) * k);
  const {data} = await sharp(composed).extract({left: Math.round(x0), top: Math.round(y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0)})
    .resize(CROP_W, cropH, {fit: 'fill'}).ensureAlpha().raw().toBuffer({resolveWithObject: true});
  return {img: {data: new Uint8ClampedArray(data), width: CROP_W, height: cropH},
    guide: {x: ((VW - GW) / 2 - x0) * k, y: ((VH - GH) / 2 - y0) * k, w: GW * k, h: GH * k}};
}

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
  const {img, guide} = await frame(bytes, m.width > m.height);
  const t = performance.now();
  const d = matchGuide(matcher, img, guide);
  ms += performance.now() - t;
  const right = d.code === code || d.variants.includes(code);
  const acc = d.score >= THRESHOLD && d.margin >= MARGIN;
  ok += right; accepted += acc; wrongAccepted += acc && !right;
  if (!right) confusions.push(`${code} → ${d.code} (${d.score.toFixed(2)}/${d.margin.toFixed(2)})${acc ? ' ACCEPTED' : ''}`);
}
const n = sample.length - missing;
console.log(`[selftest] ${n} simulated photos of real cards`);
console.log(`[selftest] top-1 correct: ${ok} (${(100 * ok / n).toFixed(1)}%) · accepted on a single frame: ${accepted} (${(100 * accepted / n).toFixed(1)}%) · wrongly accepted: ${wrongAccepted} · avg ${(ms / n).toFixed(1)} ms`);
console.log('[selftest] confusions:\n  ' + confusions.slice(0, 40).join('\n  '));
