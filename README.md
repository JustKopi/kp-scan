# kp-scan – Riftbound gyűjtemény és kártyaszkenner

**Oldal:** https://justkopi.github.io/kp-scan/ · **Szkenner:** https://justkopi.github.io/kp-scan/scan.html

## Hogyan működik

- **Statikus oldal a GitHub Pages-en, szerver nélkül.** A gyűjtemény a böngészőben, az adott eszközön tárolódik (localStorage). Első megnyitáskor a v21-es gyűjteményből indul (`public/data.json`).
- A **GitHub Action** (`.github/workflows/pages.yml`) minden push után és naponta egyszer:
  1. letölti a teljes Riftbound katalógust (DotGG),
  2. letölti az összes kártyaképet, és kiszámolja belőlük a **felismerési indexet** (`data/index.bin`),
  3. letölti a Cardmarket trendárakat és az ECB EUR/HUF árfolyamot,
  4. kiteszi az egészet a Pages-re.

  Az új kártyák és az árak így maguktól frissülnek.
- **A felismerés a telefonon fut** (`public/scan/core.js`). Az oldal egyszer letölti az indexet (pár MB), utána minden helyben történik.

## Funkciók

- **Profilok:** minden profilnak (pl. neked és a barátnődnek) külön gyűjteménye és kívánságlistája van ugyanazon az eszközön. Váltani a gyűjtemény fejlécében vagy a szkennerben az „Ide szkennelsz” gombbal lehet.
- **Szettek nézet:** szettenként mutatja, hány százalék van meg, mi hiányzik, és mennyibe kerülne befejezni. A ☆ gombbal a lap a kívánságlistára kerül.
- **Offline:** egy online megnyitás után a gyűjtemény és a szkenner net nélkül is működik (service worker). A kártyaképek közül azok vannak meg, amelyeket már egyszer láttál.
- **Telefonon:** alsó menüsor (Gyűjtemény / Szkenner / Szettek / Profil), kompakt fejléc, háromoszlopos rács gyors −/+ gombokkal, a szűrők egy „Szűrők” gomb mögött.
- **Alapprofilok:** Minotauruszx (az eredeti gyűjtemény) és Kopi (üresen indul).

- **Deckek** (`decks.html`): a RiftAtlas friss versenydeckjei (naponta frissítve) és a saját deckjeid, összevetve az aktív profil gyűjteményével: hány % van meg, mi hiányzik, mennyibe kerülne befejezni. Saját deck létrehozható RiftAtlas linkből/kódból, listából („3 Blade Twirler”), vagy kézzel. Ugyanazon lap bármelyik nyomata (promó, alternatív kép, másik szett) beszámít.

- **Pakligenerátor** (`builder.html`, a Deckek oldal „Generátor” füle): a RiftAtlas versenypaklikból legendenként megtanulja a „sémát” (mely lapokat hány példányban játsszák a profik, egység/varázslat/gear arány, energiagörbe, rúnaelosztás, battlefieldek, sideboard), és ebből épít új paklit.
  - **Miből építsen:** csak saját lapok → saját + költségkeret (a keretből a legtöbbet érő lapcseréket veszi meg) → a legerősebb pakli → egy valódi versenylista alapján.
  - **Beállítások:** legend (vagy „Ajánlj nekem”, ami a gyűjteményhez legjobban illő legendeket keresi), stílus (aggro / midrange / control), meta-hű ↔ kísérletező csúszka, kötelező és kihagyandó lapok, sideboard.
  - **Indoklás:** minden lapnál ott van, miért került bele (alaplap a profik X%-ánál, szinergia, eltávolítás stb.), a pakli egészére pedig ellenőrzések: típusarány, görbe, legalább 9 db 2–4 költségű egység, legalább 6 interakció, rúnaelosztás. Alatta a „Még jobb lenne” lista árral, és hogy mi menne ki helyette.
  - **Tiltott lapok** soha nem kerülnek a paklikba. Ha egy tiltott lap illett volna ide, csak megjegyzésként szerepel, a tiltás dátumával (`public/banlist.json`) és azzal, hogy mi van a helyén.
  - **Közösségi paklik:** a napi build a RiftAtlas legnépszerűbb („Trending”) közösségi paklijait is letölti legendenként (`scripts/community.mjs`, a listát a GitHub gépén lévő fej nélküli Chrome olvassa, a paklioldalakat sima HTTP; a már ismert paklikat a `data` ág előző napi mentéséből veszi). Ezek gyengébb jelként számítanak a versenyeredmények mellett (klónozás, kedvelés és frissesség szerint súlyozva), és ezekből jönnek a „X mellé a paklik 95%-a Y-t is tesz” összefüggések. Ilyen szabály csak akkor jelenik meg, ha legalább 5 pakli használja X-et, és Y X mellett jóval gyakoribb, mint általában.
  - **Mérce versenyeredmény nélkül:** ha egy legendnek nincs versenypaklija, a pontszám a népszerű közösségi paklikhoz méri a paklit, ha pedig az sincs, az azonos két domaint használó legendek versenypaklijaihoz. Ilyenkor a pontszám mellett „Becslés” jelzés áll, és az ajánlóban kisebb súllyal számít.
  - **Saját pakli elemzése:** a generátor oldalon bemásolható egy RiftAtlas-link (versenydeck vagy a letöltött közösségi paklik közül), pakli kód vagy szöveges lista („3 Master Yi, Tempered”). A pakli változtatás nélkül kap pontszámot, laponkénti indoklást, szabály-ellenőrzést (40 lap, 3 battlefield, 12 rúna, max 3 példány, domain, signature, tiltott lapok) és ötleteket. A Deckek oldalon minden paklinál van „🔍 Elemzés” gomb. Minden pakli végén a hiányzó lapok egymás alá, „darab név” formában másolhatók csoportos vásárláshoz (Cardmarket Wants, TCGplayer Mass Entry).
  - **Vásárlás:** minden lap mellett egy 🛒 link (`buy.html?c=<kód>`) a lap legolcsóbb kiadásának Cardmarket-oldalára visz, a generátorban és a Deckek oldalon is.
  - A számítás a telefonon fut, a motor `public/builder-engine.js`. Teszt: `node tests/builder-engine.mjs` (szintetikus adat), oldalteszt: `tests/e2e-builder.mjs`.

## Asztal (`play.html`)

Kézi virtuális asztal 1v1 gyakorláshoz, a Deckek oldal „Asztal” füléről. **Nem tartatja be a szabályokat**: a lapokat a játékosok mozgatják, a program csak számol, naplóz és jelez.

- **Pakli:** saját deck, versenydeck, vagy beillesztett RiftAtlas / Piltover Archive kód vagy lista. A Legendet, Championt, rúnákat és battlefieldeket a kártyatípusokból válogatja szét, és jelzi, ha a pakli nem 40 + 12 + 3, vagy tiltott lap van benne.
- **Online szoba:** 5 betűs kód vagy link. A kapcsolatot a kopidev-web Supabase-projekt Realtime üzenetei adják (`public/play-net.js`), adatbázist nem használ. A játék a házigazda böngészőjében fut, és minden lépés után elküldi az állapotot. Újratöltés után a „Folytatás” gomb visszahozza.
- **Egyedül:** két paklival, oldalváltással, opcionálisan mindkét kéz látszik.
- **Előkészítés:** Duel (véletlen battlefield) vagy Match (választott), 4 lap, mulligan legfeljebb 2 lappal, a második játékos első körében 3 rúna.
- **Kör:** „Kör kezdése” = Awaken + Channel + Draw, a Hold-ra jogosult battlefield gombja villog. „Kör vége” gyógyít és üríti a Rune Poolt.
- **Fizetés-segéd:** kijátszáskor kiszámolja, melyik rúnát kell exhaustolni és melyiket recycle-ölni; ha nincs elég, megkérdezi, kijátszod-e mégis.
- **Jelzések:** final point (7 pontnál Conquer → lap helyett pont csak, ha minden más battlefieldről pontoztál), 8 pontnál győzelem rögzítése, Showdown Focus és passzok, Might összeg battlefieldenként.
- **Kényelem:** húzd-és-ejtsd, koppintásra menü, nagyítás (hosszú nyomás), sebzés/buff/Might/stun jelölők, Chain, Hidden helyek, pakli átnézése / felső lapok, Burn, Burn Out, kocka és pénz, chat és gyorsüzenetek, visszavonás (Ctrl+Z) és visszatekerés a napló bármely pontjára (utolsó 40 lépés), animációk és hangok, gyorsbillentyűk.
- **Telefonon** saját elrendezés álló és fekvő helyzetre: a rúnák és a paklik kis gombok, koppintásra alulról nagy kártyakép és nagy gombok jönnek fel. Mozgatás: koppintás → „Mozgatás: koppints a célra”, vagy nyomd meg ~0,3 mp-ig a lapot és húzd (a sima húzás görget). Fekve a kéz és a gombok jobb oldalt vannak.
- A rejtett lapok (kéz, pakli) a böngésző memóriájában ott vannak, csak a felület nem mutatja: barátok közti gyakorlásra készült.
- Teszt: `node tests/play-engine.mjs`.

## Szkenner

- **Egyesével (alapértelmezett):** tartsd a lapot a keretbe. Pittyen, és a lap már bent is van; alul 3 másodpercig egy kis kártya mutatja, mit vett fel („✕ Nem ez” / „Tovább”). Ugyanazt a lapot újra beolvassa, ha közben kivetted a keretből.
- Sötét vagy üres képen nem ismer fel semmit. Ha a kép alapján nem dönt, kiolvassa a lap kódját, majd a nevét, és a teljes katalógusban keres.
- **Szünet** gomb a kamerakép alján; a többi beállítás a „⋯” menüben.
- **Több lap:** fotó az asztalra kirakott lapokról. Minden lapot számozott keret jelöl: zöld = felismerve, sárga = nem biztos (koppints a helyesre), piros = nem ismerte fel (szkenneld külön). Ehhez az OpenCV.js a jsDelivr CDN-ről töltődik be.
- **Foil:** Auto / Normál / Foil. Az Auto kísérleti, de minden beolvasott lapnál egy koppintással javítható.
- Van visszavonás, változatcsere (promó ↔ alap) és kézi keresés.

## Más eszköz, biztonsági mentés

Az oldal alján lehet letölteni a biztonsági mentést (JSON). Egy másik eszközön az **Import** gombbal tölthető be. Az Import a Riftbuddy JSON exportot is elfogadja.

## Helyi futtatás

```
npm ci
npm run build      # valódi adatok letöltése és az index számolása (net kell hozzá)
npm run serve      # http://localhost:8080/kp-scan/
```

Net nélkül, a szintetikus tesztlapokkal: `SOURCE_DIR=<mappa catalog.json + cards/> npm run build` (generátor: `tests/synth/`).

## Első beállítás (egyszer)

GitHub → a repó **Settings → Pages → Build and deployment → Source: GitHub Actions**. Utána az **Actions** fülön a „Build and deploy site” újrafuttatható, vagy elég egy push.
