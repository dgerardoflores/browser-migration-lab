# Usage

## Suites

`createMigrationSuite` takes an adapter, a fixture function and a list of stores. Fixtures map store names to arrays of records with inline keys. Each store defaults to comparing the `id` field as an IndexedDB key. Set `key` to another top-level field. `fields` lists values to preserve and `required` checks nonempty fields in the target. Transformed values need a custom `verify(before, after, context)` returning an array of issues.

```js
const report = await suite.run({
  fromVersion: 1,
  toVersion: 3,
  verifyIdempotent: true,
  includeSnapshots: true
});
```

A store can be absent in one version with `optional: true`. Use `preserve: false` for a new store that your custom verifier checks. `required` still checks the target records.

By default, the suite compares the upgraded schema with a fresh database opened at the target version. The adapter is called once more with a unique name to create that reference. This can run application populate hooks. Supply `expectedSchema` to avoid the reference database, or explicitly use `schemaCheck: 'version-only'` to skip structural checks. The lower-level `runMigration` requires `expectedSchema`, `verifySchema` or the explicit version-only option.

An empty baseline fails unless the suite is created with `allowEmpty: true`. This option is useful for intentional empty-database scenarios.

Callbacks receive an abort signal. Close connections in `finally` blocks. Timeouts cannot interrupt synchronous code or force an uncooperative application opener to close. Reports omit snapshots by default.

## Large stores

```js
const suite = createMigrationSuite({
  adapter,
  fixtures,
  stores: [{
    name: 'orders', fields: ['totalCents'], required: ['currency'],
    summary: { sum: ['totalCents'], pageSize: 500 }
  }]
});
```

The suite compares counts, numeric sums and a SHA-256 fingerprint of primary keys and records. Set `fields` to fingerprint only selected values when other fields are intentionally transformed. With no `fields`, the entire record is fingerprinted. Required fields are checked on the target even with `preserve: false`.

Fingerprints require Web Crypto in a secure context. Cyclic values, blobs and unsupported object types fail explicitly; select supported fields or use a custom verifier. The fingerprint is a compact integrity check, not a mathematical proof of equality. Pages use separate transactions, so concurrent writes can affect results. In Node, pass `keyRange: IDBKeyRange` if the factory does not expose a global key range.

## Playwright

The Node-only subpath provides helpers for pages sharing one browser context. Install Playwright Test in the test project.

```js
import { test, expect } from '@playwright/test';
import { checkBlockedUpgrade } from 'browser-migration-lab/playwright';

test('an old tab blocks an upgrade until closed', async ({ context }) => {
  const result = await checkBlockedUpgrade({
    context, url: 'http://localhost:3000', fromVersion: 1, toVersion: 2
  });
  expect(result.blocked).toBe(true);
  expect(result.version).toBe(2);
});
```

This smoke test uses a unique database and native IndexedDB. To test application-specific upgrade code, use `withMigrationTabs` and `holdDatabase`. The database must already exist before it is held. Release it in a `finally` block. `waitForVersionChange()` observes the old tab's event.

```js
import { withMigrationTabs, holdDatabase } from 'browser-migration-lab/playwright';

await withMigrationTabs({ context, url: 'http://localhost:3000' }, async ({ first, second }) => {
  await seedTestDatabase(first, testName);
  const held = await holdDatabase(first, { name: testName, version: 1 });
  try {
    const upgrade = upgradeInSecondTab(second, testName);
    await held.waitForVersionChange();
    await held.release();
    await upgrade;
  } finally {
    await held.release();
  }
});
```

Use a unique test database name and delete it after the test. The application must provide the two functions in this example. The helper closes its pages even if the callback fails.

## Español

La suite crea y verifica datos de prueba. Por defecto compara el esquema migrado con una base nueva de la versión destino. Puedes proporcionar `expectedSchema` o elegir explícitamente `schemaCheck: 'version-only'`. Las bases iniciales vacías requieren `allowEmpty: true`.

Para bases grandes, `summary` compara conteos, sumas y una huella SHA-256 de las claves y los registros. Usa `fields` para seleccionar los valores que deben conservarse y `required` para validar los campos destino. La huella requiere Web Crypto y rechaza valores no compatibles.

En Playwright, `checkBlockedUpgrade` comprueba el bloqueo nativo con una base temporal. Para probar la actualización de tu aplicación, usa `withMigrationTabs` y `holdDatabase`. Cierra las conexiones y elimina la base de prueba al terminar.
