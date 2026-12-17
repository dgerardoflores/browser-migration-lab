import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { openDatabase, compareIds, readAll, runMigration } from '../src/index.js';
import { makeOrders, runOrdersDemo } from '../demo/scenario.js';

test('seeded orders are reproducible', () => {
  assert.deepEqual(makeOrders(42), makeOrders(42));
  assert.notDeepEqual(makeOrders(42), makeOrders(43));
});

test('ID comparison reports missing, added and duplicate IDs', () => {
  const issues = compareIds([{ id: 1 }, { id: 2 }], [{ id: 1 }, { id: 1 }, { id: 3 }, {}]);
  assert.deepEqual(issues.map(x => x.code), ['DUPLICATE_ID', 'MISSING_ID', 'REMOVED_ID', 'ADDED_ID']);
});

test('IndexedDB API preserves data in a successful upgrade and cleans up', async () => {
  const factory = new IDBFactory();
  const report = await runOrdersDemo(factory);
  assert.equal(report.passed, true);
  assert.equal(report.before.length, 6);
  assert.equal(report.after.length, 6);
  assert.ok(report.after.every(x => x.currency === 'USD'));
  assert.deepEqual(await factory.databases(), []);
});

test('a committed migration that drops a record is detected', async () => {
  const factory = new IDBFactory();
  const report = await runOrdersDemo(factory, { broken: true });
  assert.equal(report.passed, false);
  assert.equal(report.after.length, 5);
  assert.deepEqual(report.issues.map(x => x.code), ['REMOVED_ID']);
  assert.deepEqual(await factory.databases(), []);
});

test('failed callbacks still clean up the isolated database', async () => {
  const factory = new IDBFactory();
  await assert.rejects(runMigration({
    indexedDB: factory,
    async create({ name }) {
      const db = await openDatabase(factory, name, 1, d => d.createObjectStore('items'));
      db.close();
    },
    snapshot: () => [],
    migrate: () => { throw new Error('migration failed'); },
    verify: () => []
  }), /migration failed/);
  assert.deepEqual(await factory.databases(), []);
});

test('blocked upgrades notify and proceed when the old connection closes', async () => {
  const factory = new IDBFactory();
  const old = await openDatabase(factory, 'blocked', 1, db => db.createObjectStore('items'));
  old.onversionchange = () => {}; // Simulate an older tab that keeps its connection.
  let blocked = false;
  const upgraded = await openDatabase(factory, 'blocked', 2, db => db.createObjectStore('more'), {
    onBlocked() { blocked = true; old.close(); }
  });
  assert.equal(blocked, true);
  assert.equal(upgraded.version, 2);
  assert.deepEqual(await readAll(upgraded, 'items'), []);
  upgraded.close();
});

test('upgrade errors are surfaced and transactions roll back', async () => {
  const factory = new IDBFactory();
  const old = await openDatabase(factory, 'rollback', 1, db => db.createObjectStore('items'));
  old.close();
  await assert.rejects(openDatabase(factory, 'rollback', 2, db => {
    db.createObjectStore('temporary');
    throw new Error('bad upgrade');
  }), /bad upgrade/);
  const db = await openDatabase(factory, 'rollback', null);
  assert.equal(db.version, 1);
  assert.equal(db.objectStoreNames.contains('temporary'), false);
  db.close();
});

test('a timed out blocked request cannot apply a later upgrade', async () => {
  const factory = new IDBFactory();
  const old = await openDatabase(factory, 'timeout', 1, db => db.createObjectStore('items'));
  old.onversionchange = () => {};
  await assert.rejects(openDatabase(factory, 'timeout', 2, db => db.createObjectStore('late'), {
    timeoutMs: 30
  }), /timed out/);
  old.close();
  const db = await openDatabase(factory, 'timeout', null);
  assert.equal(db.version, 1);
  db.close();
});
