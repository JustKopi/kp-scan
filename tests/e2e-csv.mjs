// CSV import: the site's own export (HU/EN) and a generic "name,quantity,finish" list.
import {createRequire} from 'node:module';
const require = createRequire('/opt/npm-tools/node_modules/');
const {chromium} = require('playwright');
const b = await chromium.launch({executablePath: '/usr/bin/google-chrome'});
const p = await b.newPage();
await p.route(/dotgg/, r => r.abort());
await p.goto('http://localhost:8080/kp-scan/');
await p.waitForSelector('#content .tile');
console.log(await p.evaluate(async () => {
  const s = await import('./store.js');
  const own = '﻿"Kód";"Lap";"Normál db";"Foil db";"Összes példány";"Normál trend EUR";"Foil trend EUR";"Cardmarket"\r\n"SYN-010";"x";"2";"1";"3";"";"";""\r\n"SYN-011";"y";"0";"4";"4";"";"";""';
  const generic = 'Name,Quantity,Finish\nAncient River,3,Foil\nNo Such Card,1,Normal';
  const r1 = await s.importCsv(own);
  const cat = await s.loadCatalog();
  const name = cat.cards.find(c => c.code === 'SYN-012').name;
  const r2 = await s.importCsv(generic.replace('Ancient River', name));
  return {r1, r2, a: await s.counts('SYN-010'), b: await s.counts('SYN-011'), c: await s.counts('SYN-012')};
}));
await b.close();
