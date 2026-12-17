# Browser Migration Lab

Pruebas reproducibles de migraciones de IndexedDB. Crea una base aislada, ejecuta la migración de tu aplicación y comprueba que los datos conservan sus reglas.

## Demo

Requiere Node.js 20 o posterior.

```sh
npm ci
npm run demo
```

Abre http://127.0.0.1:4173. Prueba ambos escenarios. La migración defectuosa elimina un pedido y el reporte identifica el ID perdido. Los datos son sintéticos y la base de prueba se elimina al terminar.

## Uso

```js
import { runMigration, compareIds, compareFields } from './src/index.js';

const report = await runMigration({
  scenario: 'orders-v1-to-v2',
  fromVersion: 1,
  toVersion: 2,
  seed: 1842,
  create: createOldDatabase,
  migrate: runApplicationUpgrade,
  snapshot: readOrders,
  verify: (before, after) => [
    ...compareIds(before, after),
    ...compareFields(before, after, { fields: ['totalCents'] })
  ]
});

console.log(report.passed, report.durationMs, report.steps, report.issues);
```

Los callbacks reciben `{ indexedDB, name, seed, scenario, fromVersion, toVersion, timeoutMs }`. `create` debe crear la base en `fromVersion` y `migrate` ejecutar el mismo código de actualización que usa tu aplicación hasta `toVersion`. Usa `name` para escribir en la base aislada y cierra cada conexión, también cuando un callback falla.

`snapshot` devuelve el estado que recibirán `verify` antes y después de la migración. `verify` devuelve una lista de objetos `{ code, message }`. Si un verificador devuelve una estructura incorrecta, la ejecución falla con un error. El reporte incluye el resultado, las versiones y la duración de cada etapa. La base se elimina al finalizar.

Consulta [demo/scenario.js](demo/scenario.js) para una implementación completa y [src/index.d.ts](src/index.d.ts) para los tipos.

## API

- `runMigration(options)` ejecuta los adaptadores y devuelve el reporte.
- `openDatabase(factory, name, version, upgrade, options)` abre una base. El callback de actualización es síncrono. `options` admite `timeoutMs` y `onBlocked`. Las conexiones devueltas se cierran ante `versionchange`.
- `readAll(db, storeName)` lee un almacén y espera a que termine la transacción.
- `compareIds(before, after, key = 'id')` detecta IDs ausentes, duplicados, añadidos o eliminados. Sus IDs deben ser valores escalares. Si una migración cambia IDs intencionalmente o usa claves compuestas, define otro verificador.
- `compareFields(before, after, { key, fields, equals })` comprueba que los campos elegidos mantengan su valor para los IDs presentes en ambas capturas. `equals` permite definir cómo comparar fechas u objetos.
- `checkRequiredFields(rows, fields)` comprueba campos ausentes o textos vacíos. Admite rutas como `profile.email`.
- `checkUnique(rows, field)` informa valores ausentes o duplicados. Usa valores escalares, como texto o números.
- `checkReferences(rows, { field, targetIds, allowNull })` encuentra referencias escalares que no apuntan a un ID disponible.

## Pruebas

```sh
npm test
```

Las pruebas de Node usan `fake-indexeddb`. La demo usa IndexedDB del navegador. Aún no hay una suite automatizada entre navegadores ni coordinación entre pestañas. La semilla reproduce los datos sintéticos de la demo, no la planificación del navegador.

[Diseño y propuesta de evaluación](docs/paper.md) · [Roadmap](docs/roadmap.md)

## English

A small test harness for IndexedDB migrations. It creates a disposable database, runs your application upgrade and checks domain invariants. Run `npm ci` and `npm run demo`, then open http://127.0.0.1:4173. Choose the broken scenario to see a missing order reported.

Use `runMigration` with `create`, `migrate`, `snapshot` and `verify` callbacks. The context includes the isolated database name, seed and source and target versions. Close each connection after a callback. The report records the result and duration of each stage. See [demo/scenario.js](demo/scenario.js) and [the types](src/index.d.ts). Node tests use fake-indexeddb; the demo uses the browser's native IndexedDB. Cross-browser automation and a reusable multi-tab scenario are planned.

## License

MIT
