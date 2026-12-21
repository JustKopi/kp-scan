// Shared card viewer: tap a card row → the card big, its rules text and any explanation the page adds.
// Phone: image on top, text below (scrolls). Desktop: image left, text right. Esc / × / backdrop closes.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

let dialog = null;
function ensure() {
  if (dialog) return dialog;
  dialog = document.createElement('dialog');
  dialog.className = 'card-view';
  dialog.innerHTML = `<button type="button" class="cv-close" aria-label="×">×</button>
    <div class="cv-wrap"><div class="cv-img"><img alt=""></div><div class="cv-body"></div></div>`;
  document.body.append(dialog);
  dialog.querySelector('.cv-close').addEventListener('click', () => dialog.close());
  // A tap on the dark backdrop (outside the content) closes it.
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { document.documentElement.classList.remove('cv-open'); });
  return dialog;
}

// sections: [{title, html}] already escaped by the caller; actions: [{href, text}].
export function openCard({card, subtitle = '', facts = [], sections = [], actions = [], textTitle = ''}) {
  if (!card) return;
  const d = ensure();
  const img = d.querySelector('.cv-img img');
  img.src = card.image || '';
  img.alt = card.name || '';
  d.querySelector('.cv-img').hidden = !card.image;
  const rules = String(card.text || '').trim();
  d.querySelector('.cv-body').innerHTML = `
    <h2>${esc(card.name)}</h2>
    ${subtitle ? `<p class="cv-sub">${esc(subtitle)}</p>` : ''}
    ${facts.length ? `<div class="cv-facts">${facts.map(f => `<span>${f}</span>`).join('')}</div>` : ''}
    ${sections.map(s => `<section class="cv-sec">${s.title ? `<h3>${esc(s.title)}</h3>` : ''}${s.html}</section>`).join('')}
    ${rules ? `<section class="cv-sec"><h3>${esc(textTitle)}</h3><p class="cv-rules">${esc(rules)}</p></section>` : ''}
    ${actions.length ? `<div class="cv-actions">${actions.map(a => `<a class="button" href="${esc(a.href)}" target="_blank" rel="noopener">${esc(a.text)}</a>`).join('')}</div>` : ''}`;
  d.querySelector('.cv-body').scrollTop = 0;
  document.documentElement.classList.add('cv-open');
  if (!d.open) d.showModal();
}
