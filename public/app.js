import {messages} from './i18n.js';
import * as store from './store.js';
import {renderSets} from './sets.js';
import {cardHistory, collectionHistory, lineChart, sliceRange} from './charts.js';
import {mountProfiles} from './profiles.js';
import {mountNav} from './nav.js';

const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));let data,cards,view='gallery';
const formats = Object.fromEntries([['en', 'en-GB'], ['hu', 'hu-HU']].map(([lang, locale]) => [lang, {
  eur: new Intl.NumberFormat(locale, {style: 'currency', currency: 'EUR'}),
  huf: new Intl.NumberFormat(locale, {style: 'currency', currency: 'HUF', maximumFractionDigits: 0}),
  rate: new Intl.NumberFormat(locale, {maximumFractionDigits: 4}),
  date: new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Budapest'}),
}]));
let language = navigator.language?.toLowerCase().startsWith('hu') ? 'hu' : 'en';
try {
  const stored = localStorage.getItem('riftbound-language');
  if (stored === 'hu' || stored === 'en') language = stored;
} catch { /* The page still works without storage. */ }
let canEdit = false;

const t = (key, vars = {}) => messages[language][key].replace(/\{(\w+)\}/g, (_, name) => vars[name]);
const eur = value => value == null ? '—' : formats[language].eur.format(value);
let exchangeRate;
let panelCurrency = 'EUR';
try { if (localStorage.getItem('riftbound-currency') === 'HUF') panelCurrency = 'HUF'; } catch {}

function formatHuf(value) {
  return value == null || !exchangeRate ? '—' : formats[language].huf.format(Math.round(value * exchangeRate.huf));
}

// The chosen currency (EUR / HUF toggle) comes first; the other one is shown as a hint.
function dualPrice(value) {
  if (value == null) return '—';
  if (!exchangeRate) return `<span class="dual-price"><span>${eur(value)}</span></span>`;
  const [main, other] = panelCurrency === 'HUF' ? [formatHuf(value), eur(value)] : [eur(value), formatHuf(value)];
  return `<span class="dual-price"><span>${main}</span><span class="converted-price">≈ ${other}</span></span>`;
}

const finishes = [
  {key: 'normal', flag: 'hasNormal', className: ''},
  {key: 'foil', flag: 'hasFoil', className: 'foil'},
];

function availableFinishes(card) {
  return finishes.filter(finish => card[finish.flag] !== false);
}

function valuation(collection) {
  let amount = 0;
  let covered = 0;
  let total = 0;
  for (const card of collection) {
    total += card.normal + card.foil;
    for (const {key} of availableFinishes(card)) {
      const price = card[key + 'Price'];
      if (price == null) continue;
      amount += card[key] * price;
      covered += card[key];
    }
  }
  return {value: covered ? amount : null, covered, total};
}

const val = card => valuation([card]).value;

function setValuation(valueId, labelId, collection) {
  const {value, covered, total} = valuation(collection);
  $(valueId).textContent = panelCurrency === 'HUF' ? formatHuf(value) : eur(value);
  $(labelId).textContent = covered === 0 ? t('noTrend') :
    covered < total ? t('partial', {covered, total}) : t('trendValue');
}

function renderValuationPanels(matches) {
  setValuation('value', 'value-label', cards);
  setValuation('result-value', 'result-value-label', matches);
  for (const id of ['total-currency', 'results-currency']) {
    const button = $(id);
    button.disabled = !exchangeRate;
    button.setAttribute('aria-pressed', String(panelCurrency === 'HUF'));
    button.querySelector('.currency-hint').textContent = panelCurrency === 'HUF' ? '⇄ EUR' : '⇄ HUF';
  }
}

let currencyObserver;
let currencyAnimations = [];

function animateCurrency(button) {
  currencyObserver?.disconnect();
  for (const animation of currencyAnimations) animation.cancel();
  currencyAnimations = [];

  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !button.animate) return;

  const light = panelCurrency === 'HUF' ? '#ffca72' : '#95eaff';
  const glow = light + '86';
  currencyAnimations.push(button.animate([
    {boxShadow: '0 0 0 0 transparent'},
    {boxShadow: `0 0 22px 2px ${glow}`, offset: .27},
    {boxShadow: '0 0 0 0 transparent'},
  ], {duration: 740, easing: 'ease-out'}));

  const cardsInView = $('content').querySelectorAll('.tile:not(.skeleton), .card-row');
  currencyObserver = new IntersectionObserver((entries, observer) => {
    const visible = entries.filter(entry => entry.isIntersecting);
    if (!visible.length) return;
    observer.disconnect();

    visible.forEach(({target}, index) => {
      const delay = index * 70;
      const sweep = document.createElement('span');
      sweep.className = 'currency-sweep';
      sweep.setAttribute('aria-hidden', 'true');
      sweep.style.setProperty('--currency-glow', glow);
      target.append(sweep);

      const wave = sweep.animate([
        {backgroundPosition: '100% 50%', opacity: 0},
        {opacity: 1, offset: .24},
        {opacity: .72, offset: .66},
        {backgroundPosition: '0% 50%', opacity: 0},
      ], {duration: 740, delay, easing: 'ease-out'});
      wave.onfinish = wave.oncancel = () => sweep.remove();
      currencyAnimations.push(wave);

      const art = target.querySelector('.tile-art, .row-art');
      currencyAnimations.push(art.animate([
        {translate: '0 0', boxShadow: '0 0 0 transparent'},
        {translate: '0 -6px', boxShadow: `0 6px 25px ${glow}`, offset: .38},
        {translate: '0 0', boxShadow: '0 0 0 transparent'},
      ], {duration: 740, delay, easing: 'ease-in-out'}));

      const currencySelector = '.dual-price > span:first-child';
      for (const price of target.querySelectorAll(currencySelector)) {
        currencyAnimations.push(price.animate([
          {textShadow: '0 0 0 transparent'},
          {color: light, textShadow: `0 0 12px ${light}`, offset: .45},
          {textShadow: '0 0 0 transparent'},
        ], {duration: 870, delay, easing: 'ease-out'}));
      }
    });
  }, {threshold: .12});
  for (const card of cardsInView) currencyObserver.observe(card);
}

let filteredCards = [];
for (const id of ['total-currency', 'results-currency']) {
  $(id).addEventListener('click', () => {
    if (!exchangeRate || !cards) return;
    panelCurrency = panelCurrency === 'EUR' ? 'HUF' : 'EUR';
    try { localStorage.setItem('riftbound-currency', panelCurrency); } catch {}
    render();
    renderValuationPanels(filteredCards);
    animateCurrency($(id));
  });
}

// Card-text glyphs use the same tokens as the source catalog.
function cardText(text){return esc(text.replace(/&(gt|lt|amp|quot|apos|#39);/g,(_,key)=>({gt:'>',lt:'<',amp:'&',quot:'"',apos:"'",'#39':"'"}[key]))).replace(/:rb_energy_(\d+):|:rb_rune_(fury|calm|mind|body|chaos|order|rainbow):|:rb_(might|exhaust):/g,(token,energy,domain,other)=>{if(energy!==undefined)return `<span class="energy-icon" role="img" aria-label="${energy} Energy" title="${energy} Energy">${energy}</span>`;let label=domain?(domain==='rainbow'?t('anyPower'):`Power · ${domain[0].toUpperCase()+domain.slice(1)}`):(other==='might'?'Might':'Exhaust');let file=domain?`rune-${domain}${domain==='rainbow'?'':'-filled'}`:other;return `<img class="text-glyph ${other?'mono-glyph':''}" src="icons/${file}.svg" alt="${label}" title="${label}">`;});}
const seriesNames = new Map([
  ['OGN', 'Origins'],
  ['OGS', 'Proving Grounds'],
  ['SFD', 'Spiritforged'],
  ['UNL', 'Unleashed'],
  ['VEN', 'Vendetta'],
  ['RAD', 'Radiance'],
]);

function seriesCode(card) {
  return (card.code || card.id).split('-')[0].toUpperCase();
}

function populateSeries() {
  const selected = $('series').value;
  $('series').options.length = 1;
  const counts = new Map();
  for (const card of cards) {
    const code = seriesCode(card);
    counts.set(code, (counts.get(code) || 0) + 1);
  }
  const codes = new Set([...seriesNames.keys(), ...counts.keys()]);
  for (const code of codes) {
    const name = seriesNames.get(code);
    const label = name ? code + ' · ' + name : code;
    $('series').add(new Option(label + ' (' + (counts.get(code) || 0) + ')', code));
  }
  $('series').value = codes.has(selected) ? selected : '';
}

function isBattlefield(card) {
  return card.type === 'Battlefield';
}

function isColorlessMainDeck(card) {
  return card.supertype !== 'Token'
    && card.type.split(' / ').some(type => ['Unit', 'Spell', 'Gear'].includes(type))
    && card.domain.every(domain => /^(Colorless|Neutral)$/i.test(domain));
}

function matchesType(card, type) {
  if (!type) return true;
  const baseTypes = card.type.split(' / ');
  if (type === 'Champion Unit') return baseTypes.includes('Unit') && card.supertype === 'Champion';
  if (type === 'Signature' || type === 'Token') return card.supertype === type;
  if (type === 'Unit' && card.supertype === 'Champion') return false;
  return baseTypes.includes(type);
}

function cardClassification(card) {
  const type = [card.supertype, card.type].filter(Boolean).join(' ');
  if (isBattlefield(card)) return type;
  const domain = isColorlessMainDeck(card) ? t('colorless') : card.domain.join(' / ');
  return [type, domain].filter(Boolean).join(' · ');
}

function render() {
  if (!cards) return;
  const query = $('search').value.trim().toLowerCase();
  const finish = filters.finish;
  const series = $('series').value;
  const domain = filters.domain;
  const type = filters.type;
  const rarity = $('rarity').value;
  const sort = $('sort').value;
  const quantity = card => card.normal + card.foil;
  const matches = cards.filter(card => {
    const searchable = [card.name, card.code, card.id, card.text].join(' ').toLowerCase();
    return searchable.includes(query)
      && (!series || seriesCode(card) === series)
      && (!domain || (domain === 'colorless' ? isColorlessMainDeck(card) : card.domain.includes(domain)))
      && matchesType(card, type)
      && (!rarity || card.rarity === rarity)
      && (finish === 'all'
        || (finish === 'normal' && card.normal > 0)
        || (finish === 'foil' && card.foil > 0)
        || (finish === 'duplicates' && quantity(card) > 1));
  });

  const order = {
    name: (a, b) => a.name.localeCompare(b.name),
    quantity: (a, b) => quantity(b) - quantity(a),
    value: (a, b) => (val(b) ?? -1) - (val(a) ?? -1),
    price: (a, b) => Math.max(b.normalPrice || 0, b.foilPrice || 0) - Math.max(a.normalPrice || 0, a.foilPrice || 0),
    code: (a, b) => a.code.localeCompare(b.code, undefined, {numeric: true}),
    recent: (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0),
  };
  matches.sort(order[sort] || order.code);
  const matchedQuantity = matches.reduce((sum, card) => sum + quantity(card), 0);
  $('results').hidden = true;
  $('result-count').textContent = matches.length;
  $('result-quantity').textContent = matchedQuantity;
  filteredCards = matches;
  renderValuationPanels(matches);
  $('result-stats').hidden = false;
  const normalTotal = cards.reduce((sum, card) => sum + card.normal, 0);
  const foilTotal = cards.reduce((sum, card) => sum + card.foil, 0);
  $('total').textContent = normalTotal + foilTotal;
  $('unique').textContent = cards.length;
  $('split').textContent = normalTotal + ' / ' + foilTotal;
  $('date').textContent = data.priceDate
    ? t('priceGuideDate', {date: formats[language].date.format(new Date(data.priceDate))})
    : t('priceGuideMissing');
  for (const name of ['list', 'gallery', 'sets', 'prices']) {
    const active = name === view;
    $(name).classList.toggle('active', active);
    $(name).setAttribute('aria-pressed', String(active));
  }
  $('lapok').classList.toggle('sets-mode', view === 'sets' || view === 'prices');
  updateFilterCount();
  if (view === 'prices') {
    renderPricesView();
  } else if (view === 'sets') {
    renderSets($('content'), {
      catalog: data.catalog, cards, prices: priceSnapshot?.prices, wishlist: store.wishlist(), seriesNames,
      money: value => panelCurrency === 'HUF' && exchangeRate ? formatHuf(value) : eur(value), t, openSets,
    });
  } else if (!matches.length) {
    const message = domain === 'colorless' && !cards.some(isColorlessMainDeck)
      ? t('noColorless')
      : t('noMatches');
    $('content').innerHTML = '<div class="empty">' + message + '</div>';
  } else if (view === 'list') {
    $('content').innerHTML = '<ul class="card-list" role="list">' + matches.map(listCard).join('') + '</ul>';
  } else {
    $('content').innerHTML = '<div class="grid">' + matches.map(galleryCard).join('') + '</div>';
  }
}

const marketArrow = '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 18 18 6M7 6h11v11"/></svg>';

function listCard(card) {
  const title = esc(card.name);
  return `<li class="card-row" data-domain="${esc(card.domain[0]?.toLowerCase() || 'neutral')}">
    <button class="row-card" type="button" data-id="${esc(card.id)}">
      <span class="row-art${isBattlefield(card) ? ' battlefield-art' : ''}">
        <img loading="lazy" src="${esc(card.image)}" alt="">${bannedBadge(card)}
      </span>
      <span class="row-identity">
        <strong>${title}</strong>
        <small>${esc(card.code)} · ${esc(card.rarity)}</small>
        <small>${esc(cardClassification(card))}</small>
        ${card.updatedAt ? `<small class="scan-time">🕒 ${esc(when(card.updatedAt))}</small>` : ''}
      </span>
    </button>
    <dl class="row-stats">
      ${availableFinishes(card).map(({key, className}) =>
        `<div><dt>${t('finishCount', {finish: t(key)})}</dt><dd class="${className}">${card[key]}</dd></div>`).join('')}
      <div><dt>${t('totalCopies')}</dt><dd>${card.normal + card.foil}</dd></div>
      ${availableFinishes(card).map(({key, className}) =>
        `<div><dt>${t('finishPrice', {finish: t(key)})}</dt><dd class="${className}">${dualPrice(card[key + 'Price'])}</dd></div>`).join('')}
      <div><dt>${t('totalValue')}</dt><dd class="market">${dualPrice(val(card))}</dd></div>
    </dl>
    ${card.url ? `<a class="market market-arrow" href="${esc(card.url)}" target="_blank" rel="noopener" aria-label="${esc(t('cardmarketLabel', {name: card.name}))}">${marketArrow}</a>` : ''}
  </li>`;
}

let viewAnimation;

function animateView(offset) {
  viewAnimation?.cancel();
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !$('content').animate) return;
  viewAnimation = $('content').animate(
    [{opacity: 0.25, transform: `translateY(${offset}px)`}, {opacity: 1, transform: 'translateY(0)'}],
    {duration: 230, easing: 'ease-out'}
  );
}

function switchView(nextView) {
  if (!cards || view === nextView) return;
  view = nextView;
  render();
  animateView(view === 'list' ? 6 : -6);
}

const coloredDomains = new Set(['fury', 'calm', 'mind', 'body', 'chaos', 'order']);

const filters = {domain: '', type: '', finish: 'all'};
const iconPaths = {
  all: '<rect x="4" y="4" width="6" height="6" rx="1.3"/><rect x="14" y="4" width="6" height="6" rx="1.3"/><rect x="4" y="14" width="6" height="6" rx="1.3"/><rect x="14" y="14" width="6" height="6" rx="1.3"/>',
  neutral: '<circle cx="12" cy="12" r="8"/><path d="M8 12h8"/>',
  legend: '<path d="m3 7 5 5 4-7 4 7 5-5-2 12H5L3 7Z"/>',
  champion: '<path d="M12 3 20 6v6c0 4-4 7-8 9-4-2-8-5-8-9V6l8-3Z"/><path d="m9 12 2 2 4-4"/>',
  unit: '<path d="m15 4 5-1-1 5-8 8-4-4 8-8ZM5 14l5 5m-3-3-4 4"/>',
  spell: '<path d="m12 2-7 12h6l-1 8 9-13h-7l1-7Z"/>',
  gear: '<path d="m14 4 2 4 4 2-4 2-2 4-2-4-4-2 4-2 2-4Zm-4 9-6 7m1-7 4 4"/>',
  rune: '<path d="m12 3 7 9-7 9-7-9 7-9Z"/><path d="M12 7v10"/>',
  token: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8m-4-4h8"/>',
  battlefield: '<path d="M5 21V4m0 1c5-5 9 4 15 0v10c-6 4-10-5-15 0m-3 6h7"/>',
  normal: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M9 8h6m-6 4h6"/>',
  foil: '<path d="M12 3c1.1 5.1 3.9 7.9 9 9-5.1 1.1-7.9 3.9-9 9-1.1-5.1-3.9-7.9-9-9 5.1-1.1 7.9-3.9 9-9Z"/>',
  duplicates: '<rect x="3" y="6" width="12" height="15" rx="2"/><path d="M8 3h11a2 2 0 0 1 2 2v12"/>',
};

function filterIcon(name) {
  return `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}

function iconFilterButton(value, name, icon, color = 'neutral') {
  return `<button class="filter-chip" type="button" data-filter-value="${esc(value)}" data-domain="${color}" aria-pressed="false">
    <span class="filter-icon">${icon}</span><span>${esc(name)}</span>
  </button>`;
}

function syncIconFilter(id) {
  for (const button of $(id).querySelectorAll('[data-filter-value]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filterValue === filters[id]));
  }
}

function populateIconFilters(domains) {
  $('domain').innerHTML = iconFilterButton('', t('all'), filterIcon('all')) +
    [...domains].filter(domain => domain !== 'Colorless').sort().map(domain => {
      const color = domain.toLowerCase();
      const supported = coloredDomains.has(color);
      const icon = supported
        ? `<img src="icons/rune-${color}-filled.svg" width="24" height="24" alt="">`
        : filterIcon('neutral');
      return iconFilterButton(domain, domain, icon, supported ? color : 'neutral');
    }).join('') + iconFilterButton('colorless', t('colorless'), filterIcon('neutral'));
  $('type').innerHTML = [
    ['', 'all'], ['Legend', 'legend'], ['Champion Unit', 'champion'], ['Unit', 'unit'],
    ['Spell', 'spell'], ['Gear', 'gear'], ['Battlefield', 'battlefield'],
    ['Signature', 'foil'], ['Rune', 'rune'], ['Token', 'token'],
  ].map(([type, icon]) => iconFilterButton(type, type || t('all'), filterIcon(icon))).join('');
  $('finish').innerHTML = [
    ['all', t('all')], ['normal', t('normal')], ['foil', t('foil')], ['duplicates', t('duplicates')],
  ].map(([value, label]) => iconFilterButton(value, label, filterIcon(value))).join('');
  for (const id of ['domain', 'type', 'finish']) syncIconFilter(id);
}

for (const [id, defaultValue] of [['domain', ''], ['type', ''], ['finish', 'all']]) {
  $(id).addEventListener('click', event => {
    const button = event.target.closest('[data-filter-value]');
    if (!button || !cards) return;
    const value = button.dataset.filterValue;
    const nextValue = filters[id] === value ? defaultValue : value;
    if (filters[id] === nextValue) return;
    filters[id] = nextValue;
    syncIconFilter(id);
    render();
    animateView(3);
  });
}

// Scan / change time: "2026. 11. 30. 14:42" (short: "11. 30. 14:42").
function when(value, short = false) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(language === 'hu' ? 'hu-HU' : 'en-GB', {
    ...(short ? {} : {year: 'numeric'}), month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
}

/* ---------- price history ---------- */
const money = value => panelCurrency === 'HUF' && exchangeRate ? formatHuf(value) : eur(value);
const RANGES = [['7', 7], ['30', 30], ['90', 90], ['365', 365], ['all', 0]];
let priceRange = '30', cardRange = '90';
const rangeButtons = (current, attr) => `<div class="range-buttons" role="group">${RANGES.map(([key]) =>
  `<button type="button" data-${attr}="${key}" aria-pressed="${key === current}">${esc(t('range_' + key))}</button>`).join('')}</div>`;
const locale = () => language === 'hu' ? 'hu-HU' : 'en-GB';

async function renderPricesView() {
  const box = $('content');
  box.innerHTML = `<div class="prices-view"><section class="price-card"><h3>${esc(t('collectionValue'))}</h3>${rangeButtons(priceRange, 'range')}
    <div id="value-chart" class="chart-box"><p class="chart-empty">${esc(t('loading'))}</p></div></section>
    <div class="movers"><section class="price-card"><h3>▲ ${esc(t('winners7'))}</h3><ol id="winners"></ol></section>
    <section class="price-card"><h3>▼ ${esc(t('losers7'))}</h3><ol id="losers"></ol></section></div>
    <p class="chart-note">${esc(t('historyNote'))}</p></div>`;
  const owned = cards.filter(card => card.normal + card.foil > 0);
  const history = await collectionHistory(owned);
  if (view !== 'prices') return;
  if (history && history.dates.length >= 2) {
    const from = sliceRange(history.dates, Number(RANGES.find(([k]) => k === priceRange)[1]));
    $('value-chart').innerHTML = lineChart({dates: history.dates.slice(from), series: [{values: history.total.slice(from), color: '#9ce9ff'}],
      format: money, locale: locale()}) + `<p class="chart-now">${esc(t('nowValue'))}: <b>${money(history.total.at(-1))}</b>
      ${history.total[from] ? ` · ${changeText(history.total.at(-1) - history.total[from], history.total[from])}` : ''}</p>`;
  } else {
    $('value-chart').innerHTML = `<p class="chart-empty">${esc(t('noHistory'))}</p>`;
  }
  // 7-day movers: from the history when it covers a week, otherwise Cardmarket's 7-day change.
  let moves;
  if (history && history.dates.length >= 2) {
    const i7 = sliceRange(history.dates, 7);
    moves = history.perCard.map(({card, values}) => ({card, delta: values.at(-1) - values[i7]}));
  } else {
    moves = owned.map(card => ({card, delta: (card.normal || 0) * (card.d7?.[0] || 0) + (card.foil || 0) * (card.d7?.[1] || 0)}));
  }
  const row = ({card, delta}) => `<li><button type="button" data-id="${esc(card.id)}" class="mover"><img src="${esc(card.image)}" alt="" loading="lazy">
    <span>${esc(card.name)}<small>${esc(card.code)} · ${card.normal + card.foil}×</small></span>
    <b class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : '−'}${money(Math.abs(delta))}</b></button></li>`;
  const up = moves.filter(m => m.delta > 0.004).sort((a, b) => b.delta - a.delta).slice(0, 6);
  const down = moves.filter(m => m.delta < -0.004).sort((a, b) => a.delta - b.delta).slice(0, 6);
  $('winners').innerHTML = up.map(row).join('') || `<li class="chart-empty">${esc(t('noMovers'))}</li>`;
  $('losers').innerHTML = down.map(row).join('') || `<li class="chart-empty">${esc(t('noMovers'))}</li>`;
}
const changeText = (delta, base) => `<span class="${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : '−'}${money(Math.abs(delta))} (${(delta / base * 100).toFixed(1)}%)</span>`;

async function renderCardChart(card) {
  const box = $('detail').querySelector('.card-chart');
  if (!box) return;
  const history = await cardHistory(card);
  if (!box.isConnected) return;
  if (!history || history.dates.length < 2) { box.innerHTML = `<p class="chart-empty">${esc(t('noHistory'))}</p>`; return; }
  const draw = () => {
    const from = sliceRange(history.dates, Number(RANGES.find(([k]) => k === cardRange)[1]));
    const series = [];
    if (history.normal) series.push({values: history.normal.slice(from), color: '#9ce9ff'});
    if (history.foil) series.push({values: history.foil.slice(from), color: '#caa4ff'});
    box.innerHTML = `<h3>${esc(t('priceHistory'))} <small><span class="key normal">${esc(t('normal'))}</span> <span class="key foil">${esc(t('foil'))}</span></small></h3>`
      + rangeButtons(cardRange, 'card-range') + lineChart({dates: history.dates.slice(from), series, format: money, locale: locale(), height: 120});
  };
  box.onclick = event => {
    const b = event.target.closest('[data-card-range]');
    if (b) { cardRange = b.dataset.cardRange; draw(); }
  };
  draw();
}

// Red corner label for cards banned from constructed tournaments.
const bannedBadge = card => card.banned ? `<span class="banned-badge" title="${esc(t('bannedNote'))}">BANNED</span>` : '';

function galleryCard(card) {
  const domain = card.domain[0]?.toLowerCase();
  const color = coloredDomains.has(domain) ? domain : 'neutral';
  const rune = color === 'neutral' ? '' :
    `<img class="tile-rune" src="icons/rune-${color}-filled.svg" alt="${esc(card.domain[0])}">`;
  return `<div class="tile" role="button" tabindex="0" data-domain="${color}" data-id="${esc(card.id)}">
    <span class="tile-art${isBattlefield(card) ? ' battlefield-art' : ''}"><img loading="lazy" src="${esc(card.image)}" alt="">${bannedBadge(card)}</span>
    <span class="info">
      <span class="tile-title">${rune}<strong>${esc(card.name)}</strong></span>
      <small>${esc(card.code)} · ${esc(card.rarity)}</small>
      ${card.updatedAt ? `<small class="scan-time">🕒 ${esc(when(card.updatedAt, true))}</small>` : ''}
      <span class="tile-count">${availableFinishes(card).map(({key, className}) =>
        `<span class="${className}">${card[key]} ${t(key).toLowerCase()}</span>`).join(' · ')}</span>
      <span class="tile-prices"><small>${availableFinishes(card).map(({key}) =>
        `${t(key)} ${dualPrice(card[key + 'Price'])}`).join('<br>')}</small><span class="market">${dualPrice(val(card))}</span></span>
    </span>
  </div>`;
}

const expandIcon = '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/></svg>';

function showCardImage(card) {
  const image = $('viewer-image');
  image.classList.toggle('battlefield-image', isBattlefield(card));
  image.src = card.image;
  image.alt = t('fullImageAlt', {name: card.name});
  $('viewer-title').textContent = card.name + ' · ' + card.code;
  $('image-viewer').showModal();
}

function showCardDetail(card) {
  const title = esc(card.name);
  $('detail').innerHTML = `
    <div class="detail" data-domain="${esc(card.domain[0]?.toLowerCase() || 'neutral')}">
      <button class="detail-cover${isBattlefield(card) ? ' battlefield-art' : ''}" type="button" aria-label="${esc(t('enlargeImage', {name: card.name}))}">
        <img src="${esc(card.image)}" alt="${title}">${bannedBadge(card)}
      </button>
      <div>
        <div class="eyebrow">${esc(card.code)} · ${esc(card.rarity)}</div>
        <h2 id="card-title">${title}</h2>
        <p>${esc(cardClassification(card))}</p>
        ${card.banned ? `<p class="banned-note">${esc(t('bannedNote'))}</p>` : ''}
        ${card.errata ? `<div class="errata"><b>${esc(t('errataTitle'))}</b><p class="card-rules">${cardText(card.errata).replace(/\n/g, '<br>')}</p></div>` : ''}
        ${card.text ? (card.errata ? `<details class="printed"><summary>${esc(t('printedText'))}</summary><p class="card-rules">${cardText(card.text)}</p></details>` : '<p class="card-rules">' + cardText(card.text) + '</p>') : ''}
        ${card.updatedAt || card.addedAt ? `<p class="scan-times">${card.addedAt ? `${t('addedAt')}: <b>${esc(when(card.addedAt))}</b>` : ''}${card.addedAt && card.updatedAt ? '<br>' : ''}${card.updatedAt ? `${t('updatedAt')}: <b>${esc(when(card.updatedAt))}</b>` : ''}</p>` : ''}
        <button class="button zoom-trigger" type="button">${expandIcon} ${t('fullScreen')}</button>
        ${canEdit ? copyEditor(card) : ''}
        <div class="card-chart"><p class="chart-empty">${esc(t('loading'))}</p></div>
        <p>${availableFinishes(card).map(({key}) =>
          `${card[key]} ${t(key).toLowerCase()} × ${dualPrice(card[key + 'Price'])}`).join('<br>')}</p>
        <h3>${dualPrice(val(card))} · ${t('totalValue')}</h3>
        ${card.url ? `<a class="button" href="${esc(card.url)}" target="_blank" rel="noopener">${t('openCardmarket')}</a>` : ''}
        ${card.cmid ? `<p class="notice">${t('cardmarketProduct')} · ${esc(card.cmid)}<br>${esc(card.cmName)}</p>` : ''}
      </div>
    </div>`;
  for (const button of $('detail').querySelectorAll('.detail-cover, .zoom-trigger')) {
    button.addEventListener('click', () => showCardImage(card));
  }
  bindCopyEditor(card);
  renderCardChart(card);
  if (!$('modal').open) $('modal').showModal();
}

function copyEditor(card) {
  return `<div class="copy-editor"><h3>${t('editCopies')}</h3>
    ${availableFinishes(card).map(({key, className}) => `<div class="copy-row ${className}" data-finish="${key}">
      <span>${t(key)}</span>
      <button type="button" data-step="-1" aria-label="${esc(t('decrease', {finish: t(key).toLowerCase()}))}" ${card[key] ? '' : 'disabled'}>−</button>
      <output>${card[key]}</output>
      <button type="button" data-step="1" aria-label="${esc(t('increase', {finish: t(key).toLowerCase()}))}">+</button>
    </div>`).join('')}
    <p class="copy-status" role="status"></p></div>`;
}

function bindCopyEditor(card) {
  const editor = $('detail').querySelector('.copy-editor');
  if (!editor) return;
  editor.addEventListener('click', async event => {
    const button = event.target.closest('[data-step]');
    if (!button) return;
    const finish = button.closest('[data-finish]').dataset.finish;
    const step = Number(button.dataset.step);
    const question = t(step > 0 ? 'confirmAdd' : 'confirmRemove', {finish: t(finish).toLowerCase(), name: card.name});
    if (!confirm(question)) return;
    const status = editor.querySelector('.copy-status');
    for (const b of editor.querySelectorAll('button')) b.disabled = true;
    status.textContent = t('savingCopies');
    try {
      await store.applyOps([{code: card.code, finish, delta: step}]);
      mergeCard({...card, ...await store.counts(card.code)});
      const updated = cards.find(item => item.id === card.id) || {...card, normal: 0, foil: 0};
      showCardDetail(updated);
      $('detail').querySelector('.copy-status').textContent = t('savedCopies');
    } catch (error) {
      status.textContent = actionError(error);
      for (const b of editor.querySelectorAll('button')) b.disabled = false;
    }
  });
}

function mergeCard(changed) {
  const index = cards.findIndex(item => item.id === changed.id);
  const owned = changed.normal + changed.foil > 0;
  if (index >= 0 && !owned) cards.splice(index, 1);
  else if (index >= 0) cards[index] = {...cards[index], ...changed, normalPrice: cards[index].normalPrice, foilPrice: cards[index].foilPrice};
  else if (owned) cards.push(changed);
  if (priceSnapshot) applyPrices(priceSnapshot, true);
  else render();
}

const openSets = new Set();
$('content').addEventListener('toggle', event => {
  const set = event.target.dataset?.set;
  if (!set) return;
  if (event.target.open) openSets.add(set); else openSets.delete(set);
}, true);

function catalogCardFor(code) {
  const info = data.catalog.cards.find(card => card.code === code);
  if (!info) return null;
  const owned = cards.find(card => card.code === code);
  if (owned) return owned;
  const [trend, trendFoil] = priceSnapshot?.prices?.[info.cmid] || [];
  return {...info, id: info.code, normal: 0, foil: 0,
    normalPrice: info.hasNormal !== false && trend > 0 ? trend : null,
    foilPrice: info.hasFoil !== false && trendFoil > 0 ? trendFoil : null};
}

$('content').addEventListener('keydown', event => {
  if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.tile[data-id]')) {
    event.preventDefault();
    event.target.click();
  }
});

$('content').addEventListener('click', async event => {
  const range = event.target.closest('[data-range]');
  if (range) { priceRange = range.dataset.range; renderPricesView(); return; }
  const wish = event.target.closest('[data-wish]');
  if (wish) { store.toggleWish(wish.dataset.wish); render(); return; }
  const missing = event.target.closest('[data-code]');
  if (missing) { const card = catalogCardFor(missing.dataset.code); if (card) showCardDetail(card); return; }
  const button = event.target.closest('[data-id]');
  if (!button) return;
  const card = cards.find(item => item.id === button.dataset.id);
  if (card) showCardDetail(card);
});
$('close').onclick = () => $('modal').close();
$('modal').onclick = event => {
  if (event.target === $('modal')) $('modal').close();
};
$('close-viewer').onclick = () => $('image-viewer').close();
$('search').addEventListener('input', render);
for (const id of ['series', 'rarity', 'sort']) {
  $(id).addEventListener('change', () => {
    render();
    if (cards) animateView(3);
  });
}
$('list').onclick = () => { switchView('list'); bottomNav.setCurrent('collection'); };
$('gallery').onclick = () => { switchView('gallery'); bottomNav.setCurrent('collection'); };
$('sets').onclick = () => { switchView('sets'); bottomNav.setCurrent('sets'); };
$('prices').onclick = () => { switchView('prices'); bottomNav.setCurrent('collection'); };

function activeFilterCount() {
  return ['domain', 'type'].filter(key => filters[key]).length + (filters.finish !== 'all' ? 1 : 0)
    + ['series', 'rarity'].filter(id => $(id).value).length;
}
function updateFilterCount() {
  const count = activeFilterCount();
  $('filter-count').textContent = count ? count : '';
}
$('filter-toggle').onclick = () => {
  const open = $('lapok').classList.toggle('filters-open');
  $('filter-toggle').setAttribute('aria-expanded', String(open));
};

let priceSnapshot;
let animationTimer;
const priceCheckInterval = 12 * 60 * 60 * 1000;

// prices.json (built daily by the GitHub Action): {createdAt, checkedAt, exchangeRate, prices: {cmid: [trend, trendFoil]}}
function applyPrices(snapshot, force = false) {
  if (!snapshot?.prices || typeof snapshot.prices !== 'object') {
    throw Object.assign(new Error(), {code: 'invalidGuide'});
  }
  if (!force && priceSnapshot && Date.parse(snapshot.checkedAt) < Date.parse(priceSnapshot.checkedAt)) return;
  priceSnapshot = snapshot;
  if (snapshot.exchangeRate?.huf > 0) exchangeRate = snapshot.exchangeRate;
  for (const card of cards) {
    const [trend, trendFoil] = snapshot.prices[card.cmid] || [];
    card.normalPrice = card.hasNormal !== false && trend > 0 ? trend : null;
    card.foilPrice = card.hasFoil !== false && trendFoil > 0 ? trendFoil : null;
  }
  data.priceDate = snapshot.createdAt;
  renderPriceStatus();
  render();
}

function renderPriceStatus() {
  if (!priceSnapshot) return;
  $('exchange-rate').textContent = exchangeRate ? t('rate', {
    rate: formats[language].rate.format(exchangeRate.huf), date: exchangeRate.date,
  }) : t('rateMissing');
  $('price-check').textContent = t('lastChecked', {
    date: formats[language].date.format(new Date(priceSnapshot.checkedAt)),
  });
}

function actionError(error) {
  const code = Object.hasOwn(messages[language], error.code) ? error.code : 'requestFailed';
  if (code === 'missingCards' && error.details) {
    const {ids, remaining} = error.details;
    return t(code, {ids}) + (remaining ? t('andMoreCards', {count: remaining}) : '') + '.';
  }
  return t(code, error.details);
}

async function syncPrices() {
  try { applyPrices(await store.loadPrices()); }
  catch { /* Keep the last available trend prices if the request fails. */ }
}

let statusTimer;
let actionStatus;
function renderActionStatus() {
  $('action-status').textContent = actionStatus?.() ?? '';
}

function showActionStatus(formatMessage, temporary = false) {
  clearTimeout(statusTimer);
  actionStatus = formatMessage;
  renderActionStatus();
  if (temporary) statusTimer = setTimeout(() => {
    actionStatus = undefined;
    renderActionStatus();
  }, 7500);
}

$('refresh').onclick = async () => {
  $('refresh').disabled = true;
  showActionStatus(() => t('checkingPrices'));
  const effect = $('chronobreak');
  clearTimeout(animationTimer);
  effect.dataset.state = 'rewind';
  try {
    applyPrices(await store.loadPrices(), true);
    effect.dataset.state = 'release';
    showActionStatus(() => t('pricesUpdated'), true);
  } catch (error) {
    effect.dataset.state = '';
    showActionStatus(() => actionError(error) + ' ' + t('previousPrices'), true);
  } finally {
    $('refresh').disabled = false;
    animationTimer = setTimeout(() => { effect.dataset.state = ''; }, 850);
  }
};

function refreshFilterOptions() {
  const selectedRarity = $('rarity').value;
  populateSeries();
  populateIconFilters(new Set(cards.flatMap(card => card.domain)));
  $('rarity').options.length = 1;
  for (const rarity of [...new Set(cards.map(card => card.rarity).filter(Boolean))].sort()) {
    $('rarity').add(new Option(rarity, rarity));
  }
  $('rarity').value = [...$('rarity').options].some(option => option.value === selectedRarity)
    ? selectedRarity : '';
}

$('collection-import').onclick = () => $('collection-file').click();
$('collection-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  $('collection-import').disabled = true;
  showActionStatus(() => t('readingImport'));
  try {
    if (file.size > 2000000) throw Object.assign(new Error(), {code: 'fileTooLarge'});
    const text = await file.text();
    const isCsv = /\.csv$/i.test(file.name) || !/^\s*[{\[]/.test(text.replace(/^\uFEFF/, ''));
    const result = isCsv ? await store.importCsv(text) : await store.importRiftbuddy(text);
    cards = (await store.loadCollection()).cards;
    refreshFilterOptions();
    if (priceSnapshot) applyPrices(priceSnapshot);
    else render();
    showActionStatus(() => {
      const summary = [
        t('importAdded', {count: result.added}),
        t('importChanged', {count: result.changed}),
        t('importRemoved', {count: result.removed}),
      ];
      if (result.skipped) summary.push(t('importSkipped', {count: result.skipped}));
      if (result.unknown?.length) summary.push(t('importUnknown', {count: result.unknown.length}));
      return t('imported') + ' · ' + summary.join(' · ');
    }, true);
    animateView(4);
  } catch (error) {
    showActionStatus(() => actionError(error), true);
  } finally {
    $('collection-import').disabled = false;
  }
};

$('backup-export').addEventListener('click', async () => {
  const url = URL.createObjectURL(new Blob([await store.exportBackup()], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'riftbound-gyujtemeny-' + new Date().toISOString().slice(0, 10) + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('csv-export').addEventListener('click', event => {
  if (!cards) return;
  event.preventDefault();
  const fields = [
    t('csvCode'), t('csvCard'), t('finishCount', {finish: t('normal')}), t('finishCount', {finish: t('foil')}),
    t('totalCopies'), t('csvNormalTrend'), t('csvFoilTrend'), 'Cardmarket',
  ];
  const lines = [fields, ...cards.map(card => [card.code, card.name, card.normal, card.foil,
    card.normal + card.foil, card.normalPrice, card.foilPrice, card.url])];
  const csv = lines.map(row => row.map(value => '"' + String(value ?? '').replaceAll('"', '""') + '"').join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', csv], {type: 'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = t('csvFilename');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

function rainImages(collection) {
  return [...new Set(collection.filter(card => card.image && !isBattlefield(card)).map(card => card.image))];
}

async function startCardRain(collection) {
  let images = rainImages(collection);
  if (images.length < 50) {
    const original = await (await fetch('data.json')).json();
    images = [...new Set([...images, ...rainImages(original.cards)])];
  }

  for (let index = images.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [images[index], images[other]] = [images[other], images[index]];
  }
  const deck = images.slice(0, 50);
  const rain = $('rift-rain');
  const heroArtwork = document.querySelector('.hero-art');
  new IntersectionObserver(([entry]) => {
    rain.toggleAttribute('data-hero', entry.isIntersecting);
  }).observe(heroArtwork);

  let index = 0;

  for (let lane = 0; lane < 6; lane++) {
    const image = document.createElement('img');
    image.className = 'drifting-card';
    image.alt = '';
    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.style.setProperty('--duration', (15 + lane * 2) + 's');
    image.style.setProperty('--delay', -(4 + lane * 3) + 's');
    const nextCard = () => {
      image.src = deck[index];
      index = (index + 1) % deck.length;
    };
    nextCard();
    image.addEventListener('animationiteration', nextCard);
    rain.append(image);
  }
}

async function loadCollection() {
  try {
    data = await store.loadCollection();
    cards = data.cards;
    void startCardRain(cards).catch(() => {});
    refreshFilterOptions();
    render();
    $('list').disabled = false;
    $('gallery').disabled = false;
    $('sets').disabled = false;
    $('prices').disabled = false;
    $('refresh').disabled = false;
    canEdit = true; // the collection is stored on this device
    $('collection-import').hidden = !canEdit;
    $('collection-import').disabled = !canEdit;
    animateView(4);
    void syncPrices();
    setInterval(syncPrices, priceCheckInterval);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && (!priceSnapshot || Date.now() - Date.parse(priceSnapshot.checkedAt) >= priceCheckInterval)) {
        void syncPrices();
      }
    });
  } catch {
    $('results').hidden = false;
    $('result-stats').hidden = true;
    $('results').dataset.i18n = 'loadFailed';
    $('results').textContent = t('loadFailed');
    $('content').innerHTML = '<p class="empty" data-i18n="loadRetry">' + t('loadRetry') + '</p>';
  } finally {
    $('content').setAttribute('aria-busy', 'false');
  }
}

function renderLanguage() {
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const attr of ['aria-label', 'placeholder', 'content']) {
    const key = 'data-i18n-' + attr;
    for (const element of document.querySelectorAll(`[${key}]`)) {
      element.setAttribute(attr, t(element.getAttribute(key)));
    }
  }
  const toggle = $('language-toggle');
  toggle.setAttribute('aria-label', t('switchLanguage'));
  toggle.title = t('switchLanguage');
  for (const choice of toggle.children) choice.classList.toggle('current', choice.lang === language);
  $('csv-export').download = t('csvFilename');
  renderActionStatus();
  renderPriceStatus();
  if (cards) {
    populateIconFilters(new Set(cards.flatMap(card => card.domain)));
    render();
  }
}

let requestedLanguage = language;
let languageTransition;
$('language-toggle').addEventListener('click', () => {
  const nextLanguage = requestedLanguage === 'en' ? 'hu' : 'en';
  requestedLanguage = nextLanguage;
  const update = () => {
    if (requestedLanguage !== nextLanguage) return;
    language = nextLanguage;
    try { localStorage.setItem('riftbound-language', language); }
    catch { /* The selection still applies to this page. */ }
    renderLanguage();
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
  } else if (document.startViewTransition) {
    languageTransition?.skipTransition();
    languageTransition = document.startViewTransition(update);
  } else {
    update();
    document.documentElement.animate?.([{opacity: .5}, {opacity: 1}], {duration: 320, easing: 'ease-out'});
  }
});

const backToTop = $('back-to-top');
function updateBackToTop() {
  backToTop.classList.toggle('visible', window.scrollY > 420);
}
window.addEventListener('scroll', updateBackToTop, {passive: true});
backToTop.addEventListener('click', () => {
  document.querySelector('.brand').focus({preventScroll: true});
  window.scrollTo({top: 0});
});
updateBackToTop();

const showCollectionSection = () => $('lapok').scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
const bottomNav = mountNav(location.hash === '#szettek' ? 'sets' : 'collection', {
  onSets: () => { switchView('sets'); history.replaceState(null, '', '#szettek'); showCollectionSection(); },
  onCollection: () => { switchView(view === 'sets' ? 'gallery' : view); history.replaceState(null, '', '#lapok'); showCollectionSection(); },
});
function applyHash() {
  if (!cards) return;
  if (location.hash === '#szettek') { switchView('sets'); bottomNav.setCurrent('sets'); showCollectionSection(); }
}
addEventListener('hashchange', applyHash);

renderLanguage();
loadCollection().then(applyHash);

// Each profile is a separate collection; switching reloads the data in place.
const profileUi = mountProfiles($('profile-button'), {onChange: async () => {
  profileUi.refresh();
  data = await store.loadCollection();
  cards = data.cards;
  refreshFilterOptions();
  if (priceSnapshot) applyPrices(priceSnapshot, true);
  else render();
  animateView(4);
}});

// Offline support (not on localhost dev servers without HTTPS is fine too).
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {});
