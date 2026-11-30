// "Sets" view: completion per set, the missing cards with their price, and a wishlist.
const BASE_CODE = /^([A-Z0-9]+)-(\d{3})$/i;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// Cheapest way to own one copy: normal trend, or foil trend for foil-only cards.
export function cheapest(card, prices) {
  const [trend, trendFoil] = prices?.[card.cmid] || [];
  const options = [];
  if (card.hasNormal !== false && trend > 0) options.push(trend);
  if (card.hasFoil !== false && trendFoil > 0) options.push(trendFoil);
  return options.length ? Math.min(...options) : null;
}

export function setProgress(catalog, owned) {
  const sets = new Map();
  for (const card of catalog.cards) {
    const match = card.code.match(BASE_CODE);
    if (!match) continue;
    const set = match[1].toUpperCase();
    if (!sets.has(set)) sets.set(set, {code: set, cards: [], owned: 0});
    const entry = sets.get(set);
    entry.cards.push(card);
    if (owned.has(card.code.toUpperCase())) entry.owned++;
  }
  for (const entry of sets.values()) {
    entry.cards.sort((a, b) => a.code.localeCompare(b.code, undefined, {numeric: true}));
    entry.missing = entry.cards.filter(card => !owned.has(card.code.toUpperCase()));
  }
  return sets;
}

function missingTile(card, {prices, wished, money, t}) {
  const price = cheapest(card, prices);
  const on = wished.has(card.code);
  return `<li class="miss-tile">
    <button type="button" class="miss-open" data-code="${esc(card.code)}" aria-label="${esc(card.name)}">
      <img loading="lazy" src="${esc(card.image)}" alt="">${card.banned ? '<span class="banned-badge">BANNED</span>' : ''}
    </button>
    <button type="button" class="wish${on ? ' on' : ''}" data-wish="${esc(card.code)}" aria-pressed="${on}"
      aria-label="${esc(on ? t('wishRemove') : t('wishAdd'))}">${on ? '★' : '☆'}</button>
    <span class="miss-name">${esc(card.name)}</span>
    <span class="miss-meta">${esc(card.code)} · ${price == null ? '—' : money(price)}</span>
  </li>`;
}

export function renderSets(container, {catalog, cards, prices, wishlist, seriesNames, money, t, openSets}) {
  const owned = new Set(cards.filter(card => card.normal + card.foil > 0).map(card => card.code.toUpperCase()));
  const sets = setProgress(catalog, owned);
  const order = [...seriesNames.keys()];
  const list = [...sets.values()].sort((a, b) => {
    const ia = order.indexOf(a.code), ib = order.indexOf(b.code);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.code.localeCompare(b.code);
  });
  const byCode = new Map(catalog.cards.map(card => [card.code, card]));
  const wished = new Set(wishlist);
  const ctx = {prices, wished, money, t};

  const wishCards = wishlist.map(code => byCode.get(code)).filter(Boolean);
  const wishTotal = wishCards.reduce((sum, card) => sum + (cheapest(card, prices) || 0), 0);
  const wishBlock = `<section class="wishlist">
    <h3>★ ${esc(t('wishlist'))} <small>${wishCards.length ? `${wishCards.length}${wishTotal ? ` · ≈ ${money(wishTotal)}` : ''}` : ''}</small></h3>
    ${wishCards.length ? `<ul class="miss-grid">${wishCards.map(card => missingTile(card, ctx)).join('')}</ul>`
      : `<p class="sets-empty">${esc(t('wishEmpty'))}</p>`}
  </section>`;

  const setBlocks = list.map(set => {
    const total = set.cards.length;
    const percent = total ? Math.round(set.owned / total * 100) : 0;
    const cost = set.missing.reduce((sum, card) => sum + (cheapest(card, prices) || 0), 0);
    const unpriced = set.missing.filter(card => cheapest(card, prices) == null).length;
    const name = seriesNames.get(set.code);
    return `<details class="set-card" data-set="${esc(set.code)}"${openSets.has(set.code) ? ' open' : ''}>
      <summary>
        <span class="set-title"><strong>${esc(name || set.code)}</strong><small>${esc(set.code)}</small></span>
        <span class="set-count">${set.owned} / ${total} · <b>${percent}%</b></span>
        <span class="set-bar" style="--p:${percent}%"><span></span></span>
        <span class="set-meta">${set.missing.length
          ? esc(t('setMissing', {count: set.missing.length})) + ' · ' + esc(t('setCost', {price: money(cost)})) + (unpriced ? ' +' : '')
          : esc(t('setComplete'))}</span>
      </summary>
      ${set.missing.length ? `<ul class="miss-grid">${set.missing.map(card => missingTile(card, ctx)).join('')}</ul>` : ''}
    </details>`;
  }).join('');

  container.innerHTML = `<div class="sets">${wishBlock}
    <p class="sets-note">${esc(t('setsNote'))}</p>${setBlocks}</div>`;
}
