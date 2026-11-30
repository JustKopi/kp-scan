// Serves _site/ under /kp-scan/ like GitHub Pages does:  npm run serve [port]
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
const port = Number(process.argv[2] || 8080);
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.csv': 'text/csv', '.bin': 'application/octet-stream'};
http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!url.pathname.startsWith('/kp-scan/')) { res.writeHead(302, {Location: '/kp-scan/'}); return res.end(); }
  let path = normalize(decodeURIComponent(url.pathname.slice('/kp-scan/'.length))).replace(/^(\.\.[/\\])+/, '');
  if (!path || path === '.' || path.endsWith('/')) path = (path === '.' ? '' : path) + 'index.html';
  try {
    const body = await readFile(join('_site', path));
    res.writeHead(200, {'Content-Type': types[extname(path)] || 'application/octet-stream'});
    res.end(body);
  } catch { res.writeHead(404); res.end('Not found'); }
}).listen(port, () => console.log(`http://localhost:${port}/kp-scan/`));
