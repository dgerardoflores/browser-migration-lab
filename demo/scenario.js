import {
  openDatabase, readAll, compareIds, compareFields,
  checkRequiredFields, checkUnique, runMigration
} from '../src/index.js';

export function makeOrders(seed) {
  let state = seed >>> 0;
  return Array.from({ length: 6 }, (_, index) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return { id: index + 1, cents: 100 + state % 9900 };
  });
}

async function create({ indexedDB, name, seed, fromVersion, timeoutMs, signal }) {
  const db = await openDatabase(indexedDB, name, fromVersion, database => {
    const store = database.createObjectStore('orders', { keyPath: 'id' });
    if (fromVersion >= 2) database.createObjectStore('customers', { keyPath: 'id' });
    if (fromVersion >= 3) store.createIndex('byCurrency', 'currency');
    for (const order of makeOrders(seed)) {
      store.add(fromVersion >= 2 ? { ...order, currency: 'USD' } : order);
    }
  }, { timeoutMs, signal });
  db.close();
}

async function snapshot({ indexedDB, name, timeoutMs, signal }) {
  const db = await openDatabase(indexedDB, name, null, undefined, { timeoutMs, signal });
  try { return await readAll(db, 'orders', { signal }); }
  finally { db.close(); }
}

function expectedSchema(version) {
  const stores = [{
    name: 'orders',
    keyPath: 'id',
    autoIncrement: false,
    indexes: version >= 3 ? [{ name: 'byCurrency', keyPath: 'currency', unique: false, multiEntry: false }] : []
  }];
  if (version >= 2) stores.push({ name: 'customers', keyPath: 'id', autoIncrement: false, indexes: [] });
  stores.sort((a, b) => a.name.localeCompare(b.name));
  return { version, stores };
}

export function runOrdersDemo(indexedDB, {
  broken = false, seed = 1842, fromVersion = 1, toVersion = 3,
  abortMigration = false, expectedMigrationFailure = false, verifyIdempotent = false
} = {}) {
  return runMigration({
    indexedDB, seed, create, snapshot, fromVersion, toVersion,
    includeSnapshots: true,
    expectedSchema: expectedSchema(toVersion),
    expectedMigrationFailure,
    verifyIdempotent,
    async migrate({ indexedDB, name, toVersion, timeoutMs, signal }) {
      const db = await openDatabase(indexedDB, name, toVersion, (database, transaction, event) => {
        if (event.oldVersion < 2) database.createObjectStore('customers', { keyPath: 'id' });
        const orders = transaction.objectStore('orders');
        if (event.oldVersion < 2 || broken) {
          const request = orders.openCursor();
          request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return;
            // The broken version silently drops one order.
            if (broken && cursor.value.id === 3) cursor.delete();
            else if (event.oldVersion < 2) cursor.update({ ...cursor.value, currency: 'USD' });
            if (abortMigration) { transaction.abort(); return; }
            cursor.continue();
          };
        }
        if (event.newVersion >= 3 && event.oldVersion < 3) orders.createIndex('byCurrency', 'currency');
        if (abortMigration && event.oldVersion >= 2) transaction.abort();
        if (signal.aborted) transaction.abort();
      }, { timeoutMs, signal });
      db.close();
    },
    verify(before, after, context) {
      return [
        ...compareIds(before, after, 'id', context.indexedDB),
        ...compareFields(before, after, { fields: ['cents'], indexedDB: context.indexedDB }),
        ...checkRequiredFields(after, ['currency']),
        ...checkUnique(after, 'id'),
        ...after.filter(order => order.currency !== 'USD').map(order => ({
          code: 'INVALID_CURRENCY', message: `Invalid currency for order ${order.id}`
        }))
      ];
    }
  });
}
