import { runMigration, openDatabase, readAll, compareIds } from '../../src/index.js';
import { createDatabase, fixtures, verifyCopies } from './shared.js';

export function runBaseline() {
  return runMigration({
    indexedDB, fromVersion: 20, toVersion: 40, schemaCheck: 'version-only',
    async create({ name }) {
      const db = createDatabase(name, 2);
      try {
        await db.open();
        for (const [store, rows] of Object.entries(fixtures)) await db.table(store).bulkPut(rows);
      } finally { db.close(); }
    },
    async migrate({ name }) {
      const db = createDatabase(name, 4);
      try { await db.open(); } finally { db.close(); }
    },
    async snapshot({ name, signal }) {
      const db = await openDatabase(indexedDB, name, null, undefined, { signal });
      try {
        const result = {};
        for (const store of ['matchResults', 'knockoutPicks', 'predictions', 'knockoutPredictions']) {
          result[store] = db.objectStoreNames.contains(store) ? await readAll(db, store, { signal }) : null;
        }
        return result;
      } finally { db.close(); }
    },
    verify(before, after, context) {
      return [
        ...compareIds(before.matchResults, after.matchResults, 'uid', context.indexedDB),
        ...compareIds(before.knockoutPicks, after.knockoutPicks, 'uid', context.indexedDB),
        ...verifyCopies(before, after, context)
      ];
    }
  });
}
