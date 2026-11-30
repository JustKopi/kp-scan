// Multi-card detection on a still photo with OpenCV.js (loaded on demand).
import {CARD_ASPECT, describe} from './core.js';

const WARP_W = 168;
const WARP_H = Math.round(WARP_W / CARD_ASPECT);
const CV_SOURCES = [
  'https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js',
  'https://docs.opencv.org/4.10.0/opencv.js',
];

// Note: the OpenCV module object has a `then` method, so it must never be used to resolve a
// promise (that loops forever). The loader resolves with a plain wrapper instead.
let cvPromise;
export function loadOpenCV() {
  if (globalThis.cv?.Mat) return Promise.resolve({cv: globalThis.cv});
  cvPromise ||= (async () => {
    for (const src of CV_SOURCES) {
      try {
        if (!globalThis.cv) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = src; script.async = true;
            script.onload = resolve; script.onerror = reject;
            document.head.append(script);
          });
        }
        await new Promise((resolve, reject) => {
          const started = Date.now();
          (function check() {
            if (globalThis.cv?.Mat) resolve();
            else if (Date.now() - started > 60000) reject(new Error('timeout'));
            else setTimeout(check, 50);
          })();
        });
        return {cv: globalThis.cv};
      } catch { delete globalThis.cv; }
    }
    cvPromise = null;
    throw new Error('opencv');
  })();
  return cvPromise;
}

// Order 4 points clockwise from the top-left one.
function orderPoints(points) {
  const cx = points.reduce((s, p) => s + p.x, 0) / 4, cy = points.reduce((s, p) => s + p.y, 0) / 4;
  const sorted = [...points].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  // atan2 order is clockwise in screen coordinates starting at ~-180°; rotate so index 0 is top-left.
  let start = 0, best = Infinity;
  sorted.forEach((p, i) => { const v = p.x + p.y; if (v < best) { best = v; start = i; } });
  return [0, 1, 2, 3].map(i => sorted[(start + i) % 4]);
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Returns [{corners: [4 points in image coords], image: RGBA portrait crop}].
export function detectCards(cv, imageData) {
  const found = [];
  const mats = [];
  const keep = mat => { mats.push(mat); return mat; };
  try {
    const src = keep(cv.matFromImageData(imageData));
    const gray = keep(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    const minArea = imageData.width * imageData.height * 0.006;
    // Several edge passes: fine edges for clean backgrounds, coarse ones for textured tables.
    for (const [blur, low, high, grow] of [[5, 40, 120, 2], [9, 50, 150, 2], [13, 30, 90, 3]]) {
      const blurred = keep(new cv.Mat());
      cv.GaussianBlur(gray, blurred, new cv.Size(blur, blur), 0);
      const edges = keep(new cv.Mat());
      cv.Canny(blurred, edges, low, high);
      const kernel = keep(cv.Mat.ones(3, 3, cv.CV_8U));
      cv.morphologyEx(edges, edges, cv.MORPH_CLOSE, kernel, new cv.Point(-1, -1), grow);
      const contours = keep(new cv.MatVector());
      const hierarchy = keep(new cv.Mat());
      cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
      for (let i = 0; i < contours.size(); i++) {
        const contour = contours.get(i);
        try {
          // A card outline is often broken by glare or a similar background, so judge its
          // convex hull: it must fill its bounding box and the outline must run most of the way round.
          const hull = keep(new cv.Mat());
          cv.convexHull(contour, hull, false, true);
          const area = cv.contourArea(hull);
          if (area < minArea) continue;
          const rect = cv.minAreaRect(hull);
          const {width, height} = rect.size;
          const rectArea = width * height;
          if (!rectArea || area / rectArea < 0.88) continue;
          if (cv.arcLength(contour, false) < 1.2 * (width + height)) continue;
          const ratio = Math.min(width, height) / Math.max(width, height);
          if (ratio < CARD_ASPECT * 0.85 || ratio > Math.min(0.93, CARD_ASPECT * 1.15)) continue;
          const corners = orderPoints(cv.RotatedRect.points(rect).map(p => ({x: p.x, y: p.y})));
          found.push({corners, area: rectArea});
        } finally {
          contour.delete();
        }
      }
    }
    // Drop boxes nested inside a bigger one (card art frames etc.).
    found.sort((a, b) => b.area - a.area);
    const cards = [];
    for (const box of found) {
      const center = box.corners.reduce((s, p) => ({x: s.x + p.x / 4, y: s.y + p.y / 4}), {x: 0, y: 0});
      // Same card from another pass, or an inner frame of a card already found.
      if (cards.some(other => inside(center, other.corners))) continue;
      cards.push(box);
    }
    return cards.map(box => ({corners: box.corners, image: warp(cv, src, box.corners)}));
  } finally {
    for (const mat of mats) mat.delete();
  }
}

function inside(point, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) hit = !hit;
  }
  return hit;
}

function warp(cv, src, corners) {
  // Make the long side vertical: if the top edge is longer, start one corner later.
  const landscape = dist(corners[0], corners[1]) > dist(corners[1], corners[2]);
  const c = landscape ? [corners[1], corners[2], corners[3], corners[0]] : corners;
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, c.flatMap(p => [p.x, p.y]));
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, WARP_W, 0, WARP_W, WARP_H, 0, WARP_H]);
  const matrix = cv.getPerspectiveTransform(from, to);
  const out = new cv.Mat();
  try {
    cv.warpPerspective(src, out, matrix, new cv.Size(WARP_W, WARP_H), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
    return {data: new Uint8ClampedArray(out.data), width: WARP_W, height: WARP_H};
  } finally {
    from.delete(); to.delete(); matrix.delete(); out.delete();
  }
}

// Recognise every detected card. Slightly inset crops tolerate loose edge detection.
export function recognise(matcher, cards) {
  return cards.map(card => {
    const {image} = card;
    const queries = [];
    for (const inset of [0, 0.03]) {
      const x = image.width * inset, y = image.height * inset;
      for (const rot of [0, 180]) queries.push(describe(image, x, y, image.width - 2 * x, image.height - 2 * y, rot));
    }
    return {...card, decision: matcher.decide(matcher.rank(queries, null, 10))};
  });
}

// Single mode: find the card outline inside the guide, so a tilted or off-centre card is
// straightened before matching. Returns the warped card or null when no clear outline shows.
export function detectInGuide(cv, imageData, guide) {
  let cards;
  try { cards = detectCards(cv, imageData); } catch { return null; }
  const guideArea = guide.w * guide.h;
  let best = null;
  for (const card of cards) {
    const c = card.corners;
    const center = c.reduce((s, p) => ({x: s.x + p.x / 4, y: s.y + p.y / 4}), {x: 0, y: 0});
    if (center.x < guide.x || center.x > guide.x + guide.w || center.y < guide.y || center.y > guide.y + guide.h) continue;
    const area = dist(c[0], c[1]) * dist(c[1], c[2]);
    // A real card fills most of the guide; small boxes are the art frame or text boxes.
    if (area < guideArea * 0.38 || area > guideArea * 1.6) continue;
    if (!best || area > best.area) best = {...card, area};
  }
  return best;
}
