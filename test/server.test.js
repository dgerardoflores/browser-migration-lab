import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoServer } from '../demo/server.mjs';

test('demo server serves the app and rejects unsupported paths and methods', async t => {
  const server = createDemoServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  const page = await fetch(origin);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Browser Migration Lab/);

  const module = await fetch(`${origin}/demo/app.js`);
  assert.equal(module.status, 200);
  assert.match(module.headers.get('content-type'), /javascript/);

  assert.equal((await fetch(`${origin}/package.json`)).status, 404);
  assert.equal((await fetch(`${origin}/demo%2F..%2Fpackage.json`)).status, 404);
  assert.equal((await fetch(origin, { method: 'POST' })).status, 404);
});
