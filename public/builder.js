// Deck generator page: settings form, Legend suggestions, generated deck with reasons.
import * as store from './store.js';
import {mountProfiles} from './profiles.js';
import {mountNav} from './nav.js';
import {prepare, buildDeck, analyzeDeck, suggestLegends, nameKey, MODES, rolesOf, keywordsOf, pairRule} from './builder-engine.js';
import {decodeDeck, extractDeckCode} from './deckcode.js';
import {openCard, cleanText} from './cardview.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

const TEXT = {
  hu: {
    back: '← Deckek', tabEvents: 'Versenydeckek', tabMine: 'Saját deckek', tabBuilder: 'Generátor',
    title: 'Pakligenerátor', intro: 'A versenypaklik mintái és a gyűjteményed alapján épít paklit, és minden lapnál megmondja, miért került bele.',
    legend: 'Legend', suggest: '✨ Ajánlj nekem a gyűjteményem alapján', played: 'Versenyen játszott', others: 'Többi legend', decksN: '{n} versenypakli',
    style: 'Játékstílus', styleAuto: 'Ahogy a profik', styleAggro: 'Aggro', styleMidrange: 'Midrange', styleControl: 'Control',
    source: 'Miből építsen?', modeOwn: 'Csak saját', modeBudget: 'Saját + kevés pénz', modeBest: 'Legerősebb', modePro: 'Profi lista',
    hint_own: 'Csak olyan lapot tesz bele, ami megvan. Ha valami kötelező hiányzik (legend, champion), azt jelzi.',
    hint_budget: 'A saját lapjaidból indul, és a keretből azokat a lapokat veszi meg, amelyek a legtöbbet javítanak euróként.',
    hint_best: 'A legerősebb pakli a séma szerint. Hogy mi van meg, az nem számít, de látod, mennyibe kerülne.',
    hint_pro: 'Egy valódi versenylistát vesz alapul (amelyik a legjobb helyezés és a gyűjteményed alapján a legjobb választás), és megmutatja, mi hiányzik.',
    budget: 'Költségkeret', budgetHint: 'Ebből fizeti a hiányzó legendet és rúnákat, a maradékból a legtöbbet érő lapcseréket.',
    experimental: 'Meta-hű ↔ Kísérletező', expMeta: 'Amit a profik játszanak', expOwn: 'Saját ötletek, szinergiák',
    advanced: 'További beállítások', forced: 'Mindenképp legyen benne', exclude: 'Ne legyen benne',
    forcedPh: 'Soronként egy lap, pl. „3 Blade Twirler” vagy csak a neve', excludePh: 'Soronként egy lapnév',
    sideboard: 'Sideboard javaslat is (best-of-3)', generate: 'Pakli generálása', working: 'Számolok…', again: '🎲 Másik változat',
    save: 'Mentés a saját deckjeim közé', saved: 'Elmentve ✓', copy: 'Lista másolása', copied: 'Kimásolva ✓',
    dataMeta: '{decks} versenypakli {events} versenyről · {cards} lap a katalógusban · frissítve: {date}',
    unknownLines: 'Ezeket a lapokat nem ismertem fel: {lines}',
    loadFailed: 'Nem sikerült betölteni az adatokat. Ellenőrizd a netet, és töltsd újra az oldalt.',
    suggestTitle: 'Ezekből jön ki a legjobb pakli neked', suggestPick: 'Ezt választom', suggestLine: '{percent}% megvan · {cost}',
    owned: '{have}/{need} lap megvan', toBuy: 'vásárlás ≈ {price}', complete: 'Minden lap megvan ✓',
    why: 'Miért így?', cards: 'A pakli', better: 'Még jobb lenne', betterHint: 'A keretbe már nem fért bele, de ezek javítanának a legtöbbet:',
    ideas: 'További ötletek', allTogether: 'Mind együtt ≈ {price}', replaces: 'helyette kimehet: {name}', bannedTitle: 'Tiltott lapok', mainDeck: 'Main deck',
    legendG: 'Legend', championG: 'Champion', unit: 'Egységek', spell: 'Varázslatok', gear: 'Gear', battlefield: 'Battlefieldek', rune: 'Rúnák', side: 'Sideboard',
    curve: 'Energiaköltség-görbe',
    r_champion: 'Kiválasztott champion, a Champion zónából indul', r_forced: 'Te kérted',
    r_core: 'Alaplap: a profi paklik {pct}%-ában, átlag {copies} példány', r_flex: 'Flex: a profik {pct}%-a játssza', r_tech: 'Ritkább választás ({pct}%)',
    r_global: 'Más legendekkel is gyakori ({pct}%)', r_synergy: 'Szinergia: {words}', r_filler: 'Nincs rá versenyadat, a lap értékei alapján',
    r_bought: 'A keretből erre érte meg költeni', r_fill: 'Nem volt elég saját lap, ezért kell', r_pro: 'Benne volt a versenylistában',
    r_runeSplit: 'A lapok {power} pontnyi {domain} Power-igénye alapján', r_bfPro: 'A profik {pct}%-a ezt választja ehhez a legendhez',
    r_bfGlobal: 'Népszerű battlefield ({pct}%)', r_bfOwned: 'Megvan neked, és nem rossz', r_bfFiller: 'Semleges választás',
    r_side: 'A profik {pct}%-a hozza sideboardból',
    role_removal: 'eltávolítás', role_draw: 'laphúzás', role_ramp: 'gyorsítás', role_trick: 'harci trükk',
    n_source: 'A séma {decks} versenypakliból tanult ({events} verseny). A profik ezt a legendet inkább {natural} stílusban játsszák, most {style} szerint súlyoztam.',
    n_sourceAuto: 'A séma {decks} versenypakliból tanult ({events} verseny). A profik ezt a legendet inkább {natural} stílusban játsszák, ehhez igazodtam.',
    n_noData: 'Ehhez a legendhez nincs friss versenypakli, ezért egy általános {style} sablon és a lapok értékei alapján építettem. Ez kísérleti pakli.',
    n_proBase: 'Alap: {player} listája ({rank}. hely).',
    n_proBaseBanned: 'Alap: {player} listája ({rank}. hely). Ez még a tiltás előtti lista volt, a {banned} tiltott lap helyére a séma szerinti legjobb lapok kerültek.',
    n_composition: '{unit} egység, {spell} varázslat, {gear} gear. A profik átlaga: {pUnit} / {pSpell} / {pGear}.',
    n_avgCost: 'Átlagos energiaköltség: {mine} (a profiknál {pro}).',
    n_cheapUnits: '{n} db 2–4 energiás egység. A Riot legalább 9-et ajánl, hogy az első körökben legyen mit lerakni.',
    n_interaction: '{n} interakciós varázslat (eltávolítás vagy harci trükk). Legalább 6 ajánlott.',
    n_lowRemoval: 'Csak {n} eltávolító lap van benne, ez kevés lehet az ellenfél nagy egységei ellen.',
    n_core_ok: 'A profik mind a {all} alaplapja benne van.', n_core_warn: '{have}/{all} alaplap van benne. Ami hiányzik: {names}.',
    n_runes: 'Rúnák: {split}. A lapok Power-igénye domainenként: {detail}. Ezt kevertem a versenyátlaggal.',
    n_legendBanned: 'Ez a legend tiltott versenyen.', n_noChampion: 'Nem találtam champion egységet ehhez a legendhez.',
    n_championMissing: '{name} nincs meg, de a champion kötelező, ezért benne van. Ezt meg kell venned.',
    n_overBudget: 'A kötelező részek (legend, champion, rúnák, battlefieldek) miatt ennyivel túllépi a keretet: {over}.',
    n_forcedBuys: '{count} lapot meg kell venni, mert a gyűjteményedből nem jön ki 40 szabályos lap.',
    banned: '{name} {date} óta tiltott. {why}, de már nem játszható. Ebben a pakliban a helyén: {replacements}.',
    bannedNoDate: '{name} tiltott. {why}, de már nem játszható. Ebben a pakliban a helyén: {replacements}.',
    bannedOwn: 'Ennek a championnak a saját lapja, régen erősítette volna ezt a paklit', bannedFit: 'Illett volna ehhez a paklihoz',
    bannedPlayed: 'A legend tiltás előtti versenypaklijainak {pct}%-ában még benne volt',
    pricesMissing: 'Az árak most nem töltődtek be, ezért a költségek nem látszanak. Töltsd újra az oldalt.',
    noCompare: 'Nincs mihez mérni', noCompareHint: 'Ehhez a legendhez nincs friss versenypakli, elég népszerű közösségi pakli, és azonos domainű versenypakli sem, ezért a pakli erősségét nem tudom mihez mérni.',
    lvl_pro: 'Versenyszint', lvl_close: 'Közel a versenyszinthez', lvl_near: 'Játszható, de gyengébb', lvl_far: 'Messze a versenypakliktól',
    beaten: 'Jobb vagy ugyanolyan, mint a versenypaklik {pct}%-a ({n} pakliból)', beatenNone: 'Egyik versenypaklit sem éri el: a leggyengébb is {min} pontos ({n} pakliból)', proRange: 'Versenypaklik: {min}–{max}', proMedian: 'Középérték: {v}', yours: 'A tiéd',
    whatScore: 'Mit jelent ez a szám?', fewDecks: 'Csak {n} versenypakli van ehhez a legendhez, ezért a pontszám bizonytalan.',
    scoreExplain: 'Azt méri, mennyire azt játssza a pakli, amit a profik ezzel a legenddel: minden lap annyit ér, ahány versenypakliban szerepel, a profi példányszámig. 100 = a lehető legjobb 40 lap. Ugyanezzel a mércével pontoztam az összes versenypaklit is (mindegyiket a saját „szavazata” nélkül), ezért a két szám összevethető. Amit nem mér: a jó új ötleteket és a játékos tudását. Azt sem, ki nyer: egy legenden belül a helyezést a decklista alapján nem lehet megjósolni, azt a játékos és a párosítások döntik el.',
    cmpTitle: 'Legközelebbi versenydeck', cmpScore: 'Ennek a paklinak a pontszáma: {score}/100', overlapText: 'A main deck {pct}%-a egyezik vele.',
    onlyTheirs: 'Nekik van, neked nincs', onlyMine: 'Neked van, nekik nincs', noDiff: 'Nincs eltérés.', haveIt: 'megvan', openAtlas: 'Megnyitás a RiftAtlason ↗',
    bestPro: 'A legmagasabb pontszámú versenydeck: {label} ({score}/100).', rank: '{rank}. hely',
    kpiOwned: 'lap megvan', kpiBuy: 'vásárlás', kpiAvg: 'átl. költség', againShort: 'Másik', saveShort: 'Mentés', copyShort: 'Lista',
    anTitle: '📥 Saját pakli elemzése', anIntro: 'Illeszd be egy pakli RiftAtlas-linkjét, kódját vagy szöveges listáját (pl. „3 Master Yi, Tempered”), és leírom, mi miért jó benne, mi hiányzik, és mivel lehetne még jobb.',
    anPlaceholder: 'RiftAtlas-link, pakli kód vagy lista soronként: 3 Master Yi, Tempered', anGo: 'Elemezd', anEmpty: 'Illessz be egy linket, kódot vagy listát.',
    anBadCode: 'Ezt a pakli kódot nem tudtam beolvasni.', anUnknownCommunity: 'Ezt a közösségi paklit nem ismerem (csak a legnépszerűbbeket töltöm le naponta). Nyisd meg a RiftAtlason, és másold ide a pakli kódját vagy a listáját.', anNoLegend: 'Nem találtam legendet a pakliban, így nem tudom, melyik sémához mérjem.', anUnknown: 'Ezeket a sorokat nem ismertem fel: {list}',
    anLabel: 'Beadott pakli', analyzed: 'Elemzett pakli',
    n_mainCount: 'A main deckben {n} lap van, a szabály szerint {need} kell (a championnel együtt).', n_tooMany: '{name}: {n} példány, legfeljebb 3 lehet.',
    n_bfCount: '{n} battlefield van benne, {need} kell.', n_runeCount: '{n} rúna van benne, {need} kell.', n_bannedIn: '{name} tiltott lap, versenyen így nem játszható.',
    n_illegalIn: '{name} nem illik ehhez a legendhez (domain vagy signature miatt), így a pakli nem szabályos.', n_tooManySignatures: '{n} signature lap van benne, legfeljebb 3 lehet.',
    n_unknownLines: 'Ezeket a sorokat nem ismertem fel, kimaradtak: {list}',
    r_bannedCard: '⚠ Tiltott lap', r_illegalCard: '⚠ Ehhez a legendhez nem szabályos', r_bfRare: 'Ritka választás ennél a legendnél',
    r_runeVs: 'A lapok Power-igénye szerint {want} {domain} rúna az ideális', r_runeOff: 'Nem a legend domainje ({domain})',
    missTitle: '🛒 Hiányzó lapok, csoportos vásárláshoz', missHint: 'Egymás alá, „darab név” formában. Bemásolhatod a Cardmarket Wants listájába („Add deck list”), a TCGplayer Mass Entry mezőjébe vagy a RiftAtlasba.',
    missNone: 'Minden lap megvan hozzá. 🎉', missTotal: '{n} lap · kb. {cost}', copyMissing: '📋 Lista másolása', analyzeOpen: '🔍 Elemzés',
    tapHint: 'Koppints egy lapra: nagyban mutatja, és részletesen leírja, miért van a pakliban.', warnN: '{n} figyelmeztetés', ownCount: '{have}/{count} megvan',
    analysis: 'Elemzés: mi miért jó benne', an_plan: 'Játékterv', an_structure: 'Felépítés', an_packages: 'Összetartozó lapok', an_watch: 'Mire figyelj', an_cards: 'Laponként',
    plan_aggro: 'Gyors, támadó pakli. Az első körökben olcsó egységekkel épít nyomást, és mire az ellenfél stabilizálna, már pontokat szerzett. {early} lap kerül legfeljebb 2 energiába, az átlagos költség {avg}.',
    plan_midrange: 'Középtempójú pakli. A 2–4 energiás egységekkel átveszi a táblát, eltávolítással tartja kordában az ellenfelet, a késői körökben pedig nagyobb fenyegetésekkel zárja le a játékot. Az átlagos költség {avg}.',
    plan_control: 'Kontroll pakli. Sok eltávolítással és laphúzással túléli az ellenfél korai rohamát, és a késői körökben erősebb lapokkal nyer. Az átlagos költség {avg}.',
    plan_legend: 'A legend ({legend}) képessége: „{text}”', roleIs: 'Szerepe: {role}',
    plan_champion: 'A kiválasztott champion, {name}, a Champion zónából indul, így minden játékban elérhető, nem kell rá húzni.',
    plan_synergy: 'A pakli a legend és a champion kulcsszavaira épít: {list}.', plan_synergyItem: '{word} ({n} lap)',
    plan_early: 'Korai játék: {names}.', plan_finishers: 'Késői fenyegetések, ezekkel zár: {names}.',
    plan_removal: 'Eltávolítás és harci trükkök ({n} lap): {names}.', plan_noRemoval: 'Kevés benne az eltávolítás, ezért a nagy ellenséges egységek gondot okozhatnak.',
    plan_draw: 'Laphúzás, értékszerzés: {names}.',
    phases: 'Korai (0–2 energia): {early} lap · Középjáték (3–4): {mid} lap · Késői (5+): {late} lap.',
    bfLine: 'Battlefieldek: {list}.',
    pkg: '{a} + {b}: {art} {a} lapot játszó paklik {pct}%-ában {b} is benne van ({n} pakli).',
    noPackages: 'Ehhez a legendhez még kevés pakli van ahhoz, hogy biztos lap-párokat lehessen mondani.',
    noWatch: 'A szabályok alapján nincs komoly gyengesége.',
    ph_champion: 'Champion', ph_early: 'Korai játék (0–2 energia)', ph_mid: 'Középjáték (3–4 energia)', ph_late: 'Késői játék (5+ energia)', ph_bf: 'Battlefieldek', ph_rune: 'Rúnák', ph_side: 'Sideboard',
    cv_why: 'Miért van benne', cv_links: 'Kapcsolatok ebben a pakliban', cv_role: 'Szerepe a pakliban', cv_text: 'A lap szövege', cv_buy: '🛒 Megveszem (Cardmarket)',
    link_in: '{Art} {x} lapot játszó paklik {pct}%-ában ez is benne van ({n} pakli).', link_out: 'Ahol ez a lap benne van, a paklik {pct}%-a {y} lapot is betesz ({n} pakli).',
    role_early: 'Korai lap: az első körökben lerakható, segít felvenni a tempót.', role_mid: 'Középjátékos lap: a 3–4. körtől viszi a játékot.', role_late: 'Késői lap: erre építi a pakli a játék végét.',
    role_kw: 'Kulcsszavai, amikre a pakli épít: {list}.', role_copies: '{count} példány van belőle a pakliban.',
    fact_cost: '{n} energia', fact_might: '{n} Might', fact_owned: '{have}/{count} megvan', fact_price: 'darabja ≈ {price}',
    suggestLine2: 'Erősség {score} · {percent}% megvan · {cost}', editSettings: 'Beállítások', summaryAuto: 'ajánlás',
    s_aggro: 'aggro', s_midrange: 'midrange', s_control: 'control',
    deckName: '{legend} – generált ({style})',
    communityN: '{n} közösségi pakli', dataMetaCommunity: ' · {n} népszerű közösségi pakli',
    r_core_community: 'Alaplap: a népszerű közösségi paklik {pct}%-ában, átlag {copies} példány', r_flex_community: 'A közösségi paklik {pct}%-a játssza', r_tech_community: 'Ritkább a közösségi paklikban ({pct}%)',
    r_core_domain: 'Az azonos domainű versenypaklik {pct}%-ában benne van', r_flex_domain: 'Az azonos domainű versenypaklik {pct}%-a játssza', r_tech_domain: 'Ritkább az azonos domainű versenypaklikban ({pct}%)',
    r_pro_community: 'Benne volt az alapul vett közösségi listában',
    r_bfPro_community: 'A népszerű közösségi paklik {pct}%-a ezt választja ehhez a legendhez', r_bfPro_domain: 'Az azonos domainű versenypaklik {pct}%-a ezt választja', r_side_community: 'A közösségi paklik {pct}%-a hozza sideboardból', r_side_domain: 'Az azonos domainű versenypaklik {pct}%-a hozza sideboardból',
    r_community: 'A legnépszerűbb közösségi paklik {pct}%-ában is benne van ({n} pakli)',
    r_pair: '{Art} {with} lapot játszó paklik {pct}%-ában ez is benne van ({n} pakli)',
    n_sourceCommunity: 'Ehhez a legendhez nincs friss versenyeredmény, ezért a séma a RiftAtlas {decks} legnépszerűbb közösségi paklijából tanult (klónozások, kedvelések és frissesség szerint súlyozva). Ez gyengébb jel, mint a versenyeredmény.',
    n_sourceDomain: 'Ehhez a legendhez nincs se versenypakli, se elég közösségi pakli, ezért a séma {decks} azonos domainű versenypakliból tanult. Ezek más legendekhez készültek, ezért a pakli csak becslés.',
    n_communityBase: 'Alap: a(z) „{title}” közösségi lista ({clones} klónozás).',
    est: 'Becslés', estCommunity: 'Versenyeredmény helyett a népszerű közösségi paklikhoz mérve.', estDomain: 'Versenyeredmény helyett az azonos domainű legendek versenypaklijaihoz mérve.',
    beaten_community: 'Jobb vagy ugyanolyan, mint a népszerű közösségi paklik {pct}%-a ({n} pakliból)', beatenNone_community: 'Egyik népszerű közösségi paklit sem éri el ({n} pakliból)',
    beaten_domain: 'Jobb vagy ugyanolyan, mint az azonos domainű versenypaklik {pct}%-a ({n} pakliból)', beatenNone_domain: 'Egyik azonos domainű versenypaklit sem éri el ({n} pakliból)',
    proRange_community: 'Közösségi paklik: {min}–{max}', proRange_domain: 'Azonos domainű versenypaklik: {min}–{max}',
    scoreExplain_community: 'Ugyanaz a mérce, mint a versenypakliknál, de itt a RiftAtlas legnépszerűbb közösségi paklijai adják az alapot (klónozás, kedvelés és frissesség szerint súlyozva). Azt méri, mennyire azt játssza a pakli, amit a közösség ezzel a legenddel. Ez nem versenyeredmény: a népszerű lista még nem biztosan erős.',
    scoreExplain_domain: 'Ehhez a legendhez nincs saját adat, ezért azokhoz a versenypaklikhoz mérem, amelyek ugyanazt a két domaint használják, de másik legenddel. A legendek különbözőek, ezért ez csak durva becslés: azt mutatja, mennyire épít a pakli a két domain bevált lapjaira.',
    bestPro_community: 'A legmagasabb pontszámú közösségi pakli: {label} ({score}/100).', bestPro_domain: 'A legmagasabb pontszámú azonos domainű versenydeck: {label} ({score}/100).',
    cmpTitle_community: 'Legközelebbi közösségi pakli', cmpTitle_domain: 'Legközelebbi azonos domainű versenydeck', clones: '{n} klónozás', openDeck: 'Megnyitás ↗',
    partnersTitle: 'Ami még összetartozik', partnersHint: 'Ezek a lapok kimaradtak, pedig a pakliban lévő egyik lap mellé szinte mindig beteszik őket:',
    partnerLine: '{Art} {with} lapot játszó paklik {pct}%-a ezt is beteszi ({n} pakli)', buyLabel: '{name} megvásárlása (Cardmarket)',
  },
  en: {
    back: '← Decks', tabEvents: 'Tournament decks', tabMine: 'My decks', tabBuilder: 'Generator',
    title: 'Deck generator', intro: 'Builds a deck from tournament deck patterns and your collection, and tells you why each card is in it.',
    legend: 'Legend', suggest: '✨ Suggest one from my collection', played: 'Played in tournaments', others: 'Other legends', decksN: '{n} tournament decks',
    style: 'Play style', styleAuto: 'Like the pros', styleAggro: 'Aggro', styleMidrange: 'Midrange', styleControl: 'Control',
    source: 'Build from', modeOwn: 'Only mine', modeBudget: 'Mine + a little money', modeBest: 'Strongest', modePro: 'Pro list',
    hint_own: 'Uses only cards you own. Missing required cards (legend, champion) are flagged.',
    hint_budget: 'Starts from your cards and spends the budget on the cards that improve the deck most per euro.',
    hint_best: 'The strongest deck by the scheme, owned or not, with what it would cost.',
    hint_pro: 'Starts from a real tournament list (best mix of placement and your collection) and shows what is missing.',
    budget: 'Budget', budgetHint: 'Pays for a missing legend and runes first, then for the most valuable card swaps.',
    experimental: 'Meta ↔ Experimental', expMeta: 'What the pros play', expOwn: 'Own ideas, synergies',
    advanced: 'More options', forced: 'Must include', exclude: 'Leave out',
    forcedPh: 'One card per line, e.g. "3 Blade Twirler" or just the name', excludePh: 'One card name per line',
    sideboard: 'Suggest a sideboard (best-of-3)', generate: 'Generate deck', working: 'Working…', again: '🎲 Another version',
    save: 'Save to my decks', saved: 'Saved ✓', copy: 'Copy list', copied: 'Copied ✓',
    dataMeta: '{decks} tournament decks from {events} events · {cards} cards in the catalogue · updated {date}',
    unknownLines: 'Cards not recognised: {lines}',
    loadFailed: 'Could not load the data. Check your connection and reload.',
    suggestTitle: 'Your collection makes the best deck with', suggestPick: 'Pick this', suggestLine: '{percent}% owned · {cost}',
    owned: '{have}/{need} cards owned', toBuy: 'to buy ≈ {price}', complete: 'You own every card ✓',
    why: 'Why this way?', cards: 'The deck', better: 'Even better', betterHint: 'Did not fit the budget, but these would improve it most:',
    ideas: 'More ideas', allTogether: 'All together ≈ {price}', replaces: 'could replace: {name}', bannedTitle: 'Banned cards', mainDeck: 'Main deck',
    legendG: 'Legend', championG: 'Champion', unit: 'Units', spell: 'Spells', gear: 'Gear', battlefield: 'Battlefields', rune: 'Runes', side: 'Sideboard',
    curve: 'Energy cost curve',
    r_champion: 'Chosen champion, starts in the Champion zone', r_forced: 'You asked for it',
    r_core: 'Core: in {pct}% of pro decks, {copies} copies on average', r_flex: 'Flex: {pct}% of pros play it', r_tech: 'Less common pick ({pct}%)',
    r_global: 'Common with other legends too ({pct}%)', r_synergy: 'Synergy: {words}', r_filler: 'No tournament data, picked on card quality',
    r_bought: 'Worth spending the budget on', r_fill: 'Not enough own cards, so it is needed', r_pro: 'In the tournament list',
    r_runeSplit: 'From the cards\' {power} points of {domain} Power demand', r_bfPro: '{pct}% of pros pick it for this legend',
    r_bfGlobal: 'Popular battlefield ({pct}%)', r_bfOwned: 'You own it and it is fine', r_bfFiller: 'Neutral pick',
    r_side: '{pct}% of pros bring it in from the sideboard',
    role_removal: 'removal', role_draw: 'card draw', role_ramp: 'ramp', role_trick: 'combat trick',
    n_source: 'The scheme learned from {decks} tournament decks ({events} events). Pros play this legend mostly as {natural}; weighted for {style} now.',
    n_sourceAuto: 'The scheme learned from {decks} tournament decks ({events} events). Pros play this legend mostly as {natural}, and so does this deck.',
    n_noData: 'No recent tournament decks for this legend, so it uses a general {style} template and card quality. Experimental deck.',
    n_proBase: 'Base: {player}\'s list (#{rank}).',
    n_proBaseBanned: 'Base: {player}\'s list (#{rank}). It is from before the ban; its {banned} banned cards were replaced with the scheme\'s best picks.',
    n_composition: '{unit} units, {spell} spells, {gear} gear. Pro average: {pUnit} / {pSpell} / {pGear}.',
    n_avgCost: 'Average energy cost: {mine} (pros: {pro}).',
    n_cheapUnits: '{n} units costing 2–4. Riot suggests at least 9 so you have plays in the first turns.',
    n_interaction: '{n} interactive spells (removal or combat tricks). At least 6 is suggested.',
    n_lowRemoval: 'Only {n} removal cards; that may be too few against big enemy units.',
    n_core_ok: 'All {all} core cards of the pros are in.', n_core_warn: '{have}/{all} core cards are in. Missing: {names}.',
    n_runes: 'Runes: {split}. Power demand per domain: {detail}, mixed with the tournament average.',
    n_legendBanned: 'This legend is banned in tournaments.', n_noChampion: 'No champion unit found for this legend.',
    n_championMissing: 'You do not own {name}, but the champion is required, so it is in. You need to buy it.',
    n_overBudget: 'The required parts (legend, champion, runes, battlefields) go over the budget by {over}.',
    n_forcedBuys: '{count} cards must be bought because your collection does not make 40 legal cards.',
    banned: '{name} is banned since {date}. {why}, but it is no longer legal. In this deck its place goes to: {replacements}.',
    bannedNoDate: '{name} is banned. {why}, but it is no longer legal. In this deck its place goes to: {replacements}.',
    bannedOwn: 'It is this champion\'s own card and used to make this deck stronger', bannedFit: 'It would have fit this deck',
    bannedPlayed: 'It was in {pct}% of this legend\'s tournament decks before the ban',
    pricesMissing: 'Prices did not load, so costs are not shown. Reload the page.',
    noCompare: 'Nothing to compare with', noCompareHint: 'There are no recent tournament decks for this legend, so the deck cannot be measured against one.',
    lvl_pro: 'Tournament level', lvl_close: 'Close to tournament level', lvl_near: 'Playable but weaker', lvl_far: 'Far from tournament decks',
    beaten: 'As good as or better than {pct}% of tournament decks (out of {n})', beatenNone: 'Below every tournament deck: the weakest scores {min} (out of {n})', proRange: 'Tournament decks: {min}–{max}', proMedian: 'Median: {v}', yours: 'Yours',
    whatScore: 'What does this number mean?', fewDecks: 'Only {n} tournament decks for this legend, so the score is uncertain.',
    scoreExplain: 'It measures how much the deck plays what the pros play with this legend: each card is worth the share of tournament decks that run it, up to the usual number of copies. 100 = the best possible 40 cards. Every tournament deck was scored the same way (each without its own vote), so the numbers compare directly. It does not measure good new ideas or player skill, nor who wins: within one legend, placement cannot be predicted from the list; players and pairings decide it.',
    cmpTitle: 'Closest tournament deck', cmpScore: 'This deck scores {score}/100', overlapText: '{pct}% of the main deck is the same.',
    onlyTheirs: 'They have, you don\'t', onlyMine: 'You have, they don\'t', noDiff: 'No difference.', haveIt: 'owned', openAtlas: 'Open on RiftAtlas ↗',
    bestPro: 'Highest scoring tournament deck: {label} ({score}/100).', rank: '#{rank}',
    kpiOwned: 'cards owned', kpiBuy: 'to buy', kpiAvg: 'avg cost', againShort: 'Another', saveShort: 'Save', copyShort: 'List',
    anTitle: '📥 Analyse your own deck', anIntro: 'Paste a RiftAtlas link, deck code or text list (e.g. "3 Master Yi, Tempered") and I explain why each card is good, what is missing and what would make it better.',
    anPlaceholder: 'RiftAtlas link, deck code or one card per line: 3 Master Yi, Tempered', anGo: 'Analyse', anEmpty: 'Paste a link, code or list.',
    anBadCode: 'Could not read this deck code.', anUnknownCommunity: 'I do not know this community deck (only the most popular ones are downloaded daily). Open it on RiftAtlas and paste its deck code or list here.', anNoLegend: 'No legend in the deck, so there is no scheme to measure it against.', anUnknown: 'Lines not recognised: {list}',
    anLabel: 'Your deck', analyzed: 'Analysed deck',
    n_mainCount: 'The main deck has {n} cards; the rules need {need} (champion included).', n_tooMany: '{name}: {n} copies, at most 3 allowed.',
    n_bfCount: '{n} battlefields; {need} needed.', n_runeCount: '{n} runes; {need} needed.', n_bannedIn: '{name} is banned, so the deck is not tournament legal.',
    n_illegalIn: '{name} does not fit this legend (domain or signature), so the deck is not legal.', n_tooManySignatures: '{n} signature cards, at most 3 allowed.',
    n_unknownLines: 'These lines were not recognised and were left out: {list}',
    r_bannedCard: '⚠ Banned card', r_illegalCard: '⚠ Not legal with this legend', r_bfRare: 'Rare pick for this legend',
    r_runeVs: 'By the cards\' Power needs, {want} {domain} runes would be ideal', r_runeOff: 'Not one of the legend\'s domains ({domain})',
    missTitle: '🛒 Missing cards, for a group order', missHint: 'One per line as "count name". Paste it into a Cardmarket Wants list ("Add deck list"), TCGplayer Mass Entry or RiftAtlas.',
    missNone: 'You own every card for it. 🎉', missTotal: '{n} cards · about {cost}', copyMissing: '📋 Copy list', analyzeOpen: '🔍 Analysis',
    tapHint: 'Tap a card to see it big, with a detailed explanation of why it is in the deck.', warnN: '{n} warnings', ownCount: '{have}/{count} owned',
    analysis: 'Analysis: why this deck works', an_plan: 'Game plan', an_structure: 'Structure', an_packages: 'Cards that go together', an_watch: 'Watch out for', an_cards: 'Card by card',
    plan_aggro: 'A fast, attacking deck. It builds pressure with cheap units in the first turns and scores before the opponent stabilises. {early} cards cost 2 or less; average cost {avg}.',
    plan_midrange: 'A midrange deck. Its 2–4 cost units take the board, removal keeps the opponent in check, and bigger threats close the game late. Average cost {avg}.',
    plan_control: 'A control deck. Lots of removal and card draw survive the early rush, and stronger cards win late. Average cost {avg}.',
    plan_legend: 'The legend ({legend}): "{text}"', roleIs: 'Role: {role}',
    plan_champion: 'The chosen champion, {name}, starts in the Champion zone, so it is available every game without drawing it.',
    plan_synergy: 'The deck builds on the legend and champion keywords: {list}.', plan_synergyItem: '{word} ({n} cards)',
    plan_early: 'Early game: {names}.', plan_finishers: 'Late threats that close the game: {names}.',
    plan_removal: 'Removal and combat tricks ({n} cards): {names}.', plan_noRemoval: 'Little removal, so big enemy units can be a problem.',
    plan_draw: 'Card draw and value: {names}.',
    phases: 'Early (0–2 energy): {early} cards · Mid (3–4): {mid} cards · Late (5+): {late} cards.',
    bfLine: 'Battlefields: {list}.',
    pkg: '{a} + {b}: {pct}% of decks with {a} also play {b} ({n} decks).',
    noPackages: 'Not enough decks for this legend yet to name reliable card pairs.',
    noWatch: 'No serious weakness by the rules.',
    ph_champion: 'Champion', ph_early: 'Early game (0–2 energy)', ph_mid: 'Mid game (3–4 energy)', ph_late: 'Late game (5+ energy)', ph_bf: 'Battlefields', ph_rune: 'Runes', ph_side: 'Sideboard',
    cv_why: 'Why it is in the deck', cv_links: 'Links in this deck', cv_role: 'Its role', cv_text: 'Card text', cv_buy: '🛒 Buy it (Cardmarket)',
    link_in: '{pct}% of decks with {x} also play this ({n} decks).', link_out: 'Where this card is played, {pct}% of decks also play {y} ({n} decks).',
    role_early: 'Early card: playable in the first turns to take the tempo.', role_mid: 'Mid-game card: carries the game from turn 3–4.', role_late: 'Late card: the deck builds its end game on it.',
    role_kw: 'Keywords the deck builds on: {list}.', role_copies: '{count} copies in the deck.',
    fact_cost: '{n} energy', fact_might: '{n} Might', fact_owned: '{have}/{count} owned', fact_price: '≈ {price} each',
    suggestLine2: 'Strength {score} · {percent}% owned · {cost}', editSettings: 'Settings', summaryAuto: 'suggestion',
    s_aggro: 'aggro', s_midrange: 'midrange', s_control: 'control',
    deckName: '{legend} – generated ({style})',
    communityN: '{n} community decks', dataMetaCommunity: ' · {n} popular community decks',
    r_core_community: 'Core: in {pct}% of popular community decks, {copies} copies on average', r_flex_community: '{pct}% of community decks play it', r_tech_community: 'Less common in community decks ({pct}%)',
    r_core_domain: 'In {pct}% of same-domain tournament decks', r_flex_domain: '{pct}% of same-domain tournament decks play it', r_tech_domain: 'Less common in same-domain tournament decks ({pct}%)',
    r_pro_community: 'In the community list used as the base',
    r_bfPro_community: '{pct}% of popular community decks pick it for this legend', r_bfPro_domain: '{pct}% of same-domain tournament decks pick it', r_side_community: '{pct}% of community decks side it in', r_side_domain: '{pct}% of same-domain tournament decks side it in',
    r_community: 'Also in {pct}% of the most popular community decks ({n} decks)',
    r_pair: 'In {pct}% of decks that play {with} ({n} decks)',
    n_sourceCommunity: 'No recent tournament results for this legend, so the scheme learned from the {decks} most popular RiftAtlas community decks (weighted by clones, likes and recency). That is a weaker signal than results.',
    n_sourceDomain: 'No tournament decks and not enough community decks for this legend, so the scheme learned from {decks} tournament decks with the same domains. They were built for other legends, so this deck is an estimate.',
    n_communityBase: 'Base: the community list "{title}" ({clones} clones).',
    est: 'Estimate', estCommunity: 'Measured against popular community decks instead of tournament results.', estDomain: 'Measured against tournament decks of same-domain legends instead of results.',
    beaten_community: 'As good as or better than {pct}% of popular community decks (out of {n})', beatenNone_community: 'Below every popular community deck (out of {n})',
    beaten_domain: 'As good as or better than {pct}% of same-domain tournament decks (out of {n})', beatenNone_domain: 'Below every same-domain tournament deck (out of {n})',
    proRange_community: 'Community decks: {min}–{max}', proRange_domain: 'Same-domain tournament decks: {min}–{max}',
    scoreExplain_community: 'Same yardstick as with tournament decks, but based on the most popular RiftAtlas community decks (weighted by clones, likes and recency). It measures how much the deck plays what the community plays with this legend. Not a result: a popular list is not necessarily strong.',
    scoreExplain_domain: 'No data for this legend, so it is measured against tournament decks that use the same two domains with another legend. Different legends, so this is only a rough estimate of how much the deck builds on the proven cards of those domains.',
    bestPro_community: 'Highest-scoring community deck: {label} ({score}/100).', bestPro_domain: 'Highest-scoring same-domain tournament deck: {label} ({score}/100).',
    cmpTitle_community: 'Closest community deck', cmpTitle_domain: 'Closest same-domain tournament deck', clones: '{n} clones', openDeck: 'Open ↗',
    partnersTitle: 'Also goes together', partnersHint: 'These cards are missing although decks nearly always play them next to a card in this deck:',
    partnerLine: '{pct}% of decks with {with} play this too ({n} decks)', buyLabel: 'Buy {name} (Cardmarket)',
  },
};
let lang = navigator.language?.toLowerCase().startsWith('hu') ? 'hu' : 'en';
try { const stored = localStorage.getItem('riftbound-language'); if (stored === 'hu' || stored === 'en') lang = stored; } catch {}
const t = (key, vars = {}) => (TEXT[lang][key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

let data = null, ctx = null, rate = null, seed = 0, last = null;
const currency = () => { try { return localStorage.getItem('riftbound-currency') === 'HUF' && rate ? 'HUF' : 'EUR'; } catch { return 'EUR'; } };
const money = value => value == null ? '—' : currency() === 'HUF'
  ? new Intl.NumberFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {style: 'currency', currency: 'HUF', maximumFractionDigits: 0}).format(value * rate)
  : new Intl.NumberFormat(lang === 'hu' ? 'hu-HU' : 'en-GB', {style: 'currency', currency: 'EUR'}).format(value);
const styleName = s => t('s_' + s);
// Hungarian definite article before a name: "az" before a vowel, "a" otherwise (English: empty).
const art = (name, cap = false) => lang !== 'hu' ? '' : (/^[aáeéiíoóöőuúüű]/i.test(String(name || '').trim()) ? (cap ? 'Az' : 'az') : (cap ? 'A' : 'a'));
// 🛒 → buy.html redirects to the Cardmarket page of the cheapest printing.
const buyLink = card => card?.code ? `<a class="buy-link" href="buy.html?c=${encodeURIComponent(card.code)}" target="_blank" rel="noopener" aria-label="${esc(t('buyLabel', {name: card.name}))}" title="${esc(t('buyLabel', {name: card.name}))}">🛒</a>` : '';

/* ---------- data ---------- */
async function loadOwned() {
  const {cards} = await store.loadCollection();
  const owned = new Map();
  for (const card of cards) owned.set(nameKey(card.name), (owned.get(nameKey(card.name)) || 0) + card.normal + card.foil);
  return owned;
}
async function loadData() {
  const getJSON = url => fetch(url, {cache: 'no-cache'}).then(r => r.ok ? r.json() : Promise.reject(new Error(url)));
  const loadPrices = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { const p = await store.loadPrices(); if (Object.keys(p.prices || {}).length) return p; } catch {}
      await new Promise(r => setTimeout(r, 800 * (attempt + 1)));
    }
    return {prices: {}};
  };
  const [catalog, prices, decks, banlist, community] = await Promise.all([
    store.loadCatalog(), loadPrices(),
    getJSON(store.dataUrl('decks.json')).catch(() => ({decks: [], events: []})),
    getJSON(new URL('banlist.json', document.baseURI).href).catch(() => ({cards: []})),
    getJSON(store.dataUrl('community.json')).catch(() => ({decks: []})),
  ]);
  rate = prices.exchangeRate?.huf || null;
  return {catalog, prices: prices.prices || {}, decks, community, banlist: banlist.cards || []};
}
async function rebuildContext() {
  ctx = prepare({...data, owned: await loadOwned()});
}

/* ---------- form ---------- */
function fillLegends() {
  const select = $('legend');
  const current = select.value;
  const played = ctx.legends.filter(l => l.decks && !l.banned), rest = ctx.legends.filter(l => !l.decks && !l.banned);
  const option = l => `<option value="${esc(l.key)}">${esc(l.card.name)}${l.decks ? ' · ' + esc(t('decksN', {n: l.decks})) : l.community ? ' · ' + esc(t('communityN', {n: l.community})) : ''}</option>`;
  select.innerHTML = `<option value="__suggest">${esc(t('suggest'))}</option>`
    + (played.length ? `<optgroup label="${esc(t('played'))}">${played.map(option).join('')}</optgroup>` : '')
    + (rest.length ? `<optgroup label="${esc(t('others'))}">${rest.map(option).join('')}</optgroup>` : '');
  let saved = null;
  try { saved = localStorage.getItem('builder-legend'); } catch {}
  select.value = [...select.options].some(o => o.value === current) ? current : [...select.options].some(o => o.value === saved) ? saved : '__suggest';
}
function parseList(text) {
  const out = new Map(), unknown = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    let count = null, name = line;
    const m = line.match(/^(\d)\s*x?\s+(.+)$/i) || line.match(/^(.+?)\s+x?\s*(\d)$/i);
    if (m) { if (/^\d/.test(m[1])) { count = Number(m[1]); name = m[2]; } else { name = m[1]; count = Number(m[2]); } }
    const byCode = ctx.byCode.get(name.trim().toUpperCase());
    const key = byCode ? nameKey(byCode.name) : nameKey(name);
    if (!ctx.byName.has(key)) { unknown.push(line); continue; }
    out.set(key, Math.min(3, count || 2));
  }
  return {list: out, unknown};
}
function settings() {
  const form = new FormData($('builder-form'));
  const mode = MODES[Number(form.get('mode') ?? 1)] || 'budget';
  let budget = Number($('budget').value) || 0;
  if (currency() === 'HUF') budget = budget / rate;
  const forced = parseList($('forced').value), exclude = parseList($('exclude').value);
  const unknown = [...forced.unknown, ...exclude.unknown];
  $('list-error').textContent = unknown.length ? t('unknownLines', {lines: unknown.slice(0, 4).join(' · ')}) : '';
  return {legend: form.get('legend'), style: form.get('style') || 'auto', mode, budget,
    experimental: Number(form.get('experimental')) / 100, forced: forced.list, exclude: new Set(exclude.list.keys()), sideboard: $('sideboard').checked};
}
function updateForm() {
  const mode = MODES[Number(new FormData($('builder-form')).get('mode') ?? 1)];
  $('mode-hint').textContent = t('hint_' + mode);
  $('budget-field').hidden = mode !== 'budget';
  $('currency').textContent = currency();
}
function persist() {
  const s = {mode: new FormData($('builder-form')).get('mode'), budget: $('budget').value, experimental: $('experimental').value, style: new FormData($('builder-form')).get('style'), sideboard: $('sideboard').checked};
  try { localStorage.setItem('builder-settings', JSON.stringify(s)); localStorage.setItem('builder-legend', $('legend').value); } catch {}
}
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem('builder-settings') || 'null');
    if (!s) return;
    const m = document.querySelector(`input[name="mode"][value="${s.mode ?? 1}"]`); if (m) m.checked = true; $('budget').value = s.budget ?? 10; $('experimental').value = s.experimental ?? 20; $('sideboard').checked = !!s.sideboard;
    const radio = document.querySelector(`input[name="style"][value="${s.style}"]`);
    if (radio) radio.checked = true;
  } catch {}
}

/* ---------- rendering ---------- */
const reasonText = r => {
  if (r.code === 'role') return t('roleIs', {role: t('role_' + r.vars.role)});
  const vars = {...(r.vars || {})};
  if (lang === 'hu' && vars.copies) vars.copies = vars.copies.replace('.', ',');
  if (vars.with) vars.Art = art(vars.with, true);
  const sourced = r.vars?.src && r.vars.src !== 'tournament' && TEXT[lang]['r_' + r.code + '_' + r.vars.src];
  return t(sourced ? 'r_' + r.code + '_' + r.vars.src : 'r_' + r.code, vars);
};
// Every tappable card on the page: index -> {card, line?}. Rebuilt on each render.
let views = [];
const viewAttr = (card, line = null) => { views.push({card, line}); return `data-cv="${views.length - 1}" role="button" tabindex="0"`; };
function lineHtml(line, {showReasons = true} = {}) {
  const missing = line.count - line.have;
  const cost = line.card.cost != null && ['unit', 'spell', 'gear'].includes(line.group) ? `<span class="cost-pill">${line.card.cost}</span>` : '';
  const why = showReasons && line.reasons?.length ? line.reasons.slice(0, 2).map(r => esc(reasonText(r))).join(' · ') : '';
  const row = `<img loading="lazy" src="${esc(line.card.image || '')}" alt="">
    <span class="n">${cost}<b class="cnt">${line.count}×</b> ${esc(line.card.name)}</span>
    <span class="have">${missing ? `<span class="buy">${money(line.price == null ? null : line.price * missing)}</span>` : '✓'}</span>${buyLink(line.card)}`;
  return `<div class="card-row cv-tap${missing ? ' missing' : ''}" ${viewAttr(line.card, line)}><div class="row">${row}</div>${why ? `<p class="why">${why}</p>` : ''}</div>`;
}
function curveHtml(lines) {
  const curve = new Array(8).fill(0);
  for (const l of lines) if (l.card.cost != null) curve[Math.min(7, l.card.cost)] += l.count;
  const max = Math.max(1, ...curve);
  return `<div class="curve" role="img" aria-label="${esc(t('curve'))}">${curve.map((n, i) =>
    `<div class="curve-col"><span class="curve-n">${n || ''}</span><span class="curve-bar" style="--h:${Math.round(n / max * 100)}%"></span><span class="curve-x">${i === 7 ? '7+' : i}</span></div>`).join('')}</div>`;
}
function noteText(note) {
  if (note.code === 'proBase' && note.vars.banned) return t('n_proBaseBanned', note.vars);
  if (note.code === 'core') return t(note.kind === 'ok' ? 'n_core_ok' : 'n_core_warn', note.vars);
  const vars = {...note.vars};
  if (vars.over) vars.over = money(Number(vars.over));
  if (lang === 'hu') for (const k of ['mine', 'pro']) if (vars[k]) vars[k] = String(vars[k]).replace('.', ',');
  if (note.code === 'source' && last?.settingsUsed?.style === 'auto') return t('n_sourceAuto', {...vars, natural: styleName(vars.natural)});
  if (vars.style) vars.style = styleName(vars.style);
  if (vars.natural) vars.natural = styleName(vars.natural);
  return t('n_' + note.code, vars);
}
const deckLabel = deck => deck.source === 'community'
  ? [deck.title, t('clones', {n: deck.clones || 0})].filter(Boolean).join(' · ')
  : [deck.source === 'domain' && deck.legendName ? deck.legendName.split(' - ')[0] : null, deck.player, deck.rank ? t('rank', {rank: deck.rank}) : null, eventName(deck.event)].filter(Boolean).join(' · ');
const deckLink = deck => deck.source === 'community' && deck.url ? {href: deck.url, text: t('openDeck')}
  : deck.code ? {href: `https://riftatlas.com/decks/view?code=${encodeURIComponent(deck.code)}`, text: t('openAtlas')} : null;
// Text key for the yardstick's source: tournament keys are plain, others get a suffix.
const srcKey = (key, src) => src && src !== 'tournament' && TEXT[lang][key + '_' + src] ? key + '_' + src : key;
const eventName = slug => data.decks.events?.find(e => e.slug === slug)?.name || slug || '';
// The yardstick: score, where the tournament decks sit, the closest real list and the differences.
function scoreHtml(c) {
  if (!c) return `<div class="score-card none"><b>${esc(t('noCompare'))}</b><p class="small">${esc(t('noCompareHint'))}</p></div>`;
  const pos = v => Math.max(0, Math.min(100, v));
  return `<div class="score-card ${c.level}">
    <div class="score-top">
      <div class="score-num"><b>${c.score}</b><small>/100</small></div>
      <div class="score-text"><strong>${esc(t('lvl_' + c.level))}${c.source !== 'tournament' ? ` <em class="est">${esc(t('est'))}</em>` : ''}</strong><span>${esc(t(srcKey(c.beaten ? 'beaten' : 'beatenNone', c.source), {pct: c.beaten, n: c.count, min: c.min}))}</span></div>
    </div>
    <div class="score-scale" aria-hidden="true">
      <span class="pro-range" style="left:${pos(c.min)}%;width:${pos(c.max) - pos(c.min)}%"></span>
      <span class="pro-median" style="left:${pos(c.median)}%"></span>
      <span class="me" style="left:${pos(c.score)}%"></span>
    </div>
    ${c.source !== 'tournament' ? `<p class="small warn-line">ⓘ ${esc(t(c.source === 'community' ? 'estCommunity' : 'estDomain'))}</p>` : ''}
    <div class="score-legend"><span><i class="sw range"></i>${esc(t(srcKey('proRange', c.source), {min: c.min, max: c.max}))}</span><span><i class="sw median"></i>${esc(t('proMedian', {v: c.median}))}</span><span><i class="sw me"></i>${esc(t('yours'))}</span></div>
    ${c.count < 3 && c.source === 'tournament' ? `<p class="small warn-line">⚠ ${esc(t('fewDecks', {n: c.count}))}</p>` : ''}
    <details class="explain"><summary>${esc(t('whatScore'))}</summary><p>${esc(t(srcKey('scoreExplain', c.source)))}</p></details>
  </div>`;
}
function diffList(list, cls) {
  if (!list.length) return `<p class="small">${esc(t('noDiff'))}</p>`;
  return `<ul class="diff ${cls}">${list.map(d => `<li class="cv-tap" ${viewAttr(d.card)}><span>${d.count}× ${esc(d.card.name)}</span>${cls === 'theirs'
    ? `<span class="${d.have >= d.count ? 'ok' : 'buy'}">${d.have >= d.count ? esc(t('haveIt')) : money(d.price == null ? null : d.price * Math.max(1, d.count - d.have))}</span>${d.have >= d.count ? '' : buyLink(d.card)}` : ''}</li>`).join('')}</ul>`;
}
function compareHtml(c) {
  if (!c) return '';
  const cl = c.closest;
  const link = deckLink(cl.deck);
  return `<details class="sec" open><summary><span>${esc(t(srcKey('cmpTitle', c.source)))}</span><b>${cl.overlap}%</b></summary>
    <p class="cmp-deck"><strong>${esc(deckLabel(cl.deck))}</strong><br><span class="small">${esc(t('cmpScore', {score: cl.score}))}</span></p>
    <div class="overlap"><span style="width:${cl.overlap}%"></span></div>
    <p class="small">${esc(t('overlapText', {pct: cl.overlap}))}</p>
    <div class="diff-cols">
      <div><h3>${esc(t('onlyTheirs'))} (${cl.onlyTheirs.reduce((s, d) => s + d.count, 0)})</h3>${diffList(cl.onlyTheirs, 'theirs')}</div>
      <div><h3>${esc(t('onlyMine'))} (${cl.onlyMine.reduce((s, d) => s + d.count, 0)})</h3>${diffList(cl.onlyMine, 'mine')}</div>
    </div>
    ${link ? `<a class="ext" href="${esc(link.href)}" target="_blank" rel="noopener">${esc(link.text)}</a>` : ''}
    ${c.best.deck !== cl.deck ? `<p class="small">${esc(t(srcKey('bestPro', c.source), {label: deckLabel(c.best.deck), score: c.best.score}))}</p>` : ''}
  </details>`;
}

/* ---------- per-card explanation (viewer) and the deck analysis ---------- */
const phaseOf = card => card.cost == null ? null : card.cost <= 2 ? 'early' : card.cost <= 4 ? 'mid' : 'late';
const isMain = line => ['unit', 'spell', 'gear'].includes(line.group);
const shortName = name => String(name || '').split(' - ')[0];
const listNames = (lines, max = 5) => lines.slice(0, max).map(l => `${l.count}× ${l.card.name}`).join(', ');
// "Goes with" rules between this card and the other cards of the deck, both directions.
function linksOf(line, result) {
  const pairs = result.scheme.pairs;
  if (!pairs?.total) return [];
  const others = result.lines.filter(l => l.key !== line.key);
  const out = [];
  for (const o of others) {
    const into = pairRule(pairs, o.key, line.key);
    if (into) out.push({text: t('link_in', {Art: art(o.card.name, true), x: o.card.name, pct: Math.round(into.conf * 100), n: into.support}), w: into.conf * into.support});
    const from = pairRule(pairs, line.key, o.key);
    if (from) out.push({text: t('link_out', {y: o.card.name, pct: Math.round(from.conf * 100), n: from.support}), w: from.conf * from.support});
  }
  return out.sort((a, b) => b.w - a.w).slice(0, 5).map(x => x.text);
}
function roleSentences(line, result) {
  const out = [];
  const phase = isMain(line) ? phaseOf(line.card) : null;
  if (phase) out.push(t('role_' + phase));
  const kws = [...keywordsOf(line.card)].filter(k => result.scheme.synergyWords?.has(k));
  if (kws.length) out.push(t('role_kw', {list: kws.slice(0, 4).join(', ')}));
  if (line.count > 1) out.push(t('role_copies', {count: line.count}));
  return out;
}
function openView(view) {
  if (!view?.card) return;
  const {card, line} = view;
  const result = last?.result;
  const facts = [];
  if (card.cost != null) facts.push(esc(t('fact_cost', {n: card.cost})));
  if (card.might != null) facts.push(esc(t('fact_might', {n: card.might})));
  for (const d of card.domain || []) facts.push(esc(d));
  if (line) facts.push(esc(t('fact_owned', {have: line.have, count: line.count})));
  const price = line?.price ?? ctx?.cheapest(nameKey(card.name));
  if (price != null) facts.push(esc(t('fact_price', {price: money(price)})));
  const sections = [];
  if (line && result) {
    if (line.reasons?.length) sections.push({title: t('cv_why'), html: `<ul>${line.reasons.map(r => `<li>${esc(reasonText(r))}</li>`).join('')}</ul>`});
    const links = linksOf(line, result);
    if (links.length) sections.push({title: t('cv_links'), html: `<ul>${links.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`});
    const roles = roleSentences(line, result);
    if (roles.length) sections.push({title: t('cv_role'), html: roles.map(x => `<p>${esc(x)}</p>`).join('')});
  }
  openCard({card, subtitle: card.type || '', facts, sections, textTitle: t('cv_text'),
    actions: card.code ? [{href: `buy.html?c=${encodeURIComponent(card.code)}`, text: t('cv_buy')}] : []});
}
// One sentence per card for the "card by card" list: its strongest reasons, a role and its best link.
function cardSentence(line, result) {
  const parts = (line.reasons || []).filter(r => r.code !== 'pro').slice(0, 3).map(reasonText);
  const roles = [...rolesOf(line.card)].filter(r => ['removal', 'draw', 'ramp', 'trick'].includes(r));
  const roleText = roles.length ? t('roleIs', {role: t('role_' + roles[0])}) : null;
  if (roleText && !parts.includes(roleText)) parts.push(roleText);
  const link = linksOf(line, result)[0];
  if (link && !(line.reasons || []).some(r => r.code === 'pair')) parts.push(link);
  return parts.map(p => p.replace(/\.$/, '')).join('. ') + '.';
}
function analysisHtml(result) {
  const main = result.lines.filter(isMain);
  const count = list => list.reduce((n, l) => n + l.count, 0);
  let costSum = 0, costN = 0;
  for (const l of main) if (l.card.cost != null) { costSum += l.card.cost * l.count; costN += l.count; }
  const avg = (costSum / (costN || 1)).toFixed(1);
  const fmt = v => lang === 'hu' ? String(v).replace('.', ',') : String(v);
  const byPhase = ph => main.filter(l => phaseOf(l.card) === ph).sort((a, b) => (b.value || 0) - (a.value || 0));
  const early = byPhase('early'), mid = byPhase('mid'), late = byPhase('late');
  const removal = main.filter(l => rolesOf(l.card).has('removal') || rolesOf(l.card).has('trick')).sort((a, b) => (b.value || 0) - (a.value || 0));
  const draw = main.filter(l => rolesOf(l.card).has('draw')).sort((a, b) => (b.value || 0) - (a.value || 0));
  const finishers = late.filter(l => l.group === 'unit').sort((a, b) => (b.card.might || 0) - (a.card.might || 0) || (b.value || 0) - (a.value || 0));
  // Plan
  const plan = [t('plan_' + (result.scheme.style || 'midrange'), {early: count(early), avg: fmt(avg)})];
  if (result.legend.card.text) plan.push(t('plan_legend', {legend: shortName(result.legend.card.name), text: cleanText(result.legend.card.text).replace(/\s+/g, ' ')}));
  if (result.champion) plan.push(t('plan_champion', {name: result.champion.name}));
  const words = new Map();
  for (const l of main) for (const k of keywordsOf(l.card)) if (result.scheme.synergyWords?.has(k)) words.set(k, (words.get(k) || 0) + l.count);
  const topWords = [...words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (topWords.length) plan.push(t('plan_synergy', {list: topWords.map(([word, n]) => t('plan_synergyItem', {word, n})).join(', ')}));
  if (early.length) plan.push(t('plan_early', {names: listNames(early, 4)}));
  if (finishers.length) plan.push(t('plan_finishers', {names: listNames(finishers, 3)}));
  plan.push(removal.length >= 4 ? t('plan_removal', {n: count(removal), names: listNames(removal, 5)}) : t('plan_noRemoval'));
  if (draw.length) plan.push(t('plan_draw', {names: listNames(draw, 4)}));
  // Structure: composition, curve, runes, battlefields
  const structure = [t('phases', {early: count(early), mid: count(mid), late: count(late)})];
  for (const n of result.notes) if (['composition', 'avgCost', 'cheapUnits', 'interaction', 'runes'].includes(n.code)) structure.push(noteText(n));
  structure.push(t('bfLine', {list: result.battlefields.map(b => `${b.card.name} (${b.line.reasons.map(reasonText).join(', ')})`).join('; ')}));
  // Packages: pair rules with both cards in the deck
  const pairs = result.scheme.pairs, pk = [];
  if (pairs?.total) {
    const seen = new Set();
    for (const a of main) for (const b of main) {
      if (a.key === b.key || seen.has(b.key + '|' + a.key)) continue;
      const rule = pairRule(pairs, a.key, b.key);
      if (!rule) continue;
      seen.add(a.key + '|' + b.key);
      pk.push({a: a.card.name, b: b.card.name, pct: Math.round(rule.conf * 100), n: rule.support, w: rule.conf * rule.support * rule.lift});
    }
  }
  pk.sort((x, y) => y.w - x.w);
  // Watch out
  const watch = result.notes.filter(n => n.kind === 'warn').map(noteText);
  // Card by card, by phase
  const champ = result.lines.filter(l => l.reasons.some(r => r.code === 'champion'));
  const rest = main.filter(l => !champ.includes(l));
  const groups = [
    ['ph_champion', champ], ['ph_early', rest.filter(l => phaseOf(l.card) === 'early')], ['ph_mid', rest.filter(l => phaseOf(l.card) === 'mid')],
    ['ph_late', rest.filter(l => phaseOf(l.card) === 'late' || l.card.cost == null)], ['ph_bf', result.battlefields.map(b => b.line)], ['ph_rune', result.runes.lines], ['ph_side', result.sideboard],
  ].filter(([, list]) => list.length);
  const perCard = groups.map(([key, list]) => `<p class="phase">${esc(t(key))}</p><ul class="per-card">${[...list].sort((a, b) => (a.card.cost ?? 9) - (b.card.cost ?? 9) || (b.value || 0) - (a.value || 0))
    .map(l => `<li class="cv-tap" ${viewAttr(l.card, l)}><b>${l.count}× ${esc(l.card.name)}</b> — ${esc(cardSentence(l, result))}</li>`).join('')}</ul>`).join('');
  return `<details class="sec analysis"><summary><span>${esc(t('analysis'))}</span><b>📖</b></summary>
    <h3>${esc(t('an_plan'))}</h3>${plan.map(x => `<p>${esc(x)}</p>`).join('')}
    <h3>${esc(t('an_structure'))}</h3>${structure.map(x => `<p>${esc(x)}</p>`).join('')}
    <h3>${esc(t('an_packages'))}</h3>${pk.length ? `<ul>${pk.slice(0, 8).map(x => `<li>${esc(t('pkg', {...x, art: art(x.a)}))}</li>`).join('')}</ul>` : `<p>${esc(t('noPackages'))}</p>`}
    <h3>${esc(t('an_watch'))}</h3>${watch.length ? `<ul>${watch.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p>${esc(t('noWatch'))}</p>`}
    <h3>${esc(t('an_cards'))}</h3>${perCard}
  </details>`;
}
function renderResult(result, settingsUsed) {
  last = {result, settingsUsed};
  views = [];
  const group = g => result.lines.filter(l => l.group === g && !l.reasons.some(r => r.code === 'champion'));
  const champion = result.lines.filter(l => l.reasons.some(r => r.code === 'champion'));
  const sort = list => [...list].sort((a, b) => (a.card.cost ?? 9) - (b.card.cost ?? 9) || a.card.name.localeCompare(b.card.name));
  const section = (title, list, opts) => list.length ? `<div class="deck-group">${esc(title)} · ${list.reduce((s, l) => s + l.count, 0)}</div>${sort(list).map(l => lineHtml(l, opts)).join('')}` : '';
  const done = result.need > 0 && result.have >= result.need;
  const icon = {ok: '✓', warn: '⚠', info: '•'};
  const warns = result.notes.filter(n => n.kind === 'warn').length;
  const upgrades = result.upgrades.filter(u => !u.idea), ideas = result.upgrades.filter(u => u.idea);
  const bannedHtml = result.banned.map(b => `<li>${esc(t(b.date ? 'banned' : 'bannedNoDate', {name: b.card.name, date: b.date || '',
    why: b.played ? t('bannedPlayed', {pct: b.played}) : t(b.own ? 'bannedOwn' : 'bannedFit'), replacements: b.replacements.join(', ') || '—'}))}</li>`).join('');
  const main = result.lines.reduce((s, l) => s + l.count, 0);
  let costSum = 0, costN = 0;
  for (const l of result.lines) if (l.card.cost != null) { costSum += l.card.cost * l.count; costN += l.count; }
  const avg = (costSum / (costN || 1)).toFixed(1);
  $('result').innerHTML = `<article class="gen-deck">
    <div class="sum-card">
      <div class="deck-head">
        <img src="${esc(result.legend.card.image || '')}" alt="">
        <span class="deck-title"><strong>${esc(result.legend.card.name)}</strong><small>${result.analyzed ? esc(t('analyzed')) + ' · ' : ''}${esc(result.champion?.name || '')} · ${esc(styleName(result.scheme.style))}</small></span>
      </div>
      ${scoreHtml(result.compare)}
      <div class="kpis">
        <div><b class="${done ? 'ok' : ''}">${result.have}/${result.need}</b><small>${esc(t('kpiOwned'))}</small></div>
        <div><b>${done ? '0' : money(result.cost)}${result.unpriced && !done ? '+' : ''}</b><small>${esc(t('kpiBuy'))}</small></div>
        <div><b>${lang === 'hu' ? avg.replace('.', ',') : avg}</b><small>${esc(t('kpiAvg'))}</small></div>
      </div>
      <div class="sum-actions">
        ${result.analyzed ? '' : `<button type="button" data-action="again">🎲 ${esc(t('againShort'))}</button>`}
        <button type="button" data-action="save">💾 ${esc(t('saveShort'))}</button>
        <button type="button" data-action="copy">📋 ${esc(t('copyShort'))}</button>
      </div>
    </div>

    ${compareHtml(result.compare)}

    <details class="sec" open><summary><span>${esc(t('cards'))}</span><b>${main} + 3 + 12</b></summary>
      <p class="small tap-hint">${esc(t('tapHint'))}</p>
      <div class="deck-cards">
        ${section(t('legendG'), [result.legend], {showReasons: false})}
        ${section(t('championG'), champion)}
        ${section(t('unit'), group('unit'))}
        ${section(t('spell'), group('spell'))}
        ${section(t('gear'), group('gear'))}
        ${section(t('battlefield'), result.battlefields.map(b => b.line))}
        ${section(t('rune'), result.runes.lines)}
        ${section(t('side'), result.sideboard)}
      </div>
    </details>

    <details class="sec"><summary><span>${esc(t('why'))}</span><b class="${warns ? 'warn' : 'ok'}">${warns ? esc(t('warnN', {n: warns})) : '✓'}</b></summary>
      <ul class="notes">${result.notes.map(n => `<li class="note ${n.kind}"><span>${icon[n.kind] || '•'}</span> ${esc(noteText(n))}</li>`).join('')}</ul>
      ${curveHtml(result.lines)}
    </details>

    ${analysisHtml(result)}

    ${upgrades.length ? `<details class="sec"><summary><span>${esc(t('better'))}</span><b>${money(upgrades.reduce((s, u) => s + (u.price || 0) * u.count, 0))}</b></summary>
      <p class="small">${esc(t('betterHint'))}</p><ul class="upgrades">${upgrades.map(u =>
      `<li class="cv-tap" ${viewAttr(u.card)}><img loading="lazy" src="${esc(u.card.image || '')}" alt=""><span><b>${u.count}× ${esc(u.card.name)}</b>${u.replacesAll?.length ? `<small>${esc(t('replaces', {name: [...new Set(u.replacesAll.map(c => c.name))].join(', ')}))}</small>` : ''}</span><span class="cost">${money(u.price == null ? null : u.price * u.count)}</span>${buyLink(u.card)}</li>`).join('')}</ul></details>` : ''}
    ${result.partners?.length ? `<details class="sec"><summary><span>${esc(t('partnersTitle'))}</span><b>${result.partners.length}</b></summary>
      <p class="small">${esc(t('partnersHint'))}</p><ul class="upgrades">${result.partners.map(p =>
      `<li class="cv-tap" ${viewAttr(p.card)}><img loading="lazy" src="${esc(p.card.image || '')}" alt=""><span><b>${esc(p.card.name)}</b><small>${esc(t('partnerLine', {Art: art(p.with, true), with: p.with, pct: p.pct, n: p.n}))}</small></span><span class="cost">${p.have ? esc(t('haveIt')) : money(p.price)}</span>${buyLink(p.card)}</li>`).join('')}</ul></details>` : ''}
    ${ideas.length ? `<details class="sec"><summary><span>${esc(t('ideas'))}</span><b>${ideas.length}</b></summary><ul class="upgrades">${ideas.map(u =>
      `<li class="cv-tap" ${viewAttr(u.card)}><img loading="lazy" src="${esc(u.card.image || '')}" alt=""><span><b>+${u.extra || 1}× ${esc(u.card.name)}</b></span><span class="cost">${money(u.price == null ? null : u.price * (u.extra || 1))}</span>${buyLink(u.card)}</li>`).join('')}</ul></details>` : ''}
    ${bannedHtml ? `<details class="sec"><summary><span>${esc(t('bannedTitle'))}</span><b>${result.banned.length}</b></summary><ul class="notes banned">${bannedHtml}</ul></details>` : ''}
    ${missingHtml(result)}
  </article>`;
}
function renderSuggestions(list, s) {
  const box = $('suggestions');
  box.hidden = false;
  box.innerHTML = `<h2>${esc(t('suggestTitle'))}</h2><ol class="sugg">${list.map((item, i) => `<li>
    <button type="button" data-pick="${esc(item.legend.key)}" class="${i ? '' : 'first'}">
      <img src="${esc(item.legend.card.image || '')}" alt="">
      <span><strong>${esc(item.legend.card.name)}</strong><small>${esc(t('suggestLine2', {score: item.result.compare ? item.result.compare.score : '—', percent: item.result.percent, cost: money(item.result.cost)}))}</small></span>
      <span class="go">›</span></button></li>`).join('')}</ol>`;
  if (list[0]) renderResult(list[0].result, s);
}

function collapseForm(collapsed) {
  const s = settings();
  const legend = s.legend === '__suggest' ? t('summaryAuto') : (ctx.printing(s.legend)?.name || '').split(' - ')[0];
  const mode = t({own: 'modeOwn', budget: 'modeBudget', best: 'modeBest', pro: 'modePro'}[s.mode]);
  $('form-summary-text').textContent = [legend, s.style === 'auto' ? t('styleAuto') : styleName(s.style), mode + (s.mode === 'budget' ? ' ' + money(s.budget) : '')].join(' · ');
  $('builder-form').classList.toggle('collapsed', collapsed);
}
$('form-summary').addEventListener('click', () => collapseForm(false));


/* ---------- missing cards as one copyable list ---------- */
// Official card names use a comma ("Master Yi, Tempered"); the catalogue writes " - ".
const buyName = name => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').replace(' - ', ', ');
function missingLines(result) {
  const all = [result.legend, ...result.lines, ...result.battlefields.map(b => b.line), ...result.runes.lines, ...(result.sideboard || [])];
  const merged = new Map();
  for (const l of all) {
    const need = l.count - (l.have || 0);
    if (need <= 0) continue;
    const key = l.key || nameKey(l.card.name);
    const prev = merged.get(key);
    if (prev) { prev.n += need; continue; }
    merged.set(key, {n: need, card: l.card, price: l.price});
  }
  // A card in main and sideboard counts once against the collection.
  for (const [key, m] of merged) {
    const total = all.filter(l => (l.key || nameKey(l.card.name)) === key).reduce((s, l) => s + l.count, 0);
    m.n = Math.max(0, Math.min(m.n, total - ctx.ownedCount(key)));
    if (!m.n) merged.delete(key);
  }
  return [...merged.values()];
}
function missingHtml(result) {
  const list = missingLines(result);
  if (!list.length) return `<details class="sec" open><summary><span>${esc(t('missTitle'))}</span><b>✓</b></summary><p>${esc(t('missNone'))}</p></details>`;
  const text = list.map(m => `${m.n} ${buyName(m.card.name)}`).join('\n');
  const cost = list.reduce((s, m) => s + (m.price ?? 0) * m.n, 0);
  const count = list.reduce((s, m) => s + m.n, 0);
  return `<details class="sec missing-list" open><summary><span>${esc(t('missTitle'))}</span><b>${count}</b></summary>
    <p class="small">${esc(t('missHint'))}</p>
    <textarea readonly rows="${Math.min(14, list.length + 1)}" id="missing-text" spellcheck="false">${esc(text)}</textarea>
    <div class="miss-foot"><span>${esc(t('missTotal', {n: count, cost: money(cost)}))}</span><button type="button" data-action="copyMissing">${esc(t('copyMissing'))}</button></div>
  </details>`;
}

/* ---------- analysing a deck the user brings ---------- */
// Card names in text lists: "Poppy, Paragon", "Poppy - Paragon", "3x Name", "Name x3", codes like UNL-116.
const looseKey = name => String(name || '').replace(/\s*\([^)]*\)\s*$/, '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function parseDeckText(source) {
  const byLoose = new Map();
  for (const card of ctx.catalog.cards) { const k = looseKey(card.name); const prev = byLoose.get(k); if (!prev || (prev.promo && !card.promo)) byLoose.set(k, card); }
  const cards = new Map(), side = new Map(), unknown = [];
  let inSide = false;
  for (const raw of source.split(/\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^side\s*board\s*:?$/i.test(line)) { inSide = true; continue; }
    if (/^(main( deck)?|legend|champion|runes?|battlefields?|deck|units?|spells?|gear)\s*:?(\s*\d+\/?\d*)?$/i.test(line)) continue;
    let count = 1, rest = line, m;
    if ((m = line.match(/^(\d+)\s*x?\s+(.+)$/i))) { count = Number(m[1]); rest = m[2]; }
    else if ((m = line.match(/^(.+?)\s+x?\s*(\d+)$/i))) { rest = m[1]; count = Number(m[2]); }
    const card = ctx.byCode.get(rest.trim().toUpperCase()) || byLoose.get(looseKey(rest));
    if (!card) { unknown.push(line); continue; }
    const target = inSide ? side : cards;
    target.set(card.code, (target.get(card.code) || 0) + count);
  }
  return {cards: [...cards], sideboard: [...side], champion: null, unknown};
}
function parseDeckSource(source) {
  // RiftAtlas community link: these lists are in the daily community download.
  const community = source.match(/decks\/community\/([\w-]+)/i);
  if (community) {
    const deck = (data.community?.decks || []).find(d => d.id === community[1]);
    if (!deck) throw Object.assign(new Error('unknownCommunity'), {code: 'anUnknownCommunity'});
    return {cards: deck.cards, sideboard: deck.sideboard || [], champion: deck.champion || null, unknown: []};
  }
  const code = extractDeckCode(source);
  if (code) {
    const deck = decodeDeck(code);
    const conv = list => list.map(({code: c, count}) => [ctx.byCode.get(c.toUpperCase())?.code || c, count]);
    return {cards: conv(deck.main), sideboard: conv(deck.sideboard || []), champion: deck.champion?.code || deck.champion || null, unknown: [], code};
  }
  if (/^\s*(\w+=\w+(:\d+)?,?)+\s*$/.test(source) || /^[A-Z]{2,4}-[\w]+:\d+(,[A-Z]{2,4}-[\w]+:\d+)*$/i.test(source.trim())) {
    // "CODE:n,CODE:n" (links from the decks page for saved decks without a deck code)
    return {cards: source.trim().split(',').map(x => x.split(':')).map(([c, n]) => [c, Number(n) || 1]), sideboard: [], champion: null, unknown: []};
  }
  return parseDeckText(source);
}
async function analyze(source) {
  if (!ctx) return;
  const error = $('analyze-error');
  error.textContent = '';
  source = String(source || '').trim();
  if (!source) { error.textContent = t('anEmpty'); return; }
  let parsed;
  try { parsed = parseDeckSource(source); } catch (e) { error.textContent = t(e.code || 'anBadCode'); return; }
  const result = analyzeDeck(ctx, parsed);
  if (result.error) { error.textContent = t('anNoLegend') + (parsed.unknown.length ? ' ' + t('anUnknown', {list: parsed.unknown.slice(0, 5).join('; ')}) : ''); return; }
  if (parsed.unknown.length) result.notes.unshift({kind: 'warn', code: 'unknownLines', vars: {list: parsed.unknown.slice(0, 8).join('; ')}});
  $('suggestions').hidden = true;
  renderResult(result, {...settings(), legend: result.legend.key, analyze: true, style: 'auto'});
  collapseForm(true);
  $('analyze-box').open = false;
  $('result').scrollIntoView({behavior: 'smooth', block: 'start'});
}
$('analyze-form').addEventListener('submit', event => { event.preventDefault(); analyze($('analyze-source').value); });

/* ---------- actions ---------- */
async function generate({variant = false} = {}) {
  if (!ctx) return;
  const button = $('generate');
  button.disabled = true; button.textContent = t('working');
  await new Promise(r => setTimeout(r, 30));
  try {
    const s = settings();
    seed = variant ? seed + 1 : 0;
    persist();
    const options = {style: s.style, mode: s.mode, budget: s.budget, experimental: s.experimental, forced: s.forced, exclude: s.exclude, sideboard: s.sideboard, seed};
    if (s.legend === '__suggest') {
      const list = suggestLegends(ctx, {style: s.style, budget: s.mode === 'budget' ? s.budget : 0});
      renderSuggestions(list.map(item => ({...item, result: buildDeck(ctx, {...options, legendKey: item.legend.key})})), s);
    } else {
      $('suggestions').hidden = true;
      renderResult(buildDeck(ctx, {...options, legendKey: s.legend}), s);
    }
    collapseForm(true);
    $('result').scrollIntoView({behavior: 'smooth', block: 'start'});
  } finally {
    button.disabled = false; button.textContent = t('generate');
  }
}
$('builder-form').addEventListener('submit', event => { event.preventDefault(); generate(); });
$('builder-form').addEventListener('input', event => { updateForm(); if (event.target.id !== 'forced' && event.target.id !== 'exclude') persist(); });
document.addEventListener('click', async event => {
  const tap = event.target.closest('[data-cv]');
  if (tap && !event.target.closest('a, button')) { openView(views[Number(tap.dataset.cv)]); return; }
  const pick = event.target.closest('[data-pick]');
  if (pick) { $('legend').value = pick.dataset.pick; $('suggestions').hidden = true; generate(); return; }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action || !last) return;
  const {result} = last;
  const all = [result.legend, ...result.lines, ...result.battlefields.map(b => b.line), ...result.runes.lines];
  if (action === 'again') {
    if ($('legend').value === '__suggest') $('legend').value = result.legend.key;
    generate({variant: true});
  }
  if (action === 'save') {
    const decks = store.savedDecks();
    decks.unshift({id: 'd' + Date.now().toString(36), name: t('deckName', {legend: result.legend.card.name, style: styleName(result.scheme.style)}),
      code: null, cards: all.map(l => [l.card.code, l.count]), createdAt: new Date().toISOString()});
    store.saveDecks(decks);
    event.target.closest('[data-action]').textContent = t('saved');
  }
  if (action === 'copyMissing') {
    const text = $('missing-text')?.value || '';
    try { await navigator.clipboard.writeText(text); event.target.closest('[data-action]').textContent = t('copied'); }
    catch { $('missing-text').select(); }
  }
  if (action === 'copy') {
    const side = result.sideboard.length ? '\n\nSideboard:\n' + result.sideboard.map(l => `${l.count} ${l.card.name}`).join('\n') : '';
    const text = all.map(l => `${l.count} ${l.card.name}`).join('\n') + side;
    try { await navigator.clipboard.writeText(text); event.target.closest('[data-action]').textContent = t('copied'); } catch { prompt('', text); }
  }
});

/* ---------- language, profile, boot ---------- */
function applyText() {
  document.documentElement.lang = lang;
  document.title = 'Riftbound · ' + t('title');
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-tp]')) el.placeholder = t(el.dataset.tp);
  $('lang').textContent = lang.toUpperCase();
}
$('lang').onclick = () => {
  lang = lang === 'hu' ? 'en' : 'hu';
  try { localStorage.setItem('riftbound-language', lang); } catch {}
  applyText(); updateForm();
  if (ctx) { fillLegends(); if (last) renderResult(last.result, last.settingsUsed); }
};
const profileUi = mountProfiles($('profile-button'), {onChange: async () => {
  profileUi.refresh();
  await rebuildContext();
  if (last?.settingsUsed?.analyze) analyze($('analyze-source').value);
  else if (last) generate();
}});
mountNav('decks');

async function boot() {
  applyText(); restore(); updateForm();
  try {
    data = await loadData();
    await rebuildContext();
  } catch {
    $('data-meta').textContent = t('loadFailed');
    return;
  }
  fillLegends(); updateForm();
  const fetched = data.decks.fetchedAt ? new Date(data.decks.fetchedAt).toLocaleDateString(lang === 'hu' ? 'hu-HU' : 'en-GB') : '—';
  $('data-meta').textContent = t('dataMeta', {decks: ctx.tournament.length, events: ctx.events.size, cards: ctx.byName.size, date: fetched}) + (ctx.community.length ? t('dataMetaCommunity', {n: ctx.community.length}) : '')
    + (Object.keys(data.prices).length ? '' : ' · ⚠ ' + t('pricesMissing'));
  // builder.html?code=<deck code> or ?cards=CODE:n,CODE:n (from the decks page) opens straight into the analysis.
  const params = new URLSearchParams(location.search);
  const incoming = params.get('code') || params.get('cards');
  if (incoming) { $('analyze-source').value = incoming; $('analyze-box').open = true; analyze(incoming); }
}
boot();

document.addEventListener('keydown', event => {
  const tap = event.target.closest?.('[data-cv]');
  if (tap && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openView(views[Number(tap.dataset.cv)]); }
});
