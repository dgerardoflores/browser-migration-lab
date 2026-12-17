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
import { runMigration, compareIds } from './src/index.js';

const report = await runMigration({
  seed: 1842,
  create: createOldDatabase,
  migrate: runApplicationUpgrade,
  snapshot: readOrders,
  verify: (before, after) => compareIds(before, after)
});

console.log(report.passed, report.issues);
```

Los tres adaptadores reciben `{ indexedDB, name, seed, timeoutMs }`. Usa siempre `name` para mantener el aislamiento y cierra las conexiones en un bloque `finally`. `snapshot` devuelve el estado que recibirá `verify`. El verificador devuelve una lista de objetos `{ code, message }`. Los errores de ejecución rechazan la promesa.

Consulta [demo/scenario.js](demo/scenario.js) para una implementación completa y [src/index.d.ts](src/index.d.ts) para los tipos.

## API

- `runMigration(options)` ejecuta los adaptadores y devuelve el reporte.
- `openDatabase(factory, name, version, upgrade, options)` abre una base. El callback de actualización es síncrono. `options` admite `timeoutMs` y `onBlocked`. Las conexiones devueltas se cierran ante `versionchange`.
- `readAll(db, storeName)` lee un almacén y espera a que termine la transacción.
- `compareIds(before, after, key = 'id')` detecta IDs ausentes, duplicados, añadidos o eliminados. Si una migración cambia IDs intencionalmente, define otro verificador.

## Pruebas

```sh
npm test
```

Las pruebas de Node usan `fake-indexeddb`. La demo usa IndexedDB del navegador. Aún no hay una suite automatizada entre navegadores ni coordinación entre pestañas. La semilla reproduce los datos sintéticos de la demo, no la planificación del navegador.

[Diseño y propuesta de evaluación](docs/paper.md) · [Roadmap](docs/roadmap.md)

## English

A small test harness for IndexedDB migrations. It creates a disposable database, runs your application upgrade and checks domain invariants. Run `npm ci` and `npm run demo`, then open http://127.0.0.1:4173. Choose the broken scenario to see a missing order reported.

Use `runMigration` with `create`, `migrate`, `snapshot` and `verify` callbacks. The callbacks receive the isolated database name and must close their connections. See [demo/scenario.js](demo/scenario.js) and [the types](src/index.d.ts). Node tests use fake-indexeddb; the demo uses the browser's native IndexedDB. Cross-browser automation and multi-tab scenarios are planned.

## License

MIT
