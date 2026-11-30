// Price history (built daily by the GitHub Action) and small SVG charts.
import {dataUrl} from './store.js';

let indexPromise;
const setFiles = new Map();
export function historyIndex() {
  indexPromise ||= fetch(dataUrl('history/index.json'), {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null);
  return indexPromise;
}
function setHistory(set) {
  if (!setFiles.has(set)) setFiles.set(set, fetch(dataUrl(`history/${set}.json`)).then(r => r.ok ? r.json() : {}).catch(() => ({})));
  return setFiles.get(set);
}
const setOf = card => String(card.code).split('-')[0].toUpperCase();

// Fill gaps with the last known value (and the first known one before it starts).
function carry(values) {
  const out = values.map(v => v == null ? null : v / 100);
  let last = out.find(v => v != null) ?? null;
  return out.map(v => (v == null ? last : (last = v)));
}

export async function cardHistory(card) {
  const index = await historyIndex();
  if (!index || !card.cmid) return null;
  const data = await setHistory(setOf(card));
  const entry = data[card.cmid];
  if (!entry) return null;
  return {dates: index.dates, normal: card.hasNormal !== false ? carry(entry[0]) : null, foil: card.hasFoil !== false ? carry(entry[1]) : null};
}

// Value of the collection over time, with today's copy counts.
export async function collectionHistory(cards) {
  const index = await historyIndex();
  if (!index) return null;
  const sets = [...new Set(cards.map(setOf))].filter(set => index.sets.includes(set));
  const files = Object.assign({}, ...await Promise.all(sets.map(setHistory)));
  const total = new Array(index.dates.length).fill(0);
  const perCard = [];
  for (const card of cards) {
    const entry = files[card.cmid];
    if (!entry) continue;
    const normal = carry(entry[0]), foil = carry(entry[1]);
    const values = index.dates.map((_, i) => (card.normal || 0) * (normal[i] || 0) + (card.foil || 0) * (foil[i] || 0));
    values.forEach((v, i) => { total[i] += v; });
    perCard.push({card, values});
  }
  return {dates: index.dates, total, perCard};
}

export function sliceRange(dates, days) {
  if (!days) return 0;
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const i = dates.findIndex(d => d >= from);
  return i < 0 ? Math.max(0, dates.length - 1) : i;
}

// series: [{values, color, label}] (numbers or null), dates: ['YYYY-MM-DD']
export function lineChart({dates, series, format, locale, height = 150}) {
  const W = 600, H = height, P = {l: 8, r: 8, t: 14, b: 22};
  const all = series.flatMap(s => s.values.filter(v => v != null));
  if (dates.length < 2 || !all.length) return '';
  let min = Math.min(...all), max = Math.max(...all);
  if (min === max) { min *= 0.95; max = max * 1.05 || 1; }
  const x = i => P.l + i / (dates.length - 1) * (W - P.l - P.r);
  const y = v => P.t + (1 - (v - min) / (max - min)) * (H - P.t - P.b);
  const fmtDate = d => new Date(d + 'T12:00:00Z').toLocaleDateString(locale, {month: 'short', day: 'numeric'});
  const paths = series.filter(s => s.values.some(v => v != null)).map(s => {
    let d = '';
    s.values.forEach((v, i) => { if (v != null) d += (d ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); });
    const lastIndex = s.values.length - 1 - [...s.values].reverse().findIndex(v => v != null);
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(lastIndex)}" cy="${y(s.values[lastIndex])}" r="4" fill="${s.color}"/>`;
  }).join('');
  return `<svg class="line-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">
    <line x1="${P.l}" x2="${W - P.r}" y1="${y(max)}" y2="${y(max)}" class="grid"/>
    <line x1="${P.l}" x2="${W - P.r}" y1="${y(min)}" y2="${y(min)}" class="grid"/>
    ${paths}
  </svg>
  <div class="chart-axis"><span>${fmtDate(dates[0])}</span><span>${format(min)} – ${format(max)}</span><span>${fmtDate(dates.at(-1))}</span></div>`;
}
