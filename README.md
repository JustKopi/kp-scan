# Kopi Riftbound – gyűjtemény + kártyaszkenner (v22)

## Mi változott a v21-hez képest

- **Új: `/scan` oldal.** Telefonos kártyaszkenner, a felismerés a telefonon fut, szerver nélkül.
  - **Egyesével (alapértelmezett):** tartsd a lapot a keretbe. ~0,2 mp után pittyen, és a lap már bent is van a gyűjteményben. Ezután jöhet a következő. Ugyanazt a lapot újra beolvassa, ha közben kivetted a keretből, így a duplikátumok is számolódnak.
  - **Több lap:** fotó az asztalon szétterített lapokról. Minden lapot számozott keret jelöl: zöld = felismerve, sárga = nem biztos (koppints a helyesre), piros = nem ismerte fel (szkenneld külön). A „Hozzáadás” gomb egyszerre veszi fel az összeset.
  - **Foil:** Auto / Normál / Foil kapcsoló. Ha egy lapnak csak foil vagy csak normál változata létezik, az automatikus. Az Auto mód a csillogásból becsül, ez **kísérleti** (lásd lent). Minden beolvasott lapnál egy koppintással átállítható.
  - A menet listájában minden lap visszavonható (↶), és cserélhető a hasonló változatára (pl. promó ↔ alap).
  - Kézi keresés 🔍 arra az esetre, ha egy lap egyáltalán nem ismerhető fel.
  - A mentés sorban áll, és újrapróbálkozik. Ha elmegy a net, semmi nem vész el, és a duplán elküldött műveletek sem számolódnak kétszer.
- **Gyűjtemény oldal:** Szkenner gomb a fejlécben. A lap részleteinél a tulajdonos +/− gombbal javíthatja a darabszámot. A nyelv magyar, ha a telefon magyar.
- **Backend (worker/index.js) újraírva:** katalógus-gyorsítótár, képproxy, felismerési index tárolása, idempotens darabszám-műveletek (`/api/collection/apply`). A Riftbuddy import továbbra is működik.

## Telepítés

Ugyanúgy, mint eddig: a projekt fájljait le kell cserélni, majd

```
npm run build
npm run validate
```

és telepíteni ugyanarra a ChatGPT Sites projektre (`.openai/hosting.json` változatlan). A `COLLECTION_OWNER_EMAIL` környezeti változóra ugyanúgy szükség van.

**Adatok:** a meglévő gyűjtemény (`collections/shared.json`) érintetlen marad. Az első módosításkor átmásolódik az új `collections/shared-v2.json` kulcsra. Ha vissza kell állni a v21-re, a régi adat megvan, csak az azóta beolvasott lapok hiányoznak belőle.

## Első indítás

A szkenner első megnyitásakor (bejelentkezett tulajdonosként, lehetőleg wifin) a telefon egyszer letölti az összes kártyaképet, és felismerési adatot készít belőlük. ~1000 lapnál ez pár perc lehet. Az eredmény felkerül a szerverre, így minden további eszköz és megnyitás azonnal indul. Új szett megjelenésekor csak az új lapokat dolgozza fel.

## Fontos tudnivalók

- **Valódi lapokkal még nem tesztelt.** A felismerést mesterséges lapokon és szimulált kameraképeken mértem (dőlés, rossz fény, színeltolódás, tükröződés, homály). Egyesével 12/12 lap jó volt egy videós végigszkennelésben, fotónként 95% körül, téves elfogadás nélkül. Több lapos fotón a megtalált lapok 100%-át ismerte fel, a lapok kb. 96%-át találta meg. Valódi Riftbound lapokkal más lehet. Ha sok a „nem ismerem fel” vagy a téves találat, a ⚙ menüben a **Felismerési szigor** állítható, a **Pontszámok mutatása** pedig segít belőni.
- **Foil-felismerés:** a szimulált foilokat elkapta, de a normál lapok kb. 10%-át is foilnak nézte. A valódi foil csillogása más, ezért ez a legbizonytalanabb rész. Ha zavar, használd a Normál/Foil kapcsolót. A ⚙ menüben a küszöb is állítható.
- **Több lap mód:** az OpenCV.js-t a jsDelivr CDN-ről tölti be (~9 MB, csak ebben a módban). Ha a tárhely biztonsági beállításai tiltják a külső szkriptet, a több lap mód hibát jelez, az egyesével mód ettől függetlenül működik.
- A kamera csak HTTPS-en működik (a chatgpt.site az). iPhone-on Safari 16.4+ ajánlott.

## Tesztek (fejlesztéshez, nem kell a telepítéshez)

A `tests/` mappában vannak: helyi szerver memóriás R2-vel (`dev-server.mjs`), pontosságmérés (`accuracy.mjs`, `multi.mjs`), böngészős tesztek kamuvideóval (`e2e-*.mjs`) és a szintetikus lapgenerátor (`tests/synth/`). Ezekhez `sharp`, `@techstark/opencv-js` és `playwright` kell.
