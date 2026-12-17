import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import {
  openDatabase, compareIds, compareFields, compareSchemas, readAll, readPage, runMigration, runMigrationMatrix
} from '../src/index.js';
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
  await assert.rejects(runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    async create({ name }) {
      const db = await openDatabase(factory, name, 1, d => d.createObjectStore('items'));
      db.close();
    },
    snapshot: () => [],
    migrate: () => { throw new Error('migration failed'); },
    verify: () => []
  }), error => error.cause?.message === 'migration failed' && error.stage === 'migrate');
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

test('ID comparisons use IndexedDB key ordering for cloned dates, binary keys and arrays', () => {
  const factory = new IDBFactory();
  const date = new Date('2024-01-02T03:04:05Z');
  const bytes = new Uint8Array([1, 4, 9]);
  const before = [
    { id: ['customer', date, bytes], value: 'old' },
    { id: new Date('2025-06-01T00:00:00Z') },
    { id: new ArrayBuffer(2) }
  ];
  const after = [
    { id: new ArrayBuffer(2) },
    { id: ['customer', new Date(date), new Uint8Array(bytes)] , value: 'new' },
    { id: new Date('2025-06-01T00:00:00Z') }
  ];
  assert.deepEqual(compareIds(before, after, 'id', factory), []);
  assert.throws(() => compareIds([{ id: true }], [{ id: true }], 'id', factory), /Invalid IndexedDB key/);
  assert.throws(() => compareIds([], [{ id: false }], 'id', factory), /Invalid IndexedDB key/);
});

test('field comparison deeply matches cloned dates, binary values and nested objects', () => {
  const before = [{ id: 1, details: { createdAt: new Date(1000), bytes: new Uint8Array([2, 3]), labels: ['a', 'b'] } }];
  const after = [{ id: 1, details: { createdAt: new Date(1000), bytes: new Uint8Array([2, 3]), labels: ['a', 'b'] } }];
  assert.deepEqual(compareFields(before, after, { fields: ['details'] }), []);
  after[0].details.bytes[1] = 8;
  assert.deepEqual(compareFields(before, after, { fields: ['details'] }).map(issue => issue.code), ['FIELD_CHANGED']);
});

test('a no-op migration cannot pass without reaching the requested version', async () => {
  const factory = new IDBFactory();
  const report = await runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    fromVersion: 1,
    toVersion: 2,
    create: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 1, current => current.createObjectStore('items'), { signal });
      db.close();
    },
    migrate: () => {},
    snapshot: () => [],
    verify: () => []
  });
  assert.equal(report.passed, false);
  assert.equal(report.afterSchema.version, 1);
  assert.equal(report.schemaIssues[0].code, 'TARGET_VERSION_MISMATCH');
});

test('expected migration abort passes only after schema and data roll back', async () => {
  const report = await runOrdersDemo(new IDBFactory(), {
    abortMigration: true,
    expectedMigrationFailure: true
  });
  assert.equal(report.passed, true);
  assert.equal(report.afterSchema.version, 1);
  assert.deepEqual(report.issues, []);
  assert.ok(report.steps.some(step => step.stage === 'verify-rollback'));
});

test('schema verification detects missing indexes even when record data is unchanged', async () => {
  const factory = new IDBFactory();
  const report = await runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    fromVersion: 1,
    toVersion: 2,
    create: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 1, current => current.createObjectStore('items', { keyPath: 'id' }), { signal });
      db.close();
    },
    migrate: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 2, current => current.createObjectStore('meta'), { signal });
      db.close();
    },
    snapshot: () => [{ id: 1 }],
    verify: () => [],
    expectedSchema: {
      version: 2,
      stores: [
        { name: 'items', keyPath: 'id', autoIncrement: false, indexes: [{ name: 'byId', keyPath: 'id', unique: true, multiEntry: false }] },
        { name: 'meta', keyPath: null, autoIncrement: false, indexes: [] }
      ]
    }
  });
  assert.equal(report.passed, false);
  assert.deepEqual(report.issues, []);
  assert.deepEqual(report.schemaIssues.map(issue => issue.code), ['INDEX_MISSING']);
});

test('readPage bounds memory and resumes after its last primary key', async () => {
  const factory = new IDBFactory();
  const db = await openDatabase(factory, 'pages', 1, current => current.createObjectStore('items', { keyPath: 'id' }));
  const transaction = db.transaction('items', 'readwrite');
  for (let id = 1; id <= 5; id++) transaction.objectStore('items').put({ id });
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
  const first = await readPage(db, 'items', { limit: 2, keyRange: IDBKeyRange });
  const second = await readPage(db, 'items', { limit: 2, afterKey: first.nextKey, keyRange: IDBKeyRange });
  assert.deepEqual(first.rows.map(row => row.id), [1, 2]);
  assert.equal(first.hasMore, true);
  assert.deepEqual(second.rows.map(row => row.id), [3, 4]);
  assert.equal(second.hasMore, true);
  await assert.rejects(readAll(db, 'items', { maxRecords: 2 }), RangeError);
  db.close();
});

test('migration matrix covers historical versions, version jumps and idempotent reruns', async () => {
  const factory = new IDBFactory();
  const makeSchema = version => ({
    version,
    stores: [
      { name: 'items', keyPath: 'id', autoIncrement: false, indexes: version >= 3 ? [{ name: 'byLabel', keyPath: 'label', unique: false, multiEntry: false }] : [] },
      ...(version >= 2 ? [{ name: 'meta', keyPath: null, autoIncrement: false, indexes: [] }] : [])
    ]
  });
  const result = await runMigrationMatrix({ schemaCheck: 'version-only',
    indexedDB: factory,
    create: async ({ name, fromVersion, signal }) => {
      const db = await openDatabase(factory, name, fromVersion, current => {
        current.createObjectStore('items', { keyPath: 'id' }).put({ id: 1, label: 'one' });
        if (fromVersion >= 2) current.createObjectStore('meta');
      }, { signal });
      db.close();
    },
    migrate: async ({ name, toVersion, signal }) => {
      const db = await openDatabase(factory, name, toVersion, (current, transaction, event) => {
        if (event.oldVersion < 2) current.createObjectStore('meta');
        if (event.newVersion >= 3 && event.oldVersion < 3) transaction.objectStore('items').createIndex('byLabel', 'label');
      }, { signal });
      db.close();
    },
    snapshot: async ({ indexedDB, name, signal }) => {
      const db = await openDatabase(indexedDB, name, null, undefined, { signal });
      try { return await readAll(db, 'items', { signal }); }
      finally { db.close(); }
    },
    verify: (before, after, context) => compareIds(before, after, 'id', context.indexedDB),
    cases: [
      { scenario: 'v1-to-v2', fromVersion: 1, toVersion: 2, expectedSchema: makeSchema(2) },
      { scenario: 'v2-to-v3-schema-only', fromVersion: 2, toVersion: 3, expectedSchema: makeSchema(3) },
      { scenario: 'v1-to-v3-jump', fromVersion: 1, toVersion: 3, expectedSchema: makeSchema(3) },
      { scenario: 'v1-to-v2-repeat', fromVersion: 1, toVersion: 2, expectedSchema: makeSchema(2), verifyIdempotent: true }
    ]
  });
  assert.equal(result.passed, true);
  assert.equal(result.results.length, 4);
  assert.deepEqual(result.issues, []);
});

test('a stalled callback times out, receives an abort signal and still cleans up', async () => {
  const factory = new IDBFactory();
  let callbackSignal;
  await assert.rejects(runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    timeoutMs: 20,
    create({ signal }) {
      callbackSignal = signal;
      return new Promise(() => {});
    },
    migrate: () => {},
    snapshot: () => [],
    verify: () => []
  }), error => error.stage === 'create' && error.cause?.name === 'MigrationTimeoutError');
  assert.equal(callbackSignal.aborted, true);
  assert.deepEqual(await factory.databases(), []);
});

test('cleanup failures remain attached when a callback has an open connection', async () => {
  const factory = new IDBFactory();
  let openConnection;
  await assert.rejects(runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    timeoutMs: 20,
    create({ name }) {
      return new Promise((resolve, reject) => {
        const request = factory.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('items');
        request.onerror = () => reject(request.error);
        request.onsuccess = () => { openConnection = request.result; resolve(); };
      });
    },
    migrate: () => { throw new Error('migration failed'); },
    snapshot: () => [],
    verify: () => []
  }), error => error.cause?.message === 'migration failed' && /cleanup timed out/.test(error.cleanupError?.message));
  openConnection.close();
});

test('a timeout cannot count as an expected migration failure', async () => {
  const factory = new IDBFactory();
  await assert.rejects(runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    timeoutMs: 200,
    create: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 1, current => current.createObjectStore('items'), { signal });
      db.close();
    },
    migrate: () => new Promise(() => {}),
    snapshot: () => [],
    verify: () => [],
    expectedMigrationFailure: true
  }), error => error.stage === 'migrate' && error.cause?.name === 'MigrationTimeoutError');
});

test('an expected failure still detects data committed before the error', async () => {
  const factory = new IDBFactory();
  const report = await runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    create: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 1, current => {
        current.createObjectStore('items', { keyPath: 'id' }).put({ id: 1, value: 0 });
      }, { signal });
      db.close();
    },
    migrate: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, null, undefined, { signal });
      try {
        const transaction = db.transaction('items', 'readwrite');
        transaction.objectStore('items').put({ id: 1, value: 1 });
        await new Promise((resolve, reject) => {
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error);
        });
      } finally { db.close(); }
      throw new Error('failed after commit');
    },
    snapshot: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, null, undefined, { signal });
      try { return await readAll(db, 'items', { signal }); }
      finally { db.close(); }
    },
    verify: () => [],
    expectedMigrationFailure: true
  });
  assert.equal(report.passed, false);
  assert.deepEqual(report.issues.map(issue => issue.code), ['ROLLBACK_DATA_CHANGED']);
});

test('a repeated migration reports changes to data', async () => {
  const factory = new IDBFactory();
  const report = await runMigration({ schemaCheck: 'version-only',
    indexedDB: factory,
    verifyIdempotent: true,
    create: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 1, current => {
        current.createObjectStore('items', { keyPath: 'id' }).put({ id: 1, value: 0 });
      }, { signal });
      db.close();
    },
    migrate: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, 2, undefined, { signal });
      try {
        const transaction = db.transaction('items', 'readwrite');
        const store = transaction.objectStore('items');
        const request = store.get(1);
        request.onsuccess = () => store.put({ ...request.result, value: request.result.value + 1 });
        await new Promise((resolve, reject) => {
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error);
        });
      } finally { db.close(); }
    },
    snapshot: async ({ name, signal }) => {
      const db = await openDatabase(factory, name, null, undefined, { signal });
      try { return await readAll(db, 'items', { signal }); }
      finally { db.close(); }
    },
    verify: () => []
  });
  assert.equal(report.passed, false);
  assert.deepEqual(report.issues.map(issue => issue.code), ['IDEMPOTENCY_DATA_CHANGED']);
});

test('schema differences identify changed keys and indexes regardless of order', () => {
  const store = {
    name: 'items', keyPath: 'id', autoIncrement: false,
    indexes: [{ name: 'byLabel', keyPath: 'label', unique: false, multiEntry: false }]
  };
  const actual = { version: 2, stores: [store, { name: 'meta', keyPath: null, autoIncrement: false, indexes: [] }] };
  const expected = {
    version: 2,
    stores: [actual.stores[1], { ...store, keyPath: 'uuid', indexes: [{ ...store.indexes[0], unique: true }] }]
  };
  assert.deepEqual(compareSchemas(actual, expected).map(issue => issue.code), ['STORE_CHANGED', 'INDEX_CHANGED']);
});
