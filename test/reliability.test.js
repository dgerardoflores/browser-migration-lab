import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createMigrationSuite, nativeAdapter, openDatabase, runMigration } from '../src/index.js';

function ordersAdapter(change = () => {}, { missingIndex = false } = {}) {
  return nativeAdapter((name, version, { signal }) =>
    openDatabase(indexedDB, name, version, (db, transaction, event) => {
      if (event.oldVersion === 0) db.createObjectStore('orders', { keyPath: 'id' });
      if (version !== 2) return;
      const store = transaction.objectStore('orders');
      if (!missingIndex || event.oldVersion === 0) store.createIndex('byStatus', 'status');
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        cursor.update(change(cursor.value) ?? cursor.value);
        cursor.continue();
      };
    }, { signal }));
}

const fixtures = () => ({
  orders: [
    { id: 1, total: 10, status: 'open', currency: 'USD' },
    { id: 2, total: 20, status: 'open', currency: 'USD' }
  ]
});

test('summary detects changes that cancel out in numeric totals', async () => {
  const suite = createMigrationSuite({
    adapter: ordersAdapter(row => ({ ...row, total: row.total + (row.id === 1 ? 5 : -5) })),
    fixtures, stores: [{ name: 'orders', summary: { sum: ['total'], pageSize: 1 } }]
  });
  const result = await suite.run({ includeSnapshots: true });
  assert.equal(result.passed, false);
  assert.equal(result.before.orders.sums.total, result.after.orders.sums.total);
  assert.ok(result.issues.some(issue => issue.code === 'SUMMARY_CHANGED'));
});

test('summary preserves selected fields and validates required fields in the target', async () => {
  const suite = createMigrationSuite({
    adapter: ordersAdapter(row => ({ ...row, status: 'closed', currency: null })),
    fixtures, stores: [{ name: 'orders', fields: ['status'], required: ['currency'], summary: {} }]
  });
  const result = await suite.run();
  assert.equal(result.passed, false);
  assert.ok(result.issues.some(issue => issue.code === 'SUMMARY_CHANGED'));
  assert.equal(result.issues.filter(issue => issue.code === 'MISSING_FIELD').length, 2);
});

for (const summary of [undefined, {}]) {
  test(`preserve false still checks required fields with ${summary ? 'summary' : 'rows'}`, async () => {
    const suite = createMigrationSuite({
      adapter: ordersAdapter(row => ({ ...row, currency: '' })),
      fixtures, stores: [{ name: 'orders', preserve: false, required: ['currency'], summary }],
      verify: () => []
    });
    const result = await suite.run();
    assert.equal(result.passed, false);
    assert.equal(result.issues.filter(issue => issue.code === 'MISSING_FIELD').length, 2);
  });
}

test('allows explicitly selected fields to survive an intentional transformation', async () => {
  const suite = createMigrationSuite({
    adapter: ordersAdapter(row => ({ ...row, currency: 'EUR' })),
    fixtures, stores: [{ name: 'orders', fields: ['total'], required: ['currency'], summary: {} }]
  });
  assert.equal((await suite.run()).passed, true);
});

test('empty baselines fail unless explicitly allowed', async () => {
  const options = { adapter: ordersAdapter(), fixtures: () => ({}), stores: [{ name: 'orders' }] };
  await assert.rejects(createMigrationSuite(options).run(), /Baseline has no records/);
  assert.equal((await createMigrationSuite({ ...options, allowEmpty: true }).run()).passed, true);
});

test('compares upgraded schema with a fresh target database by default', async () => {
  const suite = createMigrationSuite({
    adapter: ordersAdapter(undefined, { missingIndex: true }), fixtures, stores: [{ name: 'orders' }]
  });
  const result = await suite.run();
  assert.equal(result.passed, false);
  assert.ok(result.schemaIssues.some(issue => issue.code === 'INDEX_MISSING'));
  assert.equal((await suite.run({ schemaCheck: 'version-only' })).passed, true);
});

test('low-level runner requires an explicit schema policy', async () => {
  await assert.rejects(runMigration({
    indexedDB, create: () => {}, migrate: () => {}, snapshot: () => [], verify: () => []
  }), /expectedSchema or verifySchema/);
});

test('summary fingerprints reject unsupported values instead of silently passing', async () => {
  const cyclic = {};
  cyclic.self = cyclic;
  const suite = createMigrationSuite({
    adapter: ordersAdapter(), fixtures: () => ({ orders: [{ id: 1, detail: cyclic }] }),
    stores: [{ name: 'orders', summary: {} }]
  });
  await assert.rejects(suite.run(), /cyclic values/);
});
