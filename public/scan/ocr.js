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
    await worker.setParameters({
      tessedit_pageseg_mode: '6', // a uniform block of text
      tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/-•· ',
    });
    return {worker};
  })().catch(error => { ready = null; failedAt = Date.now(); throw error; });
  return ready;
}

// The bottom strip of the card in the guide frame, enlarged and contrast-boosted.
export function collectorStrip(video, guide) {
  const y0 = guide.y + guide.h * 0.9, y1 = Math.min(video.videoHeight, guide.y + guide.h * 1.03);
  const x0 = Math.max(0, guide.x - guide.w * 0.02), x1 = Math.min(video.videoWidth, guide.x + guide.w * 1.02);
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = Math.max(40, Math.round((y1 - y0) / (x1 - x0) * 1200));
  const context = canvas.getContext('2d');
  context.filter = 'grayscale(1) contrast(1.8)';
  context.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function readText(canvas) {
  const {worker} = await loadOcr();
  const {data} = await worker.recognize(canvas);
  return data.text || '';
}
