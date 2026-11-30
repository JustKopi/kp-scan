// Local test server: runs the built Worker in Node with an in-memory R2 bucket and
// mocked upstream sources (synthetic catalogue from synth/). Not part of the deployment.
//   node tests/dev-server.mjs [port] [--viewer]
import http from 'node:http';
import {readFileSync, existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const SYN = process.env.SYN || '/home/claude/synth';
const port = Number(process.argv[2] || 8787);
const viewer = process.argv.includes('--viewer');
const OWNER = 'owner@example.com';

class MemoryBucket {
  constructor() { this.objects = new Map(); this.version = 0; }
  async get(key) {
    const entry = this.objects.get(key);
    if (!entry) return null;
    return {
      httpEtag: '"' + entry.etag + '"',
      json: async () => JSON.parse(entry.body),
      text: async () => entry.body,
      get body() { return new Response(entry.body).body; },
    };
  }
  async put(key, body, options = {}) {
    const existing = this.objects.get(key);
    const onlyIf = options.onlyIf;
    if (onlyIf) {
      const match = onlyIf.get('If-Match'), none = onlyIf.get('If-None-Match');
      if (match && (!existing || match !== '"' + existing.etag + '"')) return null;
      if (none === '*' && existing) return null;
    }
    this.objects.set(key, {body: typeof body === 'string' ? body : await new Response(body).text(), etag: 'v' + ++this.version});
    return {key};
  }
}

const realFetch = globalThis.fetch;
const upstreamLog = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
  upstreamLog.push(url.href);
  if (url.hostname === 'api.dotgg.gg') return Response.json(JSON.parse(readFileSync(SYN + '/catalog.json')));
  if (url.hostname === 'static.dotgg.gg') {
    const file = SYN + '/cards/' + url.pathname.split('/').pop();
    if (!existsSync(file)) return new Response('nope', {status: 404});
    return new Response(readFileSync(file), {headers: {'Content-Type': 'image/webp'}});
  }
  if (url.hostname === 'downloads.s3.cardmarket.com') {
    return Response.json({createdAt: '2026-11-29T10:00:00+0100', priceGuides: [{idProduct: 897877, trend: 0.05, 'trend-foil': 0.2}]});
  }
  if (url.hostname === 'www.ecb.europa.eu') {
    return new Response("<Cube time='2026-11-28'><Cube currency='HUF' rate='390.12'/></Cube>");
  }
  return realFetch(input, init);
};

const worker = (await import(pathToFileURL(process.cwd() + '/dist/server/index.js').href)).default;
const env = {BUCKET: new MemoryBucket(), COLLECTION_OWNER_EMAIL: OWNER};
export {env, upstreamLog};

http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const headers = new Headers(req.headers);
  if (!viewer && !req.headers['x-viewer']) {
    headers.set('oai-authenticated-user-email', OWNER);
    headers.set('oai-authenticated-user-id', 'user-1');
  }
  const request = new Request('http://localhost:' + port + req.url, {
    method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
  });
  try {
    const response = await worker.fetch(request, env, {waitUntil() {}});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(error);
    res.writeHead(500); res.end(String(error));
  }
}).listen(port, () => console.log('dev server on http://localhost:' + port));
