import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import test from 'node:test';
import Dexie from 'dexie';
import { openDB, unwrap } from 'idb';
import { createMigrationSuite, readSummary } from '../src/index.js';
import { dexieAdapter } from '../src/adapters/dexie.js';
import { idbAdapter } from '../src/adapters/idb.js';

function createDexie(name, version) {
  const db = new Dexie(name);
  db.version(1).stores({ orders: 'id, status' });
  if (version >= 2) {
    db.version(2).stores({ orders: 'id, status, currency' }).upgrade(tx =>
      tx.table('orders').toCollection().modify(order => { order.currency = 'USD'; }));
  }
  return db;
}

function openIdb(name, version) {
  return openDB(name, version, {
    upgrade(db, oldVersion, newVersion, transaction) {
      if (oldVersion < 1) db.createObjectStore('orders', { keyPath: 'id' }).createIndex('status', 'status');
      if (oldVersion < 2 && newVersion >= 2) {
        const store = transaction.objectStore('orders');
        store.createIndex('currency', 'currency');
        store.openCursor().then(async function update(cursor) {
          if (!cursor) return;
          await cursor.update({ ...cursor.value, currency: 'USD' });
          return update(await cursor.continue());
        });
      }
    }
  });
}

for (const [label, adapter] of [
  ['Dexie', dexieAdapter(createDexie)],
  ['idb', idbAdapter(openIdb, unwrap)]
]) {
  test(`${label} runs application upgrades with automatic fixtures and checks`, async () => {
    const suite = createMigrationSuite({
      adapter,
      fixtures: () => ({ orders: [{ id: 1, status: 'open', total: 125 }, { id: 2, status: 'paid', total: 50 }] }),
      stores: [{ name: 'orders', key: 'id', fields: ['status', 'total'], required: ['currency'] }],
      verify: (_, after) => after.orders.every(row => row.currency === 'USD') ? [] :
        [{ code: 'CURRENCY', message: 'Currency was not migrated' }]
    });
    const result = await suite.run({ verifyIdempotent: true, includeSnapshots: true });
    assert.equal(result.passed, true, JSON.stringify(result));
    assert.equal(result.beforeSchema.version, 1);
    assert.equal(result.afterSchema.version, 2);
    assert.equal(result.after.orders[0].currency, 'USD');
  });
}

test('detects lost rows and changed preserved fields', async () => {
  const suite = createMigrationSuite({
    adapter: dexieAdapter((name, version) => {
      const db = createDexie(name, version);
      if (version === 2) db.version(2).upgrade(tx => tx.table('orders').delete(2));
      return db;
    }),
    fixtures: () => ({ orders: [{ id: 1, total: 3 }, { id: 2, total: 4 }] }),
    stores: [{ name: 'orders', fields: ['total'] }]
  });
  const result = await suite.run();
  assert.equal(result.passed, false);
  assert.ok(result.issues.some(issue => issue.code === 'REMOVED_ID'));
});

test('summaries page by primary key and reject invalid numeric fields', async () => {
  const db = createDexie('summary-test', 1);
  await db.open();
  try {
    await db.table('orders').bulkPut([{ id: 1, total: 2 }, { id: 2, total: 3 }, { id: 3, total: 7 }]);
    const raw = db.backendDB();
    assert.deepEqual(await readSummary(raw, 'orders', { sum: ['total'], pageSize: 1 }), {
      count: 3, sums: { total: 12 }
    });
    await assert.rejects(readSummary(raw, 'orders', { sum: ['missing'] }), /finite numbers/);
  } finally { db.close(); await Dexie.delete('summary-test'); }
});

test('summarized suites catch aggregate changes and optional stores can be inspected', async () => {
  const suite = createMigrationSuite({
    adapter: dexieAdapter((name, version) => {
      const db = new Dexie(name);
      db.version(1).stores({ orders: 'id' });
      if (version === 2) db.version(2).stores({ extra: 'id' }).upgrade(tx => tx.table('orders').delete(1));
      return db;
    }),
    fixtures: () => ({ orders: [{ id: 1, total: 4 }] }),
    stores: [
      { name: 'orders', summary: { sum: ['total'], pageSize: 1 } },
      { name: 'extra', optional: true, preserve: false }
    ]
  });
  const result = await suite.run();
  assert.equal(result.passed, false);
  assert.ok(result.issues.some(issue => issue.code === 'SUMMARY_CHANGED'));
});

test('rejects empty checks and closes connections after fixture errors', async () => {
  assert.throws(() => createMigrationSuite({ adapter: dexieAdapter(createDexie), fixtures: () => ({}), stores: [] }));
  const suite = createMigrationSuite({
    adapter: dexieAdapter(createDexie),
    fixtures: () => { throw new Error('bad fixtures'); },
    stores: [{ name: 'orders' }]
  });
  await assert.rejects(suite.run(), /bad fixtures/);
});
