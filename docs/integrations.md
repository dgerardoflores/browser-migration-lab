# Database integrations

## Dexie

```js
import { Dexie } from 'dexie';
import { createMigrationSuite } from 'browser-migration-lab';
import { dexieAdapter } from 'browser-migration-lab/adapters/dexie';

function createOrders(name, version) {
  const db = new Dexie(name);
  db.version(1).stores({ orders: 'id, status' });
  if (version >= 2) {
    db.version(2).stores({ orders: 'id, status, currency' })
      .upgrade(tx => tx.table('orders').toCollection().modify(order => {
        order.currency = 'USD';
      }));
  }
  return db;
}

const suite = createMigrationSuite({
  adapter: dexieAdapter(createOrders),
  fixtures: () => ({ orders: [{ id: 1, status: 'open' }] }),
  stores: [{ name: 'orders', fields: ['status'], required: ['currency'] }],
  verify: (_, after) => after.orders.every(row => row.currency === 'USD')
    ? [] : [{ code: 'CURRENCY', message: 'Expected USD' }]
});

const report = await suite.run({ fromVersion: 1, toVersion: 2 });
```

Use your application's database factory where possible. It must return the historical schema when called with the source version and the target schema when called with the target version. The adapter maps integer Dexie versions to native versions (1 becomes 10) and reports logical versions. Fractional Dexie versions are not supported by the suite. Dexie is supplied by the application.

## idb

```js
import { openDB, unwrap } from 'idb';
import { createMigrationSuite } from 'browser-migration-lab';
import { idbAdapter } from 'browser-migration-lab/adapters/idb';

function openOrders(name, version) {
  return openDB(name, version, {
    upgrade(db, oldVersion, _, tx) {
      if (oldVersion < 1) db.createObjectStore('orders', { keyPath: 'id' });
      if (oldVersion < 2 && version >= 2) {
        tx.objectStore('orders').createIndex('currency', 'currency');
        // Queue data changes within the upgrade transaction.
        const update = async cursor => {
          if (!cursor) return;
          await cursor.update({ ...cursor.value, currency: 'USD' });
          await update(await cursor.continue());
        };
        void update(tx.objectStore('orders').openCursor());
      }
    }
  });
}

const suite = createMigrationSuite({
  adapter: idbAdapter(openOrders, unwrap),
  fixtures: () => ({ orders: [{ id: 1, totalCents: 1250 }] }),
  stores: [{ name: 'orders', fields: ['totalCents'], required: ['currency'] }]
});
const report = await suite.run();
```

In Node, configure the global IndexedDB factory used by your application or inject a factory into the suite for native adapters. `openDB` uses the global factory.

## Español

Los adaptadores reciben la función de apertura de la aplicación. La función debe poder abrir tanto la versión histórica como la versión destino. Dexie usa versiones físicas multiplicadas por diez y la suite informa las versiones lógicas. Los ejemplos anteriores muestran la configuración completa.

## External integration

The repository contains a reproducible test against [AlbumPanini's migration registry](https://github.com/DiegoMinetti/AlbumPanini/blob/2d12edba5084ba8165b7a2cd3468370d2cf23293/src/db/migrations.ts), pinned to commit `2d12edba5084ba8165b7a2cd3468370d2cf23293`. It loads the project's actual database class and checks that the v2 prediction records are copied into the v4 database. The checkout remains separate and is MIT licensed.

From a Browser Migration Lab checkout, using Node 22.13 or newer:

```sh
git clone https://github.com/DiegoMinetti/AlbumPanini.git /tmp/album-panini
git -C /tmp/album-panini checkout --detach 2d12edba5084ba8165b7a2cd3468370d2cf23293
pnpm install --frozen-lockfile
node examples/album-panini/run.mjs /tmp/album-panini
```

The example runs both handwritten callbacks and the suite against the same application and fixtures. Compare `examples/album-panini/baseline.js` with `suite.js` for the amount of test setup. Shared fixtures and application setup live in `shared.js`. This is one integration, and line counts do not measure maintenance time. The example uses Node's experimental TypeScript stripping to load the upstream source.

### Measured setup size

At the pinned revision of AlbumPanini, the handwritten runner in `baseline.js` has 35 nonblank, non-comment lines and the suite configuration in `suite.js` has 16. Both use the same upstream migration and shared fixtures and checks. This comparison excludes `shared.js` and the harness in `run.mjs` from both counts. It measures the integration wrapper only, and cannot estimate maintenance time or generalize to other projects.

To reproduce the counts from the repository root

```sh
node --input-type=module -e "import fs from 'node:fs'; for (const f of ['baseline.js','suite.js']) console.log(f, fs.readFileSync('examples/album-panini/'+f,'utf8').split('\\n').filter(x => x.trim() && !x.trim().startsWith('//')).length)"
```
