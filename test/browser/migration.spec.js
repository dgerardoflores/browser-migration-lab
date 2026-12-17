import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

test('runs successful, broken and aborted upgrades in native IndexedDB', async ({ page }) => {
  await page.goto('/');
  const reports = await page.evaluate(async () => {
    const { runOrdersDemo } = await import('/demo/scenario.js');
    return Promise.all([
      runOrdersDemo(indexedDB, { fromVersion: 1, toVersion: 3, verifyIdempotent: true }),
      runOrdersDemo(indexedDB, { broken: true }),
      runOrdersDemo(indexedDB, { abortMigration: true, expectedMigrationFailure: true }),
      runOrdersDemo(indexedDB, { fromVersion: 2, toVersion: 3 })
    ]);
  });

  expect(reports.map(report => report.passed)).toEqual([true, false, true, true]);
  expect(reports[0].afterSchema.version).toBe(3);
  expect(reports[0].afterSchema.stores.find(store => store.name === 'orders').indexes[0].name).toBe('byCurrency');
  expect(reports[0].steps.some(step => step.stage === 'migrate-repeat')).toBe(true);
  expect(reports[1].issues.map(issue => issue.code)).toContain('REMOVED_ID');
  expect(reports[2].afterSchema.version).toBe(1);
  expect(reports[3].before).toEqual(reports[3].after);
});

test('compares cloned IndexedDB keys and rejects a no-op upgrade', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const { compareIds, compareFields, openDatabase, runMigration } = await import('/src/index.js');
    const before = [{ id: ['order', new Date(1000), new Uint8Array([1, 2])], detail: { at: new Date(2000) } }];
    const after = structuredClone(before);
    const report = await runMigration({
      indexedDB,
      create: async ({ name, signal }) => {
        const db = await openDatabase(indexedDB, name, 1, current => current.createObjectStore('orders'), { signal });
        db.close();
      },
      migrate: () => {},
      snapshot: () => [],
      verify: () => []
    });
    return {
      keyIssues: compareIds(before, after, 'id', indexedDB),
      fieldIssues: compareFields(before, after, { fields: ['detail'], indexedDB }),
      passed: report.passed,
      schemaIssues: report.schemaIssues.map(issue => issue.code)
    };
  });
  expect(result.keyIssues).toEqual([]);
  expect(result.fieldIssues).toEqual([]);
  expect(result.passed).toBe(false);
  expect(result.schemaIssues).toContain('TARGET_VERSION_MISMATCH');
});

test('runs the application invoice migration and rolls back invalid data', async ({ page }) => {
  await page.goto('/');
  const reports = await page.evaluate(async () => {
    const { checkInvoiceMigration } = await import('/examples/invoices/check.js');
    return Promise.all([
      checkInvoiceMigration(indexedDB, { includeSnapshots: true }),
      checkInvoiceMigration(indexedDB, { invalid: true, includeSnapshots: true })
    ]);
  });
  expect(reports.map(report => report.passed)).toEqual([true, true]);
  expect(reports[0].after).toEqual([
    { id: 1, amountCents: 1250, status: 'open' },
    { id: 2, amountCents: 995, status: 'paid' }
  ]);
  expect(reports[1].afterSchema.version).toBe(1);
  expect(reports[1].after).toEqual(reports[1].before);
});

test('an open connection in another tab blocks an upgrade until it closes', async ({ page, context }) => {
  const other = await context.newPage();
  const name = `migration-tabs-${randomUUID()}`;
  await Promise.all([page.goto('/'), other.goto('/')]);
  try {
    await page.evaluate(name => new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('orders', { keyPath: 'id' }).put({ id: 1 });
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        window.migrationLabConnection = request.result;
        request.result.onversionchange = () => {};
        resolve();
      };
    }), name);

    const blocked = await other.evaluate(async name => {
      const { openDatabase } = await import('/src/index.js');
      return new Promise((resolve, reject) => {
        openDatabase(indexedDB, name, 2, db => db.createObjectStore('metadata'), {
          onBlocked: () => resolve(true)
        }).then(db => {
          const read = db.transaction('orders').objectStore('orders').get(1);
          read.onsuccess = () => {
            window.migrationLabResult = { version: db.version, order: read.result, hasMetadata: db.objectStoreNames.contains('metadata') };
            db.close();
          };
        }, reject);
      });
    }, name);
    expect(blocked).toBe(true);
    await page.evaluate(() => window.migrationLabConnection.close());
    await other.waitForFunction(() => Boolean(window.migrationLabResult));
    expect(await other.evaluate(() => window.migrationLabResult)).toEqual({
      version: 2, order: { id: 1 }, hasMetadata: true
    });
  } finally {
    await page.evaluate(() => window.migrationLabConnection?.close());
    await other.evaluate(name => new Promise((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onsuccess = resolve;
      request.onerror = () => reject(request.error);
    }), name);
    await other.close();
  }
});
