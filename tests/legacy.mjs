// Legacy v21 data (array in collections/shared.json) is read and migrated on first write.
import {pathToFileURL} from 'node:url';
const store = new Map();
let n = 0;
const bucket = {
  async get(key) { const e = store.get(key); return e && {httpEtag: e.etag, json: async () => JSON.parse(e.body)}; },
  async put(key, body, o = {}) {
    const e = store.get(key), m = o.onlyIf?.get('If-Match'), none = o.onlyIf?.get('If-None-Match');
    if ((m && (!e || e.etag !== m)) || (none === '*' && e)) return null;
    store.set(key, {body, etag: 'e' + ++n}); return {};
  },
};
store.set('collections/shared.json', {etag: 'old', body: JSON.stringify([{id: 'ven-002-166', code: 'VEN-002', name: 'Blade Twirler', normal: 7, foil: 2, domain: [], type: 'Unit', rarity: 'Common'}])});
const worker = (await import(pathToFileURL(process.cwd() + '/dist/server/index.js').href)).default;
const env = {BUCKET: bucket, COLLECTION_OWNER_EMAIL: 'o@x.hu'};
const owner = {'oai-authenticated-user-email': 'o@x.hu', 'content-type': 'application/json'};
const get = async () => (await (await worker.fetch(new Request('http://x/api/collection'), env)).json()).cards.find(c => c.id === 'ven-002-166');
console.log('read legacy', (await get()).normal);
await worker.fetch(new Request('http://x/api/collection/apply', {method: 'POST', headers: owner, body: JSON.stringify({ops: [{opId: 'abcdef1', code: 'VEN-002', finish: 'foil', delta: 1}]})}), env);
const after = await get();
console.log('after apply', after.normal, after.foil, 'legacy untouched', JSON.parse(store.get('collections/shared.json').body)[0].foil, 'v2 exists', store.has('collections/shared-v2.json'));
