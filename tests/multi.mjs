import sharp from 'sharp';
import {readFileSync, readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import * as core from '../public/scan/core.js';
import {detectCards, recognise} from '../public/scan/multi.js';
const require = createRequire(import.meta.url);
let cv = require('@techstark/opencv-js');
if (cv instanceof Promise) cv = await cv; else if (!cv.Mat) await new Promise(r => cv.onRuntimeInitialized = r);
const SYN = '/home/claude/synth';
const rgba = async (input, w, h) => {
  const {data, info} = await sharp(input).ensureAlpha().resize(w, h, {fit: w && h ? 'fill' : 'inside'}).raw().toBuffer({resolveWithObject: true});
  return {data: new Uint8ClampedArray(data), width: info.width, height: info.height};
};
const entries = [];
for (const f of readdirSync(SYN + '/cards')) {
  const m = await sharp(SYN + '/cards/' + f).metadata();
  entries.push(...core.referenceEntries(f.replace('.webp', ''), await rgba(SYN + '/cards/' + f, m.width < m.height ? 120 : 168, m.width < m.height ? 168 : 120)));
}
const matcher = new core.Matcher(entries); matcher.computeGroups();
let total = 0, detected = 0, right = 0, confidentWrong = 0, extra = 0;
for (const label of JSON.parse(readFileSync(SYN + '/multi/labels.json'))) {
  const img = await rgba(SYN + '/multi/' + label.file, 1280, undefined);
  const scale = img.width / 1600;
  const t = performance.now();
  const results = recognise(matcher, detectCards(cv, img));
  const ms = performance.now() - t;
  total += label.items.length;
  for (const r of results) {
    const c = r.corners.reduce((s, p) => ({x: s.x + p.x / 4 / scale, y: s.y + p.y / 4 / scale}), {x: 0, y: 0});
    const item = label.items.find(i => Math.hypot(i.center[0] - c.x, i.center[1] - c.y) < 60);
    if (!item) { extra++; continue; }
    detected++;
    const d = r.decision, ok = d.code === item.code || d.variants.includes(item.code);
    right += ok;
    if (!ok && d.score >= 0.55 && d.margin >= 0.05) confidentWrong++;
    if (!ok) console.log(label.file, 'want', item.code, 'got', d.code, d.score.toFixed(2), d.margin.toFixed(2));
  }
  console.log(label.file, label.items.length, 'cards,', results.length, 'boxes', ms.toFixed(0) + 'ms');
}
console.log({total, detected, right, confidentWrong, extra});
