// Bottom navigation for phones (hidden on wider screens by CSS).
const TEXT = {
  hu: {collection: 'Gyűjtemény', scanner: 'Szkenner', sets: 'Szettek', decks: 'Deckek', profile: 'Profil', label: 'Fő navigáció'},
  en: {collection: 'Collection', scanner: 'Scanner', sets: 'Sets', decks: 'Decks', profile: 'Profile', label: 'Main navigation'},
};
const ICONS = {
  collection: '<rect x="3" y="4" width="7" height="9" rx="1.5"/><rect x="14" y="4" width="7" height="9" rx="1.5"/><path d="M3 17h18M3 20h12"/>',
  scanner: '<path d="M4 8V5a1 1 0 0 1 1-1h3m8 0h3a1 1 0 0 1 1 1v3m0 8v3a1 1 0 0 1-1 1h-3m-8 0H5a1 1 0 0 1-1-1v-3"/><rect x="8.5" y="7" width="7" height="10" rx="1.2"/>',
  sets: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5V12l6 6"/>',
  decks: '<rect x="5" y="3.5" width="11" height="15" rx="1.6"/><path d="M8.5 20.5h9a1.5 1.5 0 0 0 1.5-1.5V7"/>',
  profile: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.2-3.8 4-5.6 7.5-5.6s6.3 1.8 7.5 5.6"/>',
};
const STYLE = `
.bottom-nav { display: none; }
@media (max-width: 640px) {
  body { padding-bottom: calc(70px + env(safe-area-inset-bottom)); }
  .bottom-nav { position: fixed; z-index: 20; left: 0; right: 0; bottom: 0; display: grid; grid-template-columns: repeat(5, 1fr);
    padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); background: #0c1230f2; backdrop-filter: blur(14px);
    border-top: 1px solid #ffffff14; }
  .bottom-nav a, .bottom-nav button { display: grid; justify-items: center; gap: 2px; min-height: 52px; padding: 4px 2px; border: 0; border-radius: 14px;
    color: #bac6e2; background: none; box-shadow: none; font: 600 11px/1.2 system-ui, sans-serif; text-decoration: none; cursor: pointer; }
  .bottom-nav svg { width: 24px; height: 24px; }
  .bottom-nav [aria-current="page"] { color: #9ce9ff; background: #ffffff10; }
  .back-to-top { bottom: calc(80px + env(safe-area-inset-bottom)) !important; }
}`;

export function mountNav(current, {onSets, onCollection} = {}) {
  let lang = navigator.language?.toLowerCase().startsWith('hu') ? 'hu' : 'en';
  try { const stored = localStorage.getItem('riftbound-language'); if (stored === 'hu' || stored === 'en') lang = stored; } catch {}
  const t = TEXT[lang];
  const style = Object.assign(document.createElement('style'), {textContent: STYLE});
  document.head.append(style);
  const nav = document.createElement('nav');
  nav.className = 'bottom-nav';
  nav.setAttribute('aria-label', t.label);
  const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  nav.innerHTML = `
    <a href="./#lapok" data-nav="collection">${icon('collection')}<span>${t.collection}</span></a>
    <a href="scan.html" data-nav="scanner">${icon('scanner')}<span>${t.scanner}</span></a>
    <a href="./#szettek" data-nav="sets">${icon('sets')}<span>${t.sets}</span></a>
    <a href="decks.html" data-nav="decks">${icon('decks')}<span>${t.decks}</span></a>
    <button type="button" data-nav="profile">${icon('profile')}<span>${t.profile}</span></button>`;
  const setCurrent = name => {
    for (const el of nav.querySelectorAll('[data-nav]')) {
      if (el.dataset.nav === name) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    }
  };
  setCurrent(current);
  // On the collection page the two tabs switch views in place instead of reloading.
  if (onSets) nav.querySelector('[data-nav="sets"]').addEventListener('click', event => { event.preventDefault(); onSets(); setCurrent('sets'); });
  if (onCollection) nav.querySelector('[data-nav="collection"]').addEventListener('click', event => { event.preventDefault(); onCollection(); setCurrent('collection'); });
  nav.querySelector('[data-nav="profile"]').addEventListener('click', () => document.getElementById('profile-button')?.click());
  document.body.append(nav);
  return {setCurrent};
}
