import {CARD_ASPECT, ScanTracker, describe, foilSignal, matchGuide, presence} from './core.js';
import {loadIndex} from './index-builder.js';
import {collectorStrip, loadOcr, nameStrip, readText} from './ocr.js';
import {matchCollector, matchName, pickByText, textCanDecide} from './ocr-match.js';
import * as store from '../store.js';
import {mountProfiles, profileName} from '../profiles.js';
import {mountNav} from '../nav.js';
mountNav('scanner');
import {detectCards, detectInGuide, loadOpenCV, recognise} from './multi.js';
import {loadAi} from './ai.js';

const $ = id => document.getElementById(id);

/* ---------- text ---------- */
const TEXT = {
  hu: {
    back: '← Gyűjtemény', modeSingle: 'Egyesével', modeMulti: 'Több lap', title: 'Kártyaszkenner',
    startText: 'A lapokat a telefon ismeri fel, és azonnal bekerülnek a gyűjteményedbe.',
    preparing: 'Előkészítés…', start: 'Kamera indítása',
    finishAuto: 'Auto', finishNormal: 'Normál', finishFoil: 'Foil', capture: 'Fotó készítése', pickPhoto: 'Fotó feltöltése',
    multiTip: 'Tedd a lapokat egymástól kicsit távolabb, egyszínű, a lapoktól elütő háttérre.',
    discard: 'Elvetés', session: 'Ebben a menetben', sessionEmpty: 'Még nincs beolvasott lap.',
    searchTitle: 'Lap hozzáadása kézzel', searchPlaceholder: 'Név vagy kód…', settings: 'Beállítások',
    sensitivity: 'Felismerési szigor', sensitivityHelp: 'Magasabb érték: kevesebb téves találat, de több lapot kell újra odatartani.',
    foilSensitivity: 'Foil-felismerés küszöbe', sound: 'Hang', debug: 'Pontszámok mutatása',
    loadingCatalog: 'Kártyakatalógus betöltése…', downloadingIndex: 'Felismerési adatok letöltése… {percent}%',
    ready: '{count} lap felismerésre kész.', failedImages: '{count} lapnak nem volt elérhető képe, ezeket kézzel add hozzá.',
    loadFailed: 'Nem sikerült betölteni a katalógust. Ellenőrizd a netet, és töltsd újra az oldalt.',
    cameraFailed: 'Nem érem el a kamerát. Engedélyezd a böngészőben, és próbáld újra.',
    holdCard: 'Tartsd a lapot a keretbe', looking: 'Felismerés…', removeCard: 'Kész · jöhet a következő lap',
    added: 'Hozzáadva', normal: 'normál', foil: 'foil',
    saved: 'Mentve ezen az eszközön', saveFailed: 'Nem sikerült menteni (tele a tárhely?)',
    undo: 'Visszavonás', variantsQ: 'Hasonló változat:', processing: 'Lapok keresése a képen…',
    multiTitle: '{found} lapot találtam · {ok} felismerve', multiAdd: '{count} lap hozzáadása', multiNone: 'Nincs felismert lap',
    notRecognised: 'Nem ismertem fel – szkenneld egyesével', unsure: 'Nem biztos – koppints a helyesre',
    noCards: 'Nem találtam lapot a képen. Próbáld világosabb, egyszínű háttéren, kicsit távolabbról.',
    cvFailed: 'A többlapos felismerő nem töltött be (OpenCV). Az egyesével szkennelés működik.',
    multiMissing: 'Ha egy lapot nem jelöltem be a képen, azt nem találtam – azt szkenneld egyesével.',
    noMatches: 'Nincs találat',
    searchShort: 'Kézi hozzáadás', helpShort: 'Tippek',
    engine: 'Felismerő motor', engineClassic: 'Klasszikus (gyors)', engineAi: 'AI modell (kísérleti, ~25 MB)',
    edges: 'Lapszél-keresés és kiegyenesítés', edgesHelp: 'Megkeresi a lap szélét és kiegyenesíti a ferde lapot, mielőtt felismeri.',
    aiLoading: 'AI modell betöltése (csak először, ~25 MB)…', aiReady: 'AI modell kész.', aiFailed: 'Az AI modell nem töltött be – a klasszikus motor fut.',
    tooDark: 'Túl sötét – több fény kell', noCard: 'Nincs lap a keretben', byName: 'név alapján', pause: 'Szünet', resume: 'Folytatás', pausedText: 'Szünet – koppints a folytatáshoz',
    ocrLoading: 'Szövegfelismerő betöltése (csak először)…', ocrReading: 'Kód olvasása…', byCode: 'kód alapján',
    scanningFor: 'Ide szkennelsz:', profileNow: 'Most ide szkennelsz: {name}',
    foilLearned: 'Automatikusan hangolva {count} lapod alapján (a javításaidból tanul).', foilManual: 'Kézzel beállítva.', foilAuto: 'Tanuljon a javításaimból',
    notThis: '✕ Nem ez', next: 'Tovább', nextCard: 'Következő lap', pressNext: 'Tedd be a következő lapot, és nyomd meg: Következő lap',
    advance: 'Következő lap beolvasása', advanceAuto: 'Automatikusan (ajánlott)', advanceButton: 'Gombnyomásra',
    advanceHelp: 'Automatikusan: ha kicserélted vagy kivetted a lapot, a következőt magától olvassa. Gombnyomásra: minden lap után a Következő lap gombra (vagy szóközre) olvassa a keretben lévőt.', confirmDelay: 'Megerősítő kép ideje (mp)', undone: 'Visszavonva',
    helpTitle: 'Így ismeri fel a legjobban', helpSingle: 'Egyesével', helpMulti: 'Több lap egy fotón',
    tipFill: 'A lap kitölti a keretet, a négy sarka a keret sarkainál.', tipWhole: 'Az egész lap látszik a szélével együtt, nem takarja ujj.',
    tipFlat: 'Egyenesen, szemből – ne döntsd meg.', tipLight: 'Egyenletes fény, csillanás nélkül. Tokos lapnál dönts egy picit, amíg eltűnik a tükröződés.',
    tipHold: 'Tartsd meg egy pillanatra, amíg pittyen, aztán jöhet a következő.',
    badSmall: 'Túl kicsi / messze', badTilted: 'Ferde, lelóg a keretről', badGlare: 'Csillanás a képen',
    tipPlain: 'Egyszínű, a lapoktól elütő háttér: világos asztal, fehér lap vagy egy terítő.', tipGap: 'Legalább 1 cm hézag a lapok között, ne érjenek össze, ne fedjék egymást.',
    tipAbove: 'Fotózz felülről, a telefon legyen párhuzamos az asztallal.', tipCount: 'Egyszerre 4–9 lap a legjobb, hogy elég nagyok legyenek a képen.',
    tipCheck: 'Utána nézd át a listát: a sárga és piros keretes lapokat javítsd vagy szkenneld egyesével.',
    badOverlap: 'Egymásra lógnak', badPattern: 'Mintás háttér, összeérnek', badAngle: 'Oldalról fotózva',
  },
  en: {
    back: '← Collection', modeSingle: 'One by one', modeMulti: 'Many cards', title: 'Card scanner',
    startText: 'Your phone recognises the cards and adds them to your collection right away.',
    preparing: 'Preparing…', start: 'Start camera',
    finishAuto: 'Auto', finishNormal: 'Normal', finishFoil: 'Foil', capture: 'Take photo', pickPhoto: 'Upload photo',
    multiTip: 'Leave small gaps between cards and use a plain background that contrasts with them.',
    discard: 'Discard', session: 'This session', sessionEmpty: 'No cards scanned yet.',
    searchTitle: 'Add a card manually', searchPlaceholder: 'Name or code…', settings: 'Settings',
    sensitivity: 'Recognition strictness', sensitivityHelp: 'Higher: fewer wrong matches, but more cards need a second try.',
    foilSensitivity: 'Foil detection threshold', sound: 'Sound', debug: 'Show scores',
    loadingCatalog: 'Loading the card catalogue…', downloadingIndex: 'Downloading recognition data… {percent}%',
    ready: '{count} cards ready to recognise.', failedImages: '{count} cards had no usable image; add those manually.',
    loadFailed: 'Could not load the catalogue. Check your connection and reload.',
    cameraFailed: 'Cannot access the camera. Allow it in the browser and try again.',
    holdCard: 'Hold a card inside the frame', looking: 'Recognising…', removeCard: 'Done · next card',
    added: 'Added', normal: 'normal', foil: 'foil',
    saved: 'Saved on this device', saveFailed: 'Could not save (storage full?)',
    undo: 'Undo', variantsQ: 'Similar version:', processing: 'Finding cards in the photo…',
    multiTitle: 'Found {found} cards · {ok} recognised', multiAdd: 'Add {count} cards', multiNone: 'No recognised cards',
    notRecognised: 'Not recognised – scan it on its own', unsure: 'Not sure – tap the right one',
    noCards: 'No cards found. Try a brighter, plain background and a bit more distance.',
    cvFailed: 'The multi-card detector (OpenCV) failed to load. One-by-one scanning still works.',
    multiMissing: 'Any card not outlined in the photo was not found – scan it on its own.',
    noMatches: 'No matches',
    searchShort: 'Add manually', helpShort: 'Tips',
    engine: 'Recognition engine', engineClassic: 'Classic (fast)', engineAi: 'AI model (experimental, ~25 MB)',
    edges: 'Find card edges and straighten', edgesHelp: 'Finds the card outline and straightens a tilted card before recognising it.',
    aiLoading: 'Loading the AI model (first time only, ~25 MB)…', aiReady: 'AI model ready.', aiFailed: 'The AI model did not load – the classic engine is running.',
    tooDark: 'Too dark – more light please', noCard: 'No card in the frame', byName: 'by name', pause: 'Pause', resume: 'Resume', pausedText: 'Paused – tap to resume',
    ocrLoading: 'Loading text recognition (first time only)…', ocrReading: 'Reading the code…', byCode: 'by code',
    scanningFor: 'Scanning into:', profileNow: 'Now scanning into: {name}',
    foilLearned: 'Tuned automatically from {count} of your cards (learns from your corrections).', foilManual: 'Set manually.', foilAuto: 'Learn from my corrections',
    notThis: '✕ Not this', next: 'Next', nextCard: 'Next card', pressNext: 'Put the next card in, then press Next card',
    advance: 'Reading the next card', advanceAuto: 'Automatically (recommended)', advanceButton: 'With a button',
    advanceHelp: 'Automatically: once you swap or take out the card, the next one is read on its own. With a button: after each card, press Next card (or Space) to read the card in the frame.', confirmDelay: 'Confirmation time (s)', undone: 'Undone',
    helpTitle: 'How to get the best recognition', helpSingle: 'One by one', helpMulti: 'Many cards in one photo',
    tipFill: 'The card fills the frame, its corners at the frame corners.', tipWhole: 'The whole card is visible including its border, no fingers over it.',
    tipFlat: 'Straight on – do not tilt it.', tipLight: 'Even light without glare. For sleeved cards tilt slightly until the reflection disappears.',
    tipHold: 'Hold it for a moment until it beeps, then the next one.',
    badSmall: 'Too small / far', badTilted: 'Tilted, outside the frame', badGlare: 'Glare on the card',
    tipPlain: 'Plain background that contrasts with the cards: a light table, white paper or a cloth.', tipGap: 'At least 1 cm between cards; no touching, no overlapping.',
    tipAbove: 'Shoot from directly above, phone parallel to the table.', tipCount: '4–9 cards per photo works best, so each is large enough.',
    tipCheck: 'Then check the list: fix the yellow and red ones or scan them one by one.',
    badOverlap: 'Overlapping', badPattern: 'Patterned background, touching', badAngle: 'Shot from the side',
  },
};
let lang = 'hu';
try { lang = localStorage.getItem('riftbound-language') || (navigator.language?.startsWith('hu') ? 'hu' : 'en'); } catch {}
if (!TEXT[lang]) lang = 'hu';
const t = (key, vars = {}) => (TEXT[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k]);
function applyText() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-tp]')) el.placeholder = t(el.dataset.tp);
  $('lang').textContent = lang.toUpperCase();
  if (ready) $('start-button').textContent = t('start');
  renderSession();
  if (multiState) renderMulti();
}

/* ---------- settings ---------- */
const settings = {threshold: 0.55, margin: 0.05, foil: 0.5, delay: 3, sound: true, debug: false, finishMode: 'auto', version: 2, engine: 'classic', edges: true, advance: 'auto'};
try {
  const saved = JSON.parse(localStorage.getItem('kopi-scan-settings') || '{}');
  // v1 defaulted to a 1.5 s confirmation; the new default is 3 s.
  if (!saved.version && saved.delay === 1.5) delete saved.delay;
  Object.assign(settings, saved, {version: 2});
} catch {}
const saveSettings = () => { try { localStorage.setItem('kopi-scan-settings', JSON.stringify(settings)); } catch {} };

/* ---------- state ---------- */
let catalog = new Map();
let matcher = null;
let ready = false;
let mode = 'single';
let stream = null;
let running = false;
let tracker = new ScanTracker({threshold: settings.threshold, margin: settings.margin, manual: settings.advance === 'button'});
let multiState = null;
const session = []; // newest first: {key, code, finish, auto, opIds, status, variants}

/* ---------- feedback ---------- */
let audio;
function beep(kind = 'ok') {
  if (navigator.vibrate) navigator.vibrate(kind === 'ok' ? 35 : [20, 40, 20]);
  if (!settings.sound) return;
  try {
    audio ||= new AudioContext();
    const osc = audio.createOscillator(), gain = audio.createGain();
    osc.frequency.value = kind === 'ok' ? 1320 : kind === 'foil' ? 1760 : 440;
    gain.gain.setValueAtTime(0.0001, audio.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.25, audio.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.13);
    osc.connect(gain).connect(audio.destination);
    osc.start(); osc.stop(audio.currentTime + 0.14);
  } catch {}
}

function flash(card, finish) {
  const el = $('flash');
  el.hidden = false;
  el.className = 'flash' + (finish === 'foil' ? ' foil' : '');
  el.innerHTML = '';
  const img = new Image(); img.src = card.image; img.alt = '';
  const text = document.createElement('span');
  text.textContent = `✓ ${card.name} · ${t(finish)}`;
  el.append(img, text);
  el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
}

/* ---------- saving (on this device) ---------- */
// Writes are chained so quick scans never race each other.
let saving = Promise.resolve();
let pendingWrites = 0, syncError = null;
const newOpId = () => Date.now().toString(36) + Math.random().toString(36).slice(2);

function enqueue(code, finish, delta, profileId = store.activeProfile().id) {
  const opId = newOpId();
  pendingWrites++;
  saving = saving.then(() => store.applyOps([{code, finish, delta}], profileId))
    .then(() => { syncError = null; }, () => { syncError = 'saveFailed'; })
    .finally(() => { pendingWrites--; renderSync(); });
  return opId;
}

function itemStatus() {
  return syncError ? 'error' : pendingWrites ? 'pending' : 'saved';
}

function renderSync() {
  const el = $('sync-status');
  el.classList.toggle('error', Boolean(syncError));
  el.textContent = syncError ? t(syncError) : session.length ? t('saved') + ' ✓' : '';
}

/* ---------- session list ---------- */
function decideFinish(card, signal) {
  if (card.hasFoil === false) return {finish: 'normal', auto: false};
  if (card.hasNormal === false) return {finish: 'foil', auto: false};
  if (settings.finishMode !== 'auto') return {finish: settings.finishMode, auto: false};
  return {finish: signal > settings.foil ? 'foil' : 'normal', auto: true};
}

function addCard(code, {finish, auto = false, variants = [], signal = null}) {
  const card = catalog.get(code);
  if (!card) return;
  const profile = store.activeProfile().id;
  const opId = enqueue(code, finish, 1, profile);
  session.unshift({key: opId, code, finish, auto, autoSource: auto, opIds: [opId], variants, signal, profile, at: new Date()});
  renderSession();
}

/* ---------- foil learning: corrections tune the Auto threshold ---------- */
const FOIL_KEY = 'kopi-foil-samples';
function foilSamples() {
  try { return JSON.parse(localStorage.getItem(FOIL_KEY) || '[]'); } catch { return []; }
}
function learnFoil(item) {
  if (item.recorded || item.signal == null || !item.autoSource) return;
  item.recorded = true;
  const samples = [...foilSamples(), {s: Number(item.signal.toFixed(3)), foil: item.finish === 'foil'}].slice(-300);
  try { localStorage.setItem(FOIL_KEY, JSON.stringify(samples)); } catch {}
  tuneFoil();
}
// Threshold with the fewest mistakes on what the user confirmed or corrected.
export function bestFoilThreshold(samples) {
  const foils = samples.filter(x => x.foil).length, normals = samples.length - foils;
  if (foils < 3 || normals < 3) return null;
  const candidates = [...new Set(samples.map(x => x.s))].sort((a, b) => a - b);
  let best = null, bestErrors = Infinity;
  for (let i = 0; i <= candidates.length; i++) {
    const th = i === 0 ? candidates[0] - 0.01 : i === candidates.length ? candidates.at(-1) + 0.01 : (candidates[i - 1] + candidates[i]) / 2;
    const errors = samples.filter(x => (x.s > th) !== x.foil).length;
    if (errors < bestErrors || (errors === bestErrors && th > best)) { best = th; bestErrors = errors; }
  }
  return Math.min(0.95, Math.max(0.05, best));
}
function tuneFoil() {
  const samples = foilSamples();
  const tuned = settings.foilManual ? null : bestFoilThreshold(samples);
  if (tuned != null) { settings.foil = Number(tuned.toFixed(2)); saveSettings(); }
  if ($('set-foil')) { $('set-foil').value = settings.foil; $('out-foil').textContent = settings.foil.toFixed(2); }
  if ($('foil-learned')) $('foil-learned').textContent = settings.foilManual ? t('foilManual') : t('foilLearned', {count: samples.length});
}
// Cards left untouched count as confirmed when the user leaves the page.
addEventListener('pagehide', () => { for (const item of session) learnFoil(item); });
document.addEventListener('visibilitychange', () => { if (document.hidden) for (const item of session) learnFoil(item); });

function changeItem(item, {code = item.code, finish = item.finish}) {
  if (code === item.code && finish === item.finish) return;
  const finishChanged = finish !== item.finish;
  item.opIds.push(enqueue(item.code, item.finish, -1, item.profile), enqueue(code, finish, 1, item.profile));
  if (code !== item.code) item.variants = [item.code, ...item.variants.filter(v => v !== code)];
  Object.assign(item, {code, finish, auto: false});
  if (finishChanged) learnFoil(item);
  renderSession();
}

function undoItem(item) {
  textNext = {rejected: item.code}; // read the code on the next scan
  tracker.hold(); // not again right away: the next read starts once the card is taken out
  item.recorded = true; // a wrong card says nothing about foil
  enqueue(item.code, item.finish, -1, item.profile);
  session.splice(session.indexOf(item), 1);
  renderSession();
}

function cardLine(card, code) {
  return `${code} · ${card.rarity || ''}`.trim();
}

function renderSession() {
  const list = $('session-list');
  list.replaceChildren(...session.slice(0, 200).map(item => {
    const card = catalog.get(item.code) || {name: item.code};
    const li = $('item-template').content.firstElementChild.cloneNode(true);
    li.dataset.status = itemStatus();
    li.querySelector('img').src = card.image || '';
    li.querySelector('strong').textContent = card.name;
    li.querySelector('small').textContent = item.at.toLocaleTimeString(lang === 'hu' ? 'hu-HU' : 'en-GB') + ' · ' + cardLine(card, item.code)
      + (settings.debug && item.signal != null ? ` · foil ${item.signal.toFixed(2)}` : '');
    const chip = li.querySelector('.finish');
    chip.textContent = t(item.finish);
    chip.classList.toggle('foil', item.finish === 'foil');
    chip.classList.toggle('auto', item.auto);
    const bothFinishes = card.hasNormal !== false && card.hasFoil !== false;
    chip.disabled = !bothFinishes;
    chip.onclick = () => changeItem(item, {finish: item.finish === 'foil' ? 'normal' : 'foil'});
    li.querySelector('.undo').onclick = () => undoItem(item);
    li.querySelector('.undo').setAttribute('aria-label', t('undo'));
    if (item.variants.length) {
      const box = document.createElement('div');
      box.className = 'variants';
      box.append(t('variantsQ'));
      for (const code of item.variants) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = code;
        b.onclick = () => changeItem(item, {code});
        box.append(b);
      }
      li.append(box);
    }
    return li;
  }));
  $('session-count').textContent = session.length;
  renderSync();
}

/* ---------- camera ---------- */
async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}},
    });
  } catch {
    $('start-text').textContent = t('cameraFailed');
    return false;
  }
  const video = $('video');
  video.srcObject = stream;
  await video.play().catch(() => {});
  const track = stream.getVideoTracks()[0];
  const caps = track.getCapabilities?.() || {};
  if (caps.focusMode?.includes('continuous')) track.applyConstraints({advanced: [{focusMode: 'continuous'}]}).catch(() => {});
  $('torch').hidden = !caps.torch;
  $('start').hidden = true;
  running = true;
  startEdgeEngine();
  startAiEngine();
  // Fetch the text recogniser in the background so the first unclear card does not wait.
  setTimeout(() => loadOcr().catch(() => {}), 4000);
  loop();
  return true;
}

let torchOn = false;
$('torch').onclick = async () => {
  const track = stream?.getVideoTracks()[0];
  if (!track) return;
  torchOn = !torchOn;
  await track.applyConstraints({advanced: [{torch: torchOn}]}).catch(() => { torchOn = false; });
  $('torch').classList.toggle('on', torchOn);
};

// Map the on-screen guide to video pixels (the video is drawn with object-fit: cover).
function guideInVideo() {
  const video = $('video');
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return null;
  const box = video.getBoundingClientRect(), guide = $('guide').getBoundingClientRect();
  const scale = Math.max(box.width / vw, box.height / vh);
  const ox = (box.width - vw * scale) / 2, oy = (box.height - vh * scale) / 2;
  return {
    x: (guide.left - box.left - ox) / scale, y: (guide.top - box.top - oy) / scale,
    w: guide.width / scale, h: guide.height / scale, vw, vh,
  };
}

const CROP_W = 200, MARGIN = 0.12; // 200 px keeps detail when the card fills only ~70% of the guide
const crop = document.createElement('canvas');
const cropContext = crop.getContext('2d', {willReadFrequently: true});

function grabGuide() {
  const g = guideInVideo();
  if (!g) return null;
  let rx = g.x - g.w * MARGIN, ry = g.y - g.h * MARGIN, rw = g.w * (1 + 2 * MARGIN), rh = g.h * (1 + 2 * MARGIN);
  const x0 = Math.max(0, rx), y0 = Math.max(0, ry);
  const x1 = Math.min(g.vw, rx + rw), y1 = Math.min(g.vh, ry + rh);
  rx = x0; ry = y0; rw = x1 - x0; rh = y1 - y0;
  if (rw < 20 || rh < 20) return null;
  const k = CROP_W / rw;
  crop.width = CROP_W;
  crop.height = Math.round(rh * k);
  cropContext.drawImage($('video'), rx, ry, rw, rh, 0, 0, crop.width, crop.height);
  const {data} = cropContext.getImageData(0, 0, crop.width, crop.height);
  return {
    img: {data, width: crop.width, height: crop.height},
    guide: {x: (g.x - rx) * k, y: (g.y - ry) * k, w: g.w * k, h: g.h * k},
    videoGuide: g,
  };
}

let busy = false;
function loop() {
  if (!running) return;
  const video = $('video');
  const next = () => video.requestVideoFrameCallback ? video.requestVideoFrameCallback(loop) : setTimeout(loop, 66);
  if (mode !== 'single' || paused || busy || reading || !matcher || document.hidden) { next(); return; }
  busy = true;
  try {
    if (confirming) observeFrame();
    else processFrame();
  } finally { busy = false; next(); }
}

// While the confirmation shows nothing new is read: the tracker only follows whether the card
// in the guide is still the same one (moved or slid over to a neighbour → it is released, and
// the new card is read once the confirmation is gone).
function observeFrame() {
  const frame = grabGuide();
  if (!frame) return;
  const here = presence(frame.img, frame.guide).present;
  tracker.observe(here ? bestDecision(frame) : null, here);
}

// Engine 1: edge detection + perspective correction (OpenCV, loaded in the background).
// When the card's outline is clear, the straightened card is matched directly; the
// guide-based search remains the fallback and the tie-breaker.
let edgeCv = null, edgeLoading = false;
function startEdgeEngine() {
  if (!settings.edges || edgeCv || edgeLoading) return;
  edgeLoading = true;
  loadOpenCV().then(({cv}) => { edgeCv = cv; }).catch(() => {}).finally(() => { edgeLoading = false; });
}
function edgeDecision(frame) {
  if (!settings.edges || !edgeCv) return null;
  const card = detectInGuide(edgeCv, frame.img, frame.guide);
  if (!card) return null;
  const [{decision}] = recognise(matcher, [card]);
  if (decision) decision.method = 'edge';
  return decision;
}
// Engine 2 (experimental): the AI model. It needs ~0.2–0.5 s per picture, so frames are
// analysed one at a time and the result goes through the same tracker as the classic engine.
let ai = null, aiBusy = false, aiStatus = '';
const aiCanvas = document.createElement('canvas');
aiCanvas.width = 160; aiCanvas.height = 224;
const aiContext = aiCanvas.getContext('2d', {willReadFrequently: true});
function startAiEngine() {
  if (settings.engine !== 'ai' || ai || aiStatus === 'loading') return;
  aiStatus = 'loading'; renderEngineStatus();
  loadAi().then(loaded => { ai = loaded; aiStatus = 'ready'; tracker = engineTracker(); })
    .catch(() => { aiStatus = 'failed'; }).finally(renderEngineStatus);
}
function engineTracker() {
  const aiOn = settings.engine === 'ai' && ai;
  const manual = settings.advance === 'button';
  return new ScanTracker(aiOn ? {threshold: ai.index.threshold, margin: ai.index.margin, confirmFrames: 1, manual}
    : {threshold: settings.threshold, margin: settings.margin, manual});
}
function renderEngineStatus() {
  const box = $('engine-status');
  if (!box) return;
  box.textContent = settings.engine !== 'ai' ? '' : t({loading: 'aiLoading', ready: 'aiReady', failed: 'aiFailed'}[aiStatus] || 'aiLoading');
}
async function aiFrame(frame) {
  if (aiBusy) return;
  aiBusy = true;
  try {
    // The straightened card when its outline is visible, otherwise the guide area of the video.
    const edge = settings.edges && edgeCv ? detectInGuide(edgeCv, frame.img, frame.guide) : null;
    let picture = edge?.image;
    if (!picture) {
      const g = frame.videoGuide;
      aiContext.drawImage($('video'), g.x, g.y, g.w, g.h, 0, 0, aiCanvas.width, aiCanvas.height);
      picture = aiContext.getImageData(0, 0, aiCanvas.width, aiCanvas.height);
    }
    const vector = await ai.run(picture);
    if (!running || paused || settings.engine !== 'ai') return;
    const query = describe(frame.img, frame.guide.x, frame.guide.y, frame.guide.w, frame.guide.h, 0);
    const ranked = ai.index.rank(vector, 10).map(entry => ({...entry, query, row: matcher.rowsFor([entry.code])[0] ?? 0}));
    const decision = matcher.decide(ranked);
    if (decision) decision.method = 'ai';
    handleDecision(frame, decision);
  } catch (error) {
    console.warn('AI engine', error);
  } finally { aiBusy = false; }
}

function bestDecision(frame) {
  const edge = edgeDecision(frame);
  if (edge && edge.score >= settings.threshold && edge.margin >= settings.margin) return edge;
  const guided = matchGuide(matcher, frame.img, frame.guide);
  if (edge && (!guided || edge.score > guided.score)) return edge;
  return guided;
}

function setHint(text) { if ($('hint').textContent !== text) $('hint').textContent = text; }

let stuckSince = 0, lastTextTry = 0;
function processFrame() {
  const frame = grabGuide();
  if (!frame) return;
  // No card in the frame (dark, empty mat, blur): never guess.
  const here = presence(frame.img, frame.guide);
  if (!here.present) {
    tracker.push(null, false);
    stuckSince = 0;
    $('guide').dataset.state = 'idle';
    if (tracker.waiting) { setHint(t('pressNext')); return; }
    setHint(t(here.mean < 28 ? 'tooDark' : 'noCard') + (settings.debug ? ` · ${here.mean.toFixed(0)}/${here.std.toFixed(0)}/${here.edges.toFixed(1)}` : ''));
    return;
  }
  if (settings.engine === 'ai' && ai) { aiFrame(frame); return; }
  handleDecision(frame, bestDecision(frame));
}

function handleDecision(frame, decision) {
  const result = tracker.push(decision, true); // the guide is not empty here
  $('guide').dataset.state = result.state;
  const debug = settings.debug && decision ? ` · ${decision.code} ${decision.score.toFixed(2)}/${decision.margin.toFixed(2)}` : '';
  if (result.state === 'accepted') {
    stuckSince = 0;
    const signal = foilSignal(matcher, result.decision.row, result.queries);
    if (needsText(result.decision)) { resolveWithText(result.decision, signal, frame.videoGuide); return; }
    commitScan(result.decision.code, result.decision, signal, null);
    setHint(lockedHint() + debug);
    return;
  }
  if (result.state === 'locked') { stuckSince = 0; setHint(lockedHint() + debug); return; }
  // A card is there but the picture does not settle: read its name and code instead.
  const now = performance.now();
  stuckSince ||= now;
  if (decision && now - stuckSince > 1800 && now - lastTextTry > 3500) {
    lastTextTry = now;
    lookupByText(decision, frame.videoGuide);
    return;
  }
  setHint(t(result.state === 'idle' ? 'holdCard' : 'looking') + debug);
}

// The card rectangle in video pixels, from the guide and the scale that matched best.
function cardInVideo(guide, scale = 1) {
  const w = guide.w * scale, h = guide.h * scale;
  return {x: guide.x + (guide.w - w) / 2, y: guide.y + (guide.h - h) / 2, w, h};
}

async function waitForOcr() {
  const slow = setTimeout(() => setHint(t('ocrLoading')), 400);
  try {
    await Promise.race([loadOcr(), new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), 15000))]);
  } finally { clearTimeout(slow); }
}

// Whole-catalogue lookup by the printed code, then by the card name.
async function lookupByText(decision, videoGuide) {
  reading = true;
  let codes = [], method = null;
  try {
    await waitForOcr();
    setHint(t('ocrReading'));
    const card = cardInVideo(videoGuide || guideInVideo(), decision.scale);
    const cards = [...catalog.values()];
    const codeText = await readText(collectorStrip($('video'), card), {kind: 'code'});
    codes = matchCollector(codeText, cards);
    method = codes.length ? 'text' : null;
    if (!codes.length) {
      const nameText = await readText(nameStrip($('video'), card), {kind: 'name'});
      const named = matchName(nameText, cards);
      if (named) { codes = named.codes; method = 'name'; }
      if (settings.debug) setHint('OCR: ' + (codeText + ' | ' + nameText).replace(/\s+/g, ' ').trim().slice(0, 50));
    }
  } catch { /* text recognition unavailable */ }
  reading = false;
  if (!codes.length) { setHint(t('looking')); return; }
  // Several printings share a code or name: the picture picks among them.
  const ranked = matcher.rank([decision.query], matcher.rowsFor(codes), codes.length);
  const code = ranked[0]?.code || codes[0];
  const row = matcher.rowsFor([code])[0];
  const signal = row == null ? 0 : foilSignal(matcher, row, [decision.query]);
  tracker.hold(code, decision.query); // read from the text: wait until this card is swapped or taken out
  stuckSince = 0;
  commitScan(code, {code, variants: codes.filter(c => c !== code), closeVariants: [], candidates: []}, signal, method);
}

/* ---------- pause ---------- */
let paused = false;
function setPaused(value) {
  paused = value;
  $('pause').setAttribute('aria-pressed', String(paused));
  $('pause').textContent = paused ? '▶' : '⏸';
  $('pause').setAttribute('aria-label', t(paused ? 'resume' : 'pause'));
  $('paused').hidden = !paused;
  if (paused) { tracker.push(null); stuckSince = 0; setHint(''); }
  else setHint(t('holdCard'));
}
$('pause').onclick = () => setPaused(!paused);
$('paused').onclick = () => setPaused(false);

/* ---------- confirmation: nothing new is read while it shows ---------- */
let confirming = null;
function showConfirm(item, card, method = null) {
  if (!(settings.delay > 0)) { flash(card, item.finish); return; }
  clearTimeout(confirming?.timer);
  const el = $('confirm');
  el.classList.toggle('foil', item.finish === 'foil');
  $('confirm-image').src = card.image;
  $('confirm-image').alt = card.name;
  $('confirm-name').textContent = card.name;
  $('confirm-meta').textContent = (`${item.code} · ${card.rarity || ''} · ${t(item.finish)}`.replace(' ·  ·', ' ·'))
    + (method === 'text' ? ' · ' + t('byCode') : method === 'name' ? ' · ' + t('byName') : '')
    + (card.banned ? ' · ⛔ BANNED' : '');
  $('confirm-next').textContent = t(tracker.manual ? 'nextCard' : 'next');
  el.hidden = false;
  const bar = $('confirm-bar');
  bar.animate?.([{transform: 'scaleX(1)'}, {transform: 'scaleX(0)'}], {duration: settings.delay * 1000, easing: 'linear', fill: 'forwards'});
  confirming = {item, timer: setTimeout(hideConfirm, settings.delay * 1000)};
}
function hideConfirm() {
  if (!confirming) return;
  clearTimeout(confirming.timer);
  confirming = null;
  $('confirm').hidden = true;
  renderNextButton();
}
$('confirm-next').onclick = () => { if (tracker.manual && tracker.waiting) nextCard(); else hideConfirm(); };
$('confirm-undo').onclick = () => {
  const item = confirming?.item;
  hideConfirm();
  if (item && session.includes(item)) { undoItem(item); beep('undo'); setHint(t('undone')); }
};

/* ---------- text recognition as a tie-breaker ---------- */
// Used when the picture is not decisive, or once right after the user undid a scan.
let reading = false;
let textNext = null; // {rejected: code} after an undo; consumed by the next scan

function needsText(decision) {
  return Boolean(textNext) || textCanDecide(decision);
}

async function resolveWithText(decision, signal, videoGuide) {
  reading = true;
  const rejected = textNext?.rejected || null;
  textNext = null;
  const codes = [...new Set([...decision.candidates.map(c => c.code), ...decision.variants])];
  const candidates = codes.map(code => ({code, name: catalog.get(code)?.name || ''}));
  let picked = null;
  try {
    await waitForOcr();
    setHint(t('ocrReading'));
    // Two tries: the strip is tiny and one frame can be blurred.
    for (let attempt = 0; attempt < 2 && !picked; attempt++) {
      const text = await readText(collectorStrip($('video'), cardInVideo(videoGuide || guideInVideo(), decision.scale)), {kind: 'code'});
      picked = pickByText(text, candidates);
      if (settings.debug) setHint('OCR: ' + text.replace(/\s+/g, ' ').trim().slice(0, 40));
    }
  } catch { /* fall back to the picture */ }
  let code = picked?.code || decision.code;
  if (!picked && rejected && code === rejected) {
    code = decision.candidates.find(c => c.code !== rejected)?.code || code;
  }
  reading = false;
  tracker.hold(code, decision.query); // the picture was not decisive: wait until this card is swapped or taken out
  commitScan(code, decision, signal, picked ? 'text' : null);
}

function commitScan(code, decision, signal, method) {
  const card = catalog.get(code);
  if (!card) return;
  const variants = [...new Set([decision.code, ...decision.variants, ...decision.closeVariants])].filter(c => c !== code);
  const {finish, auto} = decideFinish(card, signal);
  addCard(code, {finish, auto, variants, signal});
  beep(finish === 'foil' ? 'foil' : 'ok');
  showConfirm(session[0], card, method);
  setHint(lockedHint());
  renderNextButton();
}

/* ---------- next card: automatic, or with a button ---------- */
const lockedHint = () => t(tracker.waiting ? 'pressNext' : 'removeCard');
function renderNextButton() {
  const button = $('next-card');
  if (button) button.hidden = !(tracker.manual && tracker.waiting && mode === 'single' && !confirming);
}
function nextCard() {
  if (!tracker.manual || !tracker.waiting) return;
  hideConfirm();
  tracker.advance();
  stuckSince = 0;
  renderNextButton();
  setHint(t('looking'));
}
$('next-card').onclick = nextCard;
document.addEventListener('keydown', event => {
  if (event.code !== 'Space' && event.code !== 'Enter') return;
  if (event.target.closest?.('input, textarea, select, button, dialog') || !tracker.manual || !tracker.waiting) return;
  event.preventDefault();
  nextCard();
});

// Largest card-shaped frame that fits the stage with a little room around it.
function sizeGuide() {
  const stage = $('stage').getBoundingClientRect();
  let h = stage.height * 0.8, w = h * CARD_ASPECT;
  if (w > stage.width * 0.84) { w = stage.width * 0.84; h = w / CARD_ASPECT; }
  Object.assign($('guide').style, {width: w + 'px', height: h + 'px'});
}
addEventListener('resize', sizeGuide);
sizeGuide();

/* ---------- multi-card mode ---------- */
function setMode(next) {
  mode = next;
  $('mode-single').setAttribute('aria-selected', String(mode === 'single'));
  $('mode-multi').setAttribute('aria-selected', String(mode === 'multi'));
  $('guide').hidden = mode !== 'single';
  $('multi-actions').hidden = mode !== 'multi';
  if (mode === 'single') { closeMulti(); setHint(t('holdCard')); }
  else { setHint(''); loadOpenCV().catch(() => setHint(t('cvFailed'))); }
  tracker = engineTracker();
  renderNextButton();
}
$('mode-single').onclick = () => setMode('single');
$('mode-multi').onclick = () => setMode('multi');

function drawableFromVideo() {
  const video = $('video');
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function drawableFromFile(file) {
  const bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'}).catch(() => createImageBitmap(file));
  const scale = Math.min(1, 1280 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function analysePhoto(source) {
  if (!matcher) return;
  setHint(t('processing'));
  let cv;
  try { ({cv} = await loadOpenCV()); }
  catch { setHint(t('cvFailed')); return; }
  const context = source.getContext('2d', {willReadFrequently: true});
  const imageData = context.getImageData(0, 0, source.width, source.height);
  await new Promise(requestAnimationFrame);
  const found = recognise(matcher, detectCards(cv, imageData));
  multiState = {
    source,
    items: found.map((entry, index) => {
      const d = entry.decision;
      const status = !d || d.score < settings.threshold - 0.08 ? 'bad'
        : d.score >= settings.threshold && d.margin >= settings.margin ? 'ok' : 'unsure';
      const card = d && catalog.get(d.code);
      const choice = card ? decideFinish(card, 0) : {finish: 'normal', auto: false};
      const options = d ? [d.code, ...d.variants, ...(status === 'unsure' && d.rival ? [d.rival] : [])] : [];
      return {n: index + 1, corners: entry.corners, decision: d, status, code: status === 'bad' ? null : d.code,
        finish: choice.finish,
        options: [...new Set(options)], include: status === 'ok'};
    }),
  };
  setHint(found.length ? '' : t('noCards'));
  $('multi-view').hidden = false;
  renderMulti();
}

function renderMulti() {
  const {source, items} = multiState;
  const canvas = $('photo');
  canvas.width = source.width; canvas.height = source.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(source, 0, 0);
  const colors = {ok: '#8ff0b5', unsure: '#ffd27a', bad: '#ff8a8a'};
  ctx.lineWidth = Math.max(3, source.width / 300);
  ctx.font = `800 ${Math.round(source.width / 28)}px system-ui`;
  for (const item of items) {
    const color = item.status === 'ok' && !item.include ? '#9aa4c4' : colors[item.status];
    ctx.strokeStyle = color;
    ctx.beginPath();
    item.corners.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath(); ctx.stroke();
    const cx = item.corners.reduce((s, p) => s + p.x, 0) / 4, cy = item.corners.reduce((s, p) => s + p.y, 0) / 4;
    const r = source.width / 36;
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b1030'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(item.n), cx, cy + 1);
  }
  const ok = items.filter(i => i.status === 'ok').length;
  $('multi-title').textContent = t('multiTitle', {found: items.length, ok});
  $('multi-list').replaceChildren(...items.map(item => {
    const li = document.createElement('li');
    li.className = 'item ' + (item.status === 'ok' ? '' : item.status);
    const card = item.code && catalog.get(item.code);
    const img = document.createElement('img'); img.alt = ''; img.src = card?.image || '';
    const text = document.createElement('div'); text.className = 'item-text';
    const strong = document.createElement('strong');
    const badge = document.createElement('span'); badge.className = 'badge'; badge.textContent = item.n;
    strong.append(badge, card ? card.name : t('notRecognised'));
    const small = document.createElement('small');
    small.textContent = card ? cardLine(card, item.code) + (item.status === 'unsure' ? ' · ' + t('unsure') : '') : '';
    if (settings.debug && item.decision) small.textContent += ` · ${item.decision.code} ${item.decision.score.toFixed(2)}/${item.decision.margin.toFixed(2)}`;
    text.append(strong, small);
    const chip = document.createElement('button');
    chip.type = 'button'; chip.className = 'chip' + (item.finish === 'foil' ? ' foil' : '');
    chip.textContent = t(item.finish);
    chip.disabled = !card || card.hasNormal === false || card.hasFoil === false;
    chip.onclick = () => { item.finish = item.finish === 'foil' ? 'normal' : 'foil'; renderMulti(); };
    const toggle = document.createElement('button');
    toggle.type = 'button'; toggle.className = 'icon';
    toggle.textContent = item.include ? '✓' : '＋';
    toggle.disabled = !card;
    toggle.setAttribute('aria-pressed', String(item.include));
    toggle.onclick = () => { item.include = !item.include; renderMulti(); };
    li.append(img, text, chip, toggle);
    const alternatives = item.options.filter(code => code !== item.code);
    if (item.status !== 'bad' && alternatives.length) {
      const box = document.createElement('div'); box.className = 'variants';
      box.append(t('variantsQ'));
      for (const code of alternatives) {
        const b = document.createElement('button'); b.type = 'button';
        b.textContent = catalog.get(code)?.name ? `${code} · ${catalog.get(code).name}` : code;
        b.onclick = () => { item.code = code; item.include = true; item.status = 'ok'; renderMulti(); };
        box.append(b);
      }
      li.append(box);
    }
    return li;
  }));
  const count = items.filter(i => i.include && i.code).length;
  $('multi-add').textContent = count ? t('multiAdd', {count}) : t('multiNone');
  $('multi-add').disabled = !count;
  $('multi-results').hidden = false;
  if (items.length) setHint(t('multiMissing'));
}

function closeMulti() {
  multiState = null;
  $('multi-view').hidden = true;
  $('multi-results').hidden = true;
}

$('multi-add').onclick = () => {
  if (!multiState) return;
  for (const item of multiState.items) {
    if (item.include && item.code) addCard(item.code, {finish: item.finish, variants: item.options.filter(c => c !== item.code)});
  }
  beep('ok');
  closeMulti();
  setHint('');
};
$('multi-discard').onclick = () => { closeMulti(); setHint(''); };
$('capture').onclick = () => { if ($('video').videoWidth) analysePhoto(drawableFromVideo()); };
$('photo-file').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) analysePhoto(await drawableFromFile(file));
};

/* ---------- finish mode, search, settings ---------- */
function renderFinishMode() {
  for (const b of $('finish-mode').querySelectorAll('button')) {
    b.setAttribute('aria-checked', String(b.dataset.value === settings.finishMode));
  }
}
$('finish-mode').onclick = event => {
  const b = event.target.closest('button');
  if (!b) return;
  settings.finishMode = b.dataset.value;
  saveSettings();
  renderFinishMode();
};

$('search-button').onclick = () => {
  closeMore();
  $('search-dialog').showModal();
  $('search-input').value = '';
  renderSearch();
  $('search-input').focus();
};
$('search-input').oninput = renderSearch;
function renderSearch() {
  const q = $('search-input').value.trim().toLowerCase();
  const hits = [...catalog.values()].filter(card => !q || card.name.toLowerCase().includes(q) || card.code.toLowerCase().includes(q)).slice(0, 60);
  $('search-list').replaceChildren(...(hits.length ? hits.map(card => {
    const li = document.createElement('li');
    const b = document.createElement('button'); b.type = 'button';
    const img = document.createElement('img'); img.src = card.image; img.alt = ''; img.loading = 'lazy';
    const span = document.createElement('span'); span.textContent = `${card.name} · ${card.code}`;
    b.append(img, span);
    b.onclick = () => {
      addCard(card.code, {finish: decideFinish(card, 0).finish});
      beep('ok');
      $('search-dialog').close();
    };
    li.append(b);
    return li;
  }) : [Object.assign(document.createElement('li'), {className: 'empty', textContent: t('noMatches')})]));
}

function bindRange(id, out, key) {
  $(id).value = settings[key];
  $(out).textContent = Number(settings[key]).toFixed(2);
  $(id).oninput = () => {
    settings[key] = Number($(id).value);
    $(out).textContent = settings[key].toFixed(2);
    if (settings.engine !== 'ai') tracker.threshold = settings.threshold;
    if (key === 'foil') { settings.foilManual = true; tuneFoil(); }
    saveSettings();
  };
}
$('settings-button').onclick = () => { closeMore(); $('settings-dialog').showModal(); };
$('help-button').onclick = () => { closeMore(); $('help-dialog').showModal(); };
function closeMore() { $('more-menu').hidden = true; $('more-button').setAttribute('aria-expanded', 'false'); }
$('more-button').onclick = event => {
  event.stopPropagation();
  const open = $('more-menu').hidden;
  $('more-menu').hidden = !open;
  $('more-button').setAttribute('aria-expanded', String(open));
};
document.addEventListener('click', event => { if (!event.target.closest('#more-menu')) closeMore(); });
bindRange('set-threshold', 'out-threshold', 'threshold');
bindRange('set-foil', 'out-foil', 'foil');
bindRange('set-delay', 'out-delay', 'delay');
$('foil-auto').checked = !settings.foilManual;
$('foil-auto').onchange = () => { settings.foilManual = !$('foil-auto').checked; saveSettings(); tuneFoil(); };
tuneFoil();
$('set-engine').value = settings.engine;
$('set-engine').onchange = () => {
  settings.engine = $('set-engine').value; saveSettings();
  tracker = engineTracker(); renderEngineStatus();
  if (running) startAiEngine();
};
$('set-advance').value = settings.advance;
$('set-advance').onchange = () => {
  settings.advance = $('set-advance').value; saveSettings();
  tracker = engineTracker(); renderNextButton(); setHint(t('holdCard'));
};
$('set-edges').checked = settings.edges;
$('set-edges').onchange = () => { settings.edges = $('set-edges').checked; saveSettings(); if (running) startEdgeEngine(); };
renderEngineStatus();
$('set-sound').checked = settings.sound;
$('set-sound').onchange = () => { settings.sound = $('set-sound').checked; saveSettings(); };
$('set-debug').checked = settings.debug;
$('set-debug').onchange = () => { settings.debug = $('set-debug').checked; saveSettings(); };
$('lang').onclick = () => {
  lang = lang === 'hu' ? 'en' : 'hu';
  try { localStorage.setItem('riftbound-language', lang); } catch {}
  applyText();
};

/* ---------- profile ---------- */
// Switching starts a fresh session list; what was scanned stays in the previous profile.
const profileUi = mountProfiles($('profile-button'), {onChange: () => {
  for (const item of session) learnFoil(item);
  session.length = 0;
  renderSession();
  profileUi.refresh();
  setHint(t('profileNow', {name: profileName(store.activeProfile())}));
}});

/* ---------- boot ---------- */
function progress(text, fraction) {
  $('progress-text').textContent = text;
  $('progress').hidden = fraction == null;
  if (fraction != null) $('progress-bar').style.width = Math.round(fraction * 100) + '%';
}

async function boot() {
  applyText();
  renderFinishMode();
  progress(t('loadingCatalog'));
  try {
    const data = await store.loadCatalog();
    catalog = new Map(data.cards.map(card => [card.code, card]));
    const {matcher: built, failed} = await loadIndex({
      onProgress: fraction => progress(t('downloadingIndex', {percent: Math.round(fraction * 100)}), fraction),
    });
    matcher = built;
    ready = true;
    progress(t('ready', {count: matcher.n}) + (failed.length ? ' ' + t('failedImages', {count: failed.length}) : ''));
    $('start-button').disabled = false;
    $('start-button').textContent = t('start');
  } catch {
    progress(t('loadFailed'));
  }
}
$('start-button').onclick = async () => {
  try {
    if (!localStorage.getItem('kopi-scan-help-seen')) {
      localStorage.setItem('kopi-scan-help-seen', '1');
      $('help-dialog').showModal();
    }
  } catch {}
  try { audio ||= new AudioContext(); await audio.resume(); } catch {}
  $('start-button').disabled = true;
  if (!await startCamera()) $('start-button').disabled = false;
  else setHint(t('holdCard'));
};
boot();

// Offline support (not on localhost dev servers without HTTPS is fine too).
if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('sw.js', document.baseURI)).catch(() => {});
