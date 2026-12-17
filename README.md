# Browser Migration Lab

Test IndexedDB migrations against historical data, schemas and open browser tabs.

## Install

```sh
npm install -D browser-migration-lab
```

## Example

Reuse the function that opens your application's database. Define fixtures and the data you expect to preserve.

```js
import { createMigrationSuite, nativeAdapter } from 'browser-migration-lab';
import { openOrders } from './orders-db.js';

const suite = createMigrationSuite({
  adapter: nativeAdapter(openOrders),
  fixtures: () => ({ orders: [{ id: 1, totalCents: 1250 }] }),
  stores: [{ name: 'orders', key: 'id', fields: ['totalCents'] }]
});

const report = await suite.run({ fromVersion: 1, toVersion: 2 });
if (!report.passed) throw new Error(JSON.stringify(report.issues));
```

`openOrders(name, version, context)` returns an open native `IDBDatabase`. The suite opens isolated databases, seeds them, runs the upgrade and closes connections. It checks IDs and the fields you list. Add `verify` for transformed data. The suite compares the upgraded schema with a fresh target database by default; pass `expectedSchema` to supply it directly.

Adapters for [Dexie and idb](docs/integrations.md) and [Playwright tab tests](docs/usage.md#playwright) are included. See the [usage guide](docs/usage.md) for large databases and limitations.

## Español

Prueba migraciones de IndexedDB con datos históricos y pestañas abiertas. Instala con `npm install -D browser-migration-lab`.

La suite del ejemplo reutiliza la apertura de tu aplicación. Indica los datos de prueba, los almacenes y los campos que deben conservarse. Para comprobar transformaciones, agrega `verify`.

Consulta las guías de [integración con Dexie e idb](docs/integrations.md) y de [pruebas entre pestañas y paginación](docs/usage.md).

## Development

```sh
npm ci
npm test
npm run typecheck
npx playwright install chromium firefox webkit
npm run test:browser
```

Report issues on [GitHub](https://github.com/dgerardoflores/browser-migration-lab/issues).

MIT
