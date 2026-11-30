// Same as e2e-scan, with the OpenCV edge engine active (served locally).
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require = createRequire('/opt/npm-tools/node_modules/');
const {chromium} = require('playwright');
const BASE = 'http://localhost:8080/kp-scan';
const video = JSON.parse(readFileSync('/home/claude/synth/video.json'));
const browser = await chromium.launch({executablePath: '/usr/bin/google-chrome', args: [
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
  '--use-file-for-fake-video-capture=/home/claude/synth/scan.y4m', '--autoplay-policy=no-user-gesture-required',
]});
const page = await browser.newPage({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, hasTouch: true, isMobile: true, serviceWorkers: 'block'});
await page.route(/opencv\.js$/, route => route.fulfill({body: readFileSync('/home/claude/kp-scan/node_modules/@techstark/opencv-js/dist/opencv.js'), contentType: 'text/javascript'}));
page.on('pageerror', e => console.log('PAGEERROR', e.message));
const logs = [];
page.on('console', m => logs.push(m.type() + ': ' + m.text()));
page.on('pageerror', e => logs.push('pageerror: ' + e.message));
await page.addInitScript(() => (localStorage.setItem('kopi-scan-settings', JSON.stringify({debug: true, delay: 0, version: 2})), localStorage.setItem('kopi-scan-help-seen', '1')));
await page.goto(BASE + '/scan.html');
let t = Date.now();
await page.waitForFunction(() => !document.getElementById('start-button').disabled, null, {timeout: 240000});
console.log('index ready in', ((Date.now() - t) / 1000).toFixed(1) + 's:', await page.textContent('#progress-text'));
await page.screenshot({path: '/tmp/scan-start.png'});
await page.click('#start-button');
t = Date.now();
await page.waitForTimeout(video.seconds * 1000 * 0.33);
await page.screenshot({path: '/tmp/scan-mid.png'}); await page.waitForSelector('#confirm:not([hidden])', {timeout: 8000}).then(() => page.screenshot({path: '/tmp/scan-confirm.png'})).catch(() => console.log('no confirm seen'));
await page.waitForTimeout(video.seconds * 1000 * 0.67 - 300);
const scanned = await page.$$eval('#session-list .item', items => items.map(li => li.querySelector('small').textContent.replace(/ · Common/, '') + '|' + li.querySelector('.finish').textContent).reverse());
await page.screenshot({path: '/tmp/scan-end.png', fullPage: true});
console.log('expected', video.sequence.map((c, i) => c + (video.foil[i] ? '*' : '')).join(' '));
console.log('scanned ', scanned.join(' '));
await page.waitForTimeout(1500);
console.log('sync:', await page.textContent('#sync-status'));
await page.goto(BASE + '/');
await page.waitForSelector('#content .tile');
await page.fill('#search', 'SYN-021');
await page.waitForTimeout(300);
console.log('collection shows SYN-021:', await page.textContent('#content .tile .tile-count').catch(() => 'missing'), '| total', await page.textContent('#total'));
console.log(logs.filter(l => !l.startsWith('debug')).slice(0, 10).join('\n'));
await browser.close();
