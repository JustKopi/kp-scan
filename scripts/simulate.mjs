// Simulated phone-camera frame of a card, shared by the self-tests.
import sharp from 'sharp';

const VW = 540, VH = 960, GW = 454, GH = 634, MARGIN_CROP = 0.12, CROP_W = 200;

export async function simulateFrame(bytes, landscape, between) {
  const scale = between(0.7, 1.08); // real users hold cards smaller than the guide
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
  // The guide area at full resolution, as the AI engine reads it.
  const full = await sharp(composed).extract({left: Math.round((VW - GW) / 2), top: Math.round((VH - GH) / 2), width: GW, height: GH})
    .resize(160, 224, {fit: 'fill'}).ensureAlpha().raw().toBuffer();
  return {img: {data: new Uint8ClampedArray(data), width: CROP_W, height: cropH},
    guide: {x: ((VW - GW) / 2 - x0) * k, y: ((VH - GH) / 2 - y0) * k, w: GW * k, h: GH * k},
    guideImage: {data: new Uint8ClampedArray(full), width: 160, height: 224}};
}

