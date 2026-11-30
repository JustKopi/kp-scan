// Offline accuracy check of the recogniser on synthetic photos (see synth/gen.py).
import sharp from 'sharp';
import {readFileSync, readdirSync} from 'node:fs';
import * as core from '../public/scan/core.js';
const SYN = process.argv[2] || '/home/claude/synth';
const MARGIN = 0.12, CROP_W = 150;
const rgba = async (input, opts = {}) => {
  const {data, info} = await sharp(input, opts.sharp).ensureAlpha().resize(opts.w, opts.h, {fit: 'fill'}).raw().toBuffer({resolveWithObject: true});
  return {data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height};
};
const entries = [];
for (const f of readdirSync(SYN + '/cards')) {
  const meta = await sharp(SYN + '/cards/' + f).metadata();
  const portrait = meta.width < meta.height;
  const img = await rgba(SYN + '/cards/' + f, portrait ? {w: 120, h: 168} : {w: 168, h: 120});
  entries.push(...core.referenceEntries(f.replace('.webp', ''), img));
}
const matcher = new core.Matcher(entries);
let t = performance.now();
const groups = matcher.computeGroups();
console.log('groups', Object.keys(groups).length, (performance.now() - t).toFixed(0) + 'ms', JSON.stringify(groups).slice(0, 200));
const {labels, guide} = JSON.parse(readFileSync(SYN + '/photos/labels.json'));
const rx = guide.x - guide.w * MARGIN, ry = guide.y - guide.h * MARGIN, rw = guide.w * (1 + 2 * MARGIN), rh = guide.h * (1 + 2 * MARGIN);
const cropH = Math.round(CROP_W * rh / rw), k = CROP_W / rw;
const g = {x: guide.w * MARGIN * k, y: guide.h * MARGIN * k, w: guide.w * k, h: guide.h * k};
let correct = 0, accepted = 0, wrongAccepted = 0, ms = 0;
const TH = Number(process.argv[3] || 0.6), MG = Number(process.argv[4] || 0.07);
const rows = [];
for (const label of labels) {
  const img = await rgba(await sharp(SYN + '/photos/' + label.file).extract({left: Math.round(rx), top: Math.round(ry), width: Math.round(rw), height: Math.round(rh)}).toBuffer(), {w: CROP_W, h: cropH});
  t = performance.now();
  const d = core.matchGuide(matcher, img, g);
  ms += performance.now() - t;
  const ok = d.code === label.code || d.variants.includes(label.code);
  const acc = d.score >= TH && d.margin >= MG;
  correct += ok; accepted += acc; wrongAccepted += acc && !ok;
  const foil = core.foilSignal(matcher, d.row, [d.query]);
  rows.push({ok, score: d.score, margin: d.margin, foil, isFoil: label.foil});
  if (!ok) console.log('miss', label.file, label.code, '->', d.code, d.score.toFixed(3), d.margin.toFixed(3));
}
const q = (arr, p) => arr.sort((a, b) => a - b)[Math.floor(p * (arr.length - 1))]?.toFixed(3);
console.log({n: labels.length, top1: correct, accepted, wrongAccepted, avgMs: (ms / labels.length).toFixed(1)});
console.log('score ok p5/p50', q(rows.filter(r => r.ok).map(r => r.score), .05), q(rows.filter(r => r.ok).map(r => r.score), .5),
  'margin ok p5/p50', q(rows.filter(r => r.ok).map(r => r.margin), .05), q(rows.filter(r => r.ok).map(r => r.margin), .5));
console.log('foil signal foil p10/p50', q(rows.filter(r => r.isFoil).map(r => r.foil), .1), q(rows.filter(r => r.isFoil).map(r => r.foil), .5),
  'normal p50/p90', q(rows.filter(r => !r.isFoil).map(r => r.foil), .5), q(rows.filter(r => !r.isFoil).map(r => r.foil), .9));
for (const th of [0.05, 0.1, 0.15, 0.25]) {
  const f = rows.filter(r => r.ok && r.isFoil), n = rows.filter(r => r.ok && !r.isFoil);
  console.log('foil th', th, 'foil detected', (f.filter(r => r.foil > th).length / f.length).toFixed(2), 'normal false', (n.filter(r => r.foil > th).length / n.length).toFixed(3));
}
