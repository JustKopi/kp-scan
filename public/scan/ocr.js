// On-demand text recognition (Tesseract.js, ~10 MB once, then cached) for the collector line
// printed at the bottom of every card, e.g. "VEN • 002/166 • EN".
const SOURCES = ['https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js'];

let ready;
let failedAt = 0;
// Resolves with a plain wrapper object (never a thenable).
export function loadOcr() {
  if (!ready && Date.now() - failedAt < 60000) return Promise.reject(new Error('ocr unavailable'));
  ready ||= (async () => {
    if (!globalThis.Tesseract) {
      await new Promise((resolve, reject) => {
        const script = Object.assign(document.createElement('script'), {src: SOURCES[0], async: true});
        script.onload = resolve; script.onerror = reject;
        document.head.append(script);
      });
    }
    const worker = await globalThis.Tesseract.createWorker('eng');
    return {worker};
  })().catch(error => { ready = null; failedAt = Date.now(); throw error; });
  return ready;
}

// A horizontal strip of the card (fractions of the card height), enlarged and contrast-boosted.
// `card` is the card rectangle in video pixels.
export function cardStrip(video, card, from, to) {
  const y0 = Math.max(0, card.y + card.h * from), y1 = Math.min(video.videoHeight, card.y + card.h * to);
  const x0 = Math.max(0, card.x - card.w * 0.02), x1 = Math.min(video.videoWidth, card.x + card.w * 1.02);
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = Math.max(40, Math.round((y1 - y0) / (x1 - x0) * 1200));
  const context = canvas.getContext('2d');
  context.filter = 'grayscale(1) contrast(1.8)';
  context.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
  return canvas;
}
export const collectorStrip = (video, card) => cardStrip(video, card, 0.9, 1.03);
// Name and type line: under the art on units/spells/gear (about 52-68% of the height).
export const nameStrip = (video, card) => cardStrip(video, card, 0.5, 0.7);

const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-•· ';
export async function readText(canvas, {kind = 'code'} = {}) {
  const {worker} = await loadOcr();
  await worker.setParameters({
    tessedit_pageseg_mode: kind === 'code' ? '6' : '11',
    tessedit_char_whitelist: kind === 'code' ? CODE_CHARS : '',
  });
  const {data} = await worker.recognize(canvas);
  return data.text || '';
}
