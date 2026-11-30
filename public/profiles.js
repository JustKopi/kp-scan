// Profile switcher shared by the collection page and the scanner.
import * as store from './store.js';

const TEXT = {
  hu: {me: 'Én', title: 'Profilok', hint: 'Minden profilnak külön gyűjteménye és kívánságlistája van ezen az eszközön.',
    add: 'Új profil', placeholder: 'Név, pl. Anna', create: 'Létrehozás', rename: 'Átnevezés', remove: 'Törlés',
    confirmRemove: 'Biztosan törlöd „{name}” profilját és teljes gyűjteményét? Ez nem vonható vissza. (Előtte érdemes biztonsági mentést letölteni.)',
    active: 'aktív', cards: '{count} lap', close: 'Bezárás', switchTo: 'Profil: {name} – váltás'},
  en: {me: 'Me', title: 'Profiles', hint: 'Each profile has its own collection and wishlist on this device.',
    add: 'New profile', placeholder: 'Name, e.g. Anna', create: 'Create', rename: 'Rename', remove: 'Delete',
    confirmRemove: 'Delete the profile "{name}" and its whole collection? This cannot be undone. (Download a backup first.)',
    active: 'active', cards: '{count} cards', close: 'Close', switchTo: 'Profile: {name} – switch'},
};
const lang = () => {
  try { const stored = localStorage.getItem('riftbound-language'); if (stored === 'hu' || stored === 'en') return stored; } catch {}
  return navigator.language?.toLowerCase().startsWith('hu') ? 'hu' : 'en';
};
const t = (key, vars = {}) => TEXT[lang()][key].replace(/\{(\w+)\}/g, (_, k) => vars[k]);
export const profileName = profile => profile.name || t('me');

const COLORS = ['#9ce9ff', '#f4a4e5', '#ffe1a3', '#a5f0c4', '#caa4ff', '#ffa6a6'];
const colorFor = profile => COLORS[[...profile.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % COLORS.length];
const initial = profile => [...profileName(profile)][0]?.toUpperCase() || '?';

const STYLE = `
.profile-chip { display: inline-flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px 12px 4px 4px; border: 0; border-radius: 99px;
  color: inherit; background: #ffffff14; font: inherit; font-weight: 750; cursor: pointer; max-width: 100%; }
.profile-chip .avatar, .profile-row .avatar { display: inline-grid; place-items: center; flex: 0 0 auto; width: 32px; height: 32px; border-radius: 50%;
  color: #0b1030; font-weight: 850; background: var(--avatar); }
.profile-chip .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.profile-chip .caret { opacity: .7; font-size: 12px; }
.profile-dialog { width: min(440px, 94vw); padding: 16px; border: 0; border-radius: 22px; color: #fff3fa; background: #141c3b; box-shadow: 0 20px 60px #000a; }
.profile-dialog::backdrop { background: #02041099; }
.profile-dialog h2 { margin: 0; font-size: 19px; }
.profile-dialog .head { display: flex; justify-content: space-between; align-items: center; }
.profile-dialog .hint { margin: 6px 0 12px; color: #bac6e2; font-size: 14px; }
.profile-dialog button { min-height: 40px; padding: 6px 12px; border: 0; border-radius: 12px; color: inherit; font: inherit; background: #25345e; cursor: pointer; }
.profile-row { display: grid; grid-template-columns: 1fr auto auto; gap: 8px; align-items: center; padding: 8px; border-radius: 14px; }
.profile-row.active { background: #ffffff12; outline: 1px solid #9ce9ff55; }
.profile-row .pick { display: flex; gap: 10px; align-items: center; min-width: 0; text-align: left; background: none; padding: 0; box-shadow: none; }
.profile-row > button:not(.pick) { min-width: 44px; }
.profile-row .pick span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.profile-row small { display: block; color: #bac6e2; font-weight: 500; }
.profile-row .danger { background: #4a1f2a; color: #ffd0d0; }
.profile-add { display: flex; gap: 8px; margin-top: 12px; }
.profile-add input { flex: 1; min-width: 0; min-height: 42px; padding: 6px 12px; border: 0; border-radius: 12px; color: inherit; font: inherit; background: #0b1130; }
.profile-add button { background: linear-gradient(135deg, #63c9ef, #a98bff); color: #0b1030; font-weight: 750; }
`;

function countCards(id) {
  try {
    const key = 'kopi-collection-v1' + (id === 'main' ? '' : ':' + id);
    const value = JSON.parse(localStorage.getItem(key) || 'null');
    if (!value) return id === 'main' ? null : 0;
    return Object.values(value.cards || {}).reduce((sum, c) => sum + (c.normal || 0) + (c.foil || 0), 0);
  } catch { return null; }
}

export function mountProfiles(button, {onChange = () => location.reload()} = {}) {
  if (!document.getElementById('profile-style')) {
    const style = Object.assign(document.createElement('style'), {id: 'profile-style', textContent: STYLE});
    document.head.append(style);
  }
  button.classList.add('profile-chip');
  const dialog = document.createElement('dialog');
  dialog.className = 'profile-dialog';
  document.body.append(dialog);

  const renderButton = () => {
    const profile = store.activeProfile();
    button.style.setProperty('--avatar', colorFor(profile));
    button.innerHTML = '';
    const avatar = Object.assign(document.createElement('span'), {className: 'avatar', textContent: initial(profile)});
    const name = Object.assign(document.createElement('span'), {className: 'name', textContent: profileName(profile)});
    const caret = Object.assign(document.createElement('span'), {className: 'caret', textContent: '▾'});
    button.append(avatar, name, caret);
    button.setAttribute('aria-label', t('switchTo', {name: profileName(profile)}));
  };

  const renderDialog = () => {
    const {active, list} = store.profiles();
    dialog.innerHTML = `<div class="head"><h2></h2><button type="button" class="close" aria-label="">×</button></div><p class="hint"></p><div class="rows"></div>
      <form class="profile-add"><input name="name" maxlength="40" required><button type="submit"></button></form>`;
    dialog.querySelector('h2').textContent = t('title');
    dialog.querySelector('.close').setAttribute('aria-label', t('close'));
    dialog.querySelector('.hint').textContent = t('hint');
    dialog.querySelector('input').placeholder = t('placeholder');
    dialog.querySelector('form button').textContent = t('create');
    const rows = dialog.querySelector('.rows');
    for (const profile of list) {
      const row = document.createElement('div');
      row.className = 'profile-row' + (profile.id === active ? ' active' : '');
      row.style.setProperty('--avatar', colorFor(profile));
      const count = countCards(profile.id);
      const pick = document.createElement('button');
      pick.type = 'button'; pick.className = 'pick';
      pick.innerHTML = '<span class="avatar"></span><span><b></b><small></small></span>';
      pick.querySelector('.avatar').textContent = initial(profile);
      pick.querySelector('b').textContent = profileName(profile);
      pick.querySelector('small').textContent = [profile.id === active ? t('active') : '', count != null ? t('cards', {count}) : ''].filter(Boolean).join(' · ');
      pick.onclick = () => {
        if (profile.id !== active) { store.switchProfile(profile.id); dialog.close(); onChange(); }
        else dialog.close();
      };
      const rename = Object.assign(document.createElement('button'), {type: 'button', textContent: '✎', title: t('rename')});
      rename.setAttribute('aria-label', t('rename'));
      rename.onclick = () => {
        const name = prompt(t('rename'), profileName(profile));
        if (name && name.trim()) { store.renameProfile(profile.id, name); renderDialog(); renderButton(); }
      };
      const remove = Object.assign(document.createElement('button'), {type: 'button', className: 'danger', textContent: '🗑', title: t('remove')});
      remove.setAttribute('aria-label', t('remove'));
      remove.disabled = list.length < 2;
      remove.onclick = () => {
        if (!confirm(t('confirmRemove', {name: profileName(profile)}))) return;
        const wasActive = profile.id === active;
        store.deleteProfile(profile.id);
        if (wasActive) { dialog.close(); onChange(); } else renderDialog();
      };
      row.append(pick, rename, remove);
      rows.append(row);
    }
    dialog.querySelector('.close').onclick = () => dialog.close();
    dialog.querySelector('form').onsubmit = event => {
      event.preventDefault();
      const name = new FormData(event.target).get('name');
      if (!String(name).trim()) return;
      store.addProfile(name);
      dialog.close();
      onChange();
    };
  };

  button.addEventListener('click', () => { renderDialog(); dialog.showModal(); });
  dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  renderButton();
  return {refresh: renderButton};
}
