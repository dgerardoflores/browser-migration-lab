# Browser Migration Lab

Test IndexedDB migrations against historical data, schemas and open browser tabs.

Prueba migraciones de IndexedDB con datos históricos, esquemas y pestañas abiertas.

[npm](https://www.npmjs.com/package/browser-migration-lab) · [GitHub](https://github.com/dgerardoflores/browser-migration-lab)

## Installation / Instalación

```sh
pnpm add -D browser-migration-lab
```

## Quick Start / Inicio rápido

Run in a browser with IndexedDB / Ejecuta en un navegador con IndexedDB

```js
import { createMigrationSuite, nativeAdapter, openDatabase } from 'browser-migration-lab';

const adapter = nativeAdapter((name, version, { signal }) =>
  openDatabase(indexedDB, name, version, (db, tx, event) => {
    if (event.oldVersion === 0) db.createObjectStore('orders', { keyPath: 'id' });
    if (version >= 2) tx.objectStore('orders').createIndex('byTotal', 'total');
  }, { signal }));

const suite = createMigrationSuite({
  adapter,
  fixtures: () => ({ orders: [{ id: 1, total: 1250 }] }),
  stores: [{ name: 'orders', fields: ['total'] }]
});
const report = await suite.run({ fromVersion: 1, toVersion: 2 });
if (!report.passed) throw new Error(JSON.stringify([...report.issues, ...report.schemaIssues]));
```

## Features / Funciones

- Native IndexedDB, Dexie and idb adapters. / Adaptadores para IndexedDB nativo, Dexie e idb.
- Schema checks and paginated record fingerprints. / Validación de esquemas y huellas de registros por páginas.
- Playwright helpers for cross-tab upgrades. / Herramientas de Playwright para migraciones entre pestañas.

## Notes / Notas

Fingerprints require Web Crypto. Fresh-schema checks can run application populate hooks. / Las huellas requieren Web Crypto. La comparación con un esquema nuevo puede ejecutar los hooks de carga de la aplicación.

## Documentation / Documentación

[Usage](docs/usage.md) · [Dexie and idb](docs/integrations.md) · [Playwright](docs/usage.md#playwright)

## Development / Desarrollo

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm run typecheck
```

## License / Licencia

MIT. See [LICENSE](LICENSE).
