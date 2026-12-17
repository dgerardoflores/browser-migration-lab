import {
  openDatabase, readAll, compareIds, compareFields,
  checkRequiredFields, checkUnique, runMigration
} from '../src/index.js';

// Deterministic synthetic data, with no personal information.
export function makeOrders(seed) {
  let state = seed >>> 0;
  return Array.from({ length: 6 }, (_, index) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return { id: index + 1, cents: 100 + state % 9900 };
  });
}

async function create({ indexedDB, name, seed, fromVersion, timeoutMs }) {
  const db = await openDatabase(indexedDB, name, fromVersion, database => {
    const store = database.createObjectStore('orders', { keyPath: 'id' });
    for (const order of makeOrders(seed)) store.add(order);
  }, { timeoutMs });
  db.close();
}

async function snapshot({ indexedDB, name, timeoutMs }) {
  const db = await openDatabase(indexedDB, name, null, undefined, { timeoutMs });
  try { return await readAll(db, 'orders'); }
  finally { db.close(); }
}

export function runOrdersDemo(indexedDB, { broken = false, seed = 1842 } = {}) {
  return runMigration({
    indexedDB, seed, create, snapshot,
    async migrate({ indexedDB, name, toVersion, timeoutMs }) {
      const db = await openDatabase(indexedDB, name, toVersion, (_database, transaction) => {
        const request = transaction.objectStore('orders').openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          // The broken version silently drops one order.
          if (broken && cursor.value.id === 3) cursor.delete();
          else cursor.update({ ...cursor.value, currency: 'USD' });
          cursor.continue();
        };
      }, { timeoutMs });
      db.close();
    },
    verify(before, after) {
      return [
        ...compareIds(before, after),
        ...compareFields(before, after, { fields: ['cents'] }),
        ...checkRequiredFields(after, ['currency']),
        ...checkUnique(after, 'id'),
        ...after.filter(order => order.currency !== 'USD').map(order => ({
          code: 'INVALID_CURRENCY', message: `Invalid currency for order ${order.id}`
        }))
      ];
    }
  });
}
