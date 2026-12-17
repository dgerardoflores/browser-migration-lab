import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { checkInvoiceMigration } from '../examples/invoices/check.js';
import { runMigration } from 'browser-migration-lab';

test('the package exports the migration runner', () => {
  assert.equal(typeof runMigration, 'function');
});

test('the application migration converts invoice amounts and creates its index', async () => {
  const report = await checkInvoiceMigration(new IDBFactory(), { includeSnapshots: true });
  assert.equal(report.passed, true);
  assert.deepEqual(report.after, [
    { id: 1, amountCents: 1250, status: 'open' },
    { id: 2, amountCents: 995, status: 'paid' }
  ]);
  assert.equal(report.afterSchema.stores[0].indexes[0].name, 'byStatus');
});

test('an invalid invoice rolls back the entire upgrade', async () => {
  const report = await checkInvoiceMigration(new IDBFactory(), { invalid: true, includeSnapshots: true });
  assert.equal(report.passed, true);
  assert.equal(report.afterSchema.version, 1);
  assert.deepEqual(report.after, report.before);
  assert.ok(report.migrationError);
});
