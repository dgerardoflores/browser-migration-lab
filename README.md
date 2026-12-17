# Browser Migration Lab

Pruebas de migraciones de IndexedDB con bases aisladas. Comprueba versiones, esquemas y datos usando el código de actualización de tu aplicación.

## Instalación

```sh
npm install browser-migration-lab
```

La biblioteca usa IndexedDB del navegador. En Node puedes proporcionar una fábrica de IndexedDB en la opción `indexedDB`.

## Empezar

Los comandos de esta sección requieren el repositorio.

Requiere Node.js 20 o posterior. Node.js 20 terminó su soporte en marzo de 2026. Para proyectos nuevos usa una versión LTS vigente según el [calendario de Node.js](https://nodejs.org/en/about/previous-releases).

```sh
npm ci
npm test
npm run example:invoices
```

El ejemplo convierte importes de facturas a centavos, crea un índice y comprueba que una factura inválida revierte toda la actualización. El ejemplo de Node usa `fake-indexeddb`.

Para abrir la demo interactiva

```sh
npm run demo
```

Visita http://127.0.0.1:4173 y elige una migración correcta, con pérdida de datos o abortada.

## Uso

```js
import { runMigration, compareIds, compareFields } from 'browser-migration-lab';

const report = await runMigration({
  indexedDB,
  scenario: 'orders-v1-to-v2',
  fromVersion: 1,
  toVersion: 2,
  create: createOldDatabase,
  migrate: upgradeApplicationDatabase,
  snapshot: readOrders,
  verify: (before, after, { indexedDB }) => [
    ...compareIds(before, after, 'id', indexedDB),
    ...compareFields(before, after, { fields: ['totalCents'], indexedDB })
  ],
  expectedSchema: {
    version: 2,
    stores: [{
      name: 'orders', keyPath: 'id', autoIncrement: false,
      indexes: [{ name: 'byStatus', keyPath: 'status', unique: false, multiEntry: false }]
    }]
  }
});

console.log(report.passed, report.issues, report.schemaIssues);
```

Los callbacks reciben `{ indexedDB, name, seed, scenario, fromVersion, toVersion, timeoutMs, signal }`. Crea la base con `name`, ejecuta la actualización de tu aplicación y cierra cada conexión en un bloque `finally`. [El ejemplo de facturas](examples/invoices/check.js) usa el mismo código que [la aplicación](examples/invoices/database.js).

La versión inicial y la final se leen de IndexedDB. Para comprobar almacenes, claves e índices, proporciona `expectedSchema` o `verifySchema`. Sin ellos se informa el esquema observado y se comprueba la versión destino.

## Capturas y claves

- `readAll(db, store, { maxRecords, signal })` admite hasta 10 000 registros por defecto. Si se supera el límite, rechaza la lectura.
- `readPage(db, store, { limit, afterKey, signal })` devuelve `rows`, `hasMore` y `nextKey`. En Node, pasa también `keyRange: IDBKeyRange` cuando uses `afterKey`.
- Para bases grandes, recorre páginas dentro de `snapshot` y devuelve un resumen, como conteos y sumas. Las páginas usan transacciones distintas y pueden reflejar escrituras concurrentes.
- `compareIds`, `compareFields` y `checkReferences` usan `indexedDB.cmp` para comparar claves válidas, incluidas fechas, binarias y compuestas. Pasa la fábrica en Node.
- `compareFields` compara objetos, arrays, fechas y datos binarios por contenido. Para valores como `Blob`, proporciona `equals` o calcula un resumen en `snapshot`.

El reporte omite las capturas por defecto. Usa `includeSnapshots: true` para incluirlas. Las capturas siguen en memoria durante la verificación, por lo que conviene resumirlas cuando sean grandes.

Un resumen paginado puede contar registros y sumar importes sin conservar cada fila

```js
import { openDatabase, readPage } from 'browser-migration-lab';

async function snapshotOrders({ indexedDB, name, signal }) {
  const db = await openDatabase(indexedDB, name, null, undefined, { signal });
  try {
    let afterKey;
    let count = 0;
    let totalCents = 0;
    for (;;) {
      const page = await readPage(db, 'orders', { afterKey, limit: 500, signal });
      count += page.rows.length;
      for (const order of page.rows) totalCents += order.totalCents;
      if (!page.hasMore) return { count, totalCents };
      afterKey = page.nextKey;
    }
  } finally { db.close(); }
}
```

El verificador debe comprobar el resumen. Los conteos y sumas pueden coincidir aunque cambien filas individuales.

## Rutas y errores

```js
import { runMigrationMatrix } from 'browser-migration-lab';

const results = await runMigrationMatrix({
  indexedDB, create, migrate, snapshot, verify,
  cases: [
    { scenario: 'v1-v2', fromVersion: 1, toVersion: 2 },
    { scenario: 'v1-v3', fromVersion: 1, toVersion: 3, verifyIdempotent: true },
    { scenario: 'v2-v3', fromVersion: 2, toVersion: 3 }
  ]
});
```

`expectedMigrationFailure` permite comprobar un aborto esperado. Puede ser una función que inspeccione el error y su `cause`. La prueba compara el esquema y la captura tras el aborto con el estado inicial. Un timeout siempre falla.

`timeoutMs` limita la espera de cada callback y de la limpieza. Al vencer, el callback recibe una señal de aborto. El código debe atenderla y cerrar sus conexiones. Un bucle síncrono no puede interrumpirse desde este proceso. Si también falla la limpieza, el error original conserva `cleanupError`.

## Pruebas en navegadores

```sh
npx playwright install chromium firefox webkit
npm run test:browser
npm run typecheck
```

Playwright ejecuta IndexedDB nativo en Chromium, Firefox y WebKit. Incluye migraciones correctas y fallidas, claves compuestas y un bloqueo entre pestañas. CI ejecuta las mismas pruebas.

[Diseño](docs/paper.md) · [Roadmap](docs/roadmap.md) · [Tipos](src/index.d.ts)

## English

Browser Migration Lab tests IndexedDB upgrades in isolated databases. Run `npm ci`, `npm test` and `npm run example:invoices` for the invoice example. Run `npm run demo` for the browser demo.

Install with `npm install browser-migration-lab`. The package includes TypeScript declarations and uses native IndexedDB in browsers. The demo commands require a repository checkout.

Use `runMigration` with your application's create, migrate, snapshot and verify callbacks. Close database connections in `finally` blocks and pass the callback's abort signal to asynchronous operations. The runner checks actual database versions. Supply `expectedSchema` or `verifySchema` to check stores, key paths and indexes.

`readAll` has a default limit of 10,000 records. Use `readPage` and return a compact summary from `snapshot` for large stores. Reports omit snapshots unless `includeSnapshots` is enabled. `runMigrationMatrix` covers historical versions and `verifyIdempotent` repeats an upgrade.

Use `expectedMigrationFailure` to check rollback. Each callback has its own timeout. Callbacks must cooperate with cancellation. Run `npx playwright install chromium firefox webkit` and `npm run test:browser` to exercise native IndexedDB and multiple tabs.

See the [invoice example](examples/invoices/check.js) and [API types](src/index.d.ts).

## License

MIT
