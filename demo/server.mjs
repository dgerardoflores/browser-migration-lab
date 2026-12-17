import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const allowed = new Set([
  'demo/index.html', 'demo/app.js', 'demo/scenario.js', 'src/index.js'
]);
const mime = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8' };
const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = path === '/' ? 'demo/index.html' : path.slice(1);
  if (req.method !== 'GET' || !allowed.has(file)) {
    res.writeHead(404).end('Not found');
    return;
  }
  try {
    const body = await readFile(fileURLToPath(new URL(file, root)));
    res.writeHead(200, { 'content-type': mime[file.split('.').pop()], 'cache-control': 'no-store' }).end(body);
  } catch {
    res.writeHead(500).end('Unable to read file');
  }
}).listen(port, '127.0.0.1', () => console.log(`Demo: http://127.0.0.1:${port}`));
