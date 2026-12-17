import { compareIds, readAll, runMigration } from '../../src/index.js';
import { openInvoiceDatabase } from './database.js';

export function checkInvoiceMigration(indexedDB, { invalid = false, includeSnapshots = false } = {}) {
  return runMigration({
    indexedDB,
    scenario: invalid ? 'invoices-invalid-total' : 'invoices-v1-to-v3',
    fromVersion: 1,
    toVersion: 3,
    includeSnapshots,
    expectedMigrationFailure: invalid ? error => error.cause?.message === 'Invalid invoice total' : false,
    expectedSchema: {
      version: 3,
      stores: [{
        name: 'invoices', keyPath: 'id', autoIncrement: false,
        indexes: [{ name: 'byStatus', keyPath: 'status', unique: false, multiEntry: false }]
      }]
    },
    async create({ name, signal }) {
      const db = await openInvoiceDatabase(indexedDB, name, 1, { signal });
      try {
        const transaction = db.transaction('invoices', 'readwrite');
        const invoices = transaction.objectStore('invoices');
        invoices.put({ id: 1, total: '12.50', paid: false });
        invoices.put({ id: 2, total: invalid ? 'unknown' : '9.95', paid: true });
        await new Promise((resolve, reject) => {
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error ?? new Error('Seed transaction aborted'));
        });
      } finally { db.close(); }
    },
    async migrate({ name, signal }) {
      const db = await openInvoiceDatabase(indexedDB, name, 3, { signal });
      db.close();
    },
    async snapshot({ name, signal }) {
      const db = await openInvoiceDatabase(indexedDB, name, undefined, { signal });
      try { return await readAll(db, 'invoices', { signal }); }
      finally { db.close(); }
    },
    verify(before, after, { indexedDB }) {
      const issues = compareIds(before, after, 'id', indexedDB);
      const expected = new Map([[1, { amountCents: 1250, status: 'open' }], [2, { amountCents: 995, status: 'paid' }]]);
      after.forEach((invoice, recordIndex) => {
        const target = expected.get(invoice.id);
        if (!target || invoice.amountCents !== target.amountCents || invoice.status !== target.status) {
          issues.push({ code: 'INVALID_INVOICE', message: `Unexpected invoice ${invoice.id}`, recordIndex });
        }
      });
      return issues;
    }
  });
}
