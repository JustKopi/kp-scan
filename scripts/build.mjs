import {cp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {extname, join} from 'node:path';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

async function assets(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    const route = prefix + '/' + entry.name;
    if (entry.isDirectory()) {
      files.push(...await assets(path, route));
      continue;
    }
    const type = mime[extname(entry.name)];
    if (!type) throw new Error('Unknown asset type: ' + path);
    const binary = type === 'image/png' || type === 'image/webp';
    files.push([route, {type, binary, body: await readFile(path, binary ? 'base64' : 'utf8')}]);
  }
  return files;
}

const source = await readFile('worker/index.js', 'utf8');
const assetMap = Object.fromEntries(await assets('public'));
await rm('dist', {recursive: true, force: true});
await mkdir('dist/server', {recursive: true});
await mkdir('dist/.openai', {recursive: true});
await cp('.openai/hosting.json', 'dist/.openai/hosting.json');
await writeFile('dist/server/index.js', 'const staticAssets = ' + JSON.stringify(assetMap) + ';\n' + source);
