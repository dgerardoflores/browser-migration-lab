import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../', import.meta.url);
const allowed = new Set([
  'demo/index.html', 'demo/app.js', 'demo/scenario.js',
  'src/index.js', 'src/database.js', 'src/compare.js', 'src/runner.js',
  'src/suite.js', 'src/summary.js', 'src/fingerprint.js', 'src/adapters/native.js',
  'examples/invoices/database.js', 'examples/invoices/check.js'
]);
const mime = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8' };

export function createDemoServer() {
  return createServer(async (req, res) => {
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
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 4173);
  createDemoServer().listen(port, '127.0.0.1', () => console.log(`Demo: http://127.0.0.1:${port}`));
}
