// Loads the prebuilt recognition index (data/index.json + data/index.bin), made by
// scripts/build.mjs from the real card images on every GitHub Pages build.
import {DESCRIPTOR_VERSION, DIM, Matcher} from './core.js';
import {dataUrl} from '../store.js';

export async function loadIndex({onProgress = () => {}} = {}) {
  const meta = await (await fetch(dataUrl('index.json'), {cache: 'no-cache'})).json();
  if (meta.descriptorVersion !== DESCRIPTOR_VERSION || meta.dim !== DIM) throw new Error('index version');
  const response = await fetch(dataUrl('index.bin?v=' + meta.version));
  if (!response.ok) throw new Error('index');
  // Stream with progress: the file is a few MB.
  const total = meta.codes.length * DIM; // decompressed bytes
  const reader = response.body.getReader();
  const buffer = new Int8Array(meta.codes.length * DIM);
  let offset = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    buffer.set(new Int8Array(value.buffer, value.byteOffset, Math.min(value.length, buffer.length - offset)), offset);
    offset += value.length;
    onProgress(Math.min(1, offset / total));
  }
  const entries = meta.codes.map((code, i) => ({code, d: buffer.subarray(i * DIM, (i + 1) * DIM)}));
  return {matcher: new Matcher(entries, meta.groups), failed: meta.failed || [], builtAt: meta.builtAt};
}
