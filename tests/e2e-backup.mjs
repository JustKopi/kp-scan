// Backup export → import on a "new device"; Riftbuddy import with an unknown card.
import {createRequire} from 'node:module';
const require = createRequire('/opt/npm-tools/node_modules/');
const {chromium} = require('playwright');
const URL_ = 'http://localhost:8080/kp-scan/';
const b = await chromium.launch({executablePath: '/usr/bin/google-chrome'});
const a = await (await b.newContext()).newPage();
await a.goto(URL_);
await a.waitForSelector('#content .tile');
const backup = await a.evaluate(async () => {
  const s = await import('./store.js');
  await s.applyOps([{code: 'SYN-005', finish: 'foil', delta: 3}]);
  return s.exportBackup();
});
const c = await (await b.newContext()).newPage();
await c.goto(URL_);
await c.waitForSelector('#content .tile');
console.log(await c.evaluate(async backup => {
  const s = await import('./store.js');
  const r1 = await s.importRiftbuddy(backup);
  const r2 = await s.importRiftbuddy(JSON.stringify({'syn-006-166': {normal: 2, foil: 0}, 'zzz-999-1': {normal: 1, foil: 0}}));
  return {r1, r2, syn5: await s.counts('SYN-005'), syn6: await s.counts('SYN-006')};
}, backup));
await b.close();
