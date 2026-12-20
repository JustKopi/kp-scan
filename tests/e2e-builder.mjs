// Deck generator page: suggestion, generation in each mode, save, language switch.  (needs npm run serve)
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require = createRequire('/opt/npm-tools/node_modules/');
const {chromium} = require('playwright');
const URL_ = 'http://localhost:8080/kp-scan/';
const b = await chromium.launch({executablePath: '/usr/bin/google-chrome'});
const p = await b.newPage({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true});
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
await p.addInitScript(() => localStorage.setItem('riftbound-language', 'hu'));
await p.goto(URL_ + 'builder.html');
const owned = process.env.OWNED ? JSON.parse(readFileSync(process.env.OWNED, 'utf8')) : null;
if (owned) { await p.evaluate(async ops => { const s = await import('./store.js'); await s.applyOps(ops); }, owned); await p.reload(); }
await p.waitForFunction(() => document.querySelectorAll('#legend option').length > 1);
console.log('meta:', await p.textContent('#data-meta'));
await p.screenshot({path: '/tmp/b0.png'});
// suggestion mode
await p.click('#generate');
await p.waitForSelector('#suggestions .sugg li');
console.log('suggestions:', await p.$$eval('#suggestions .sugg strong', s => s.map(x => x.textContent.trim().replace(/\s+/g, ' '))));
console.log('collapsed form:', await p.textContent('#form-summary'));
await p.click('#suggestions [data-pick]');
await p.waitForSelector('#result .gen-deck');
for (const mode of ['0', '1', '2', '3']) {
  if (await p.isVisible('#form-summary')) await p.click('#form-summary');
  await p.check(`input[name="mode"][value="${mode}"]`, {force: true});
  await p.click('#generate');
  await p.waitForTimeout(200);
  const meta = (await p.textContent('#result .kpis')).replace(/\s+/g, ' ').trim() + ' | score ' + ((await p.textContent('#result .score-card')).replace(/\s+/g, ' ').slice(0, 90));
  const notes = await p.$$eval('#result .note', n => n.length);
  const counts = await p.$$eval('#result .deck-group', g => g.map(x => x.textContent));
  console.log(`mode ${mode}:`, meta, '| notes', notes, '|', counts.join(' / '));
}
await p.click('#form-summary');
await p.check('input[name="mode"][value="1"]', {force: true});
await p.click('#generate');
await p.waitForTimeout(200);
await p.screenshot({path: '/tmp/b1.png', fullPage: true});
await p.click('[data-action="again"]');
await p.waitForTimeout(200);
await p.click('[data-action="save"]');
console.log('saved decks:', await p.evaluate(async () => (await import('./store.js')).savedDecks().map(d => d.name + ' ' + d.cards.reduce((s, [, n]) => s + n, 0))));
await p.click('#lang');
await p.waitForTimeout(150);
console.log('EN score:', (await p.textContent('#result .score-text')).trim());
await p.click('#result .card-row summary');
console.log('tap reason:', await p.textContent('#result .card-row[open] .why'));
await p.screenshot({path: '/tmp/b2.png'});
console.log('errors', errs);
await b.close();
