import { compareFields, compareIds, readPage, runMigration, runMigrationMatrix } from '../../src/index.js';
import type { MigrationKey } from '../../src/index.js';

interface Order { id: number; cents: number }
declare const before: Order[];
declare const after: Order[];
const key: MigrationKey = ['order', new Date()];
// @ts-expect-error Boolean values are not IndexedDB keys.
const invalidKey: MigrationKey = true;
void [key, invalidKey];

const issues = compareIds(before, after);
const fieldIssues = compareFields(before, after, { fields: ['cents'] });
const report = runMigration<Order[]>({
  create: async () => {},
  migrate: async () => {},
  snapshot: async () => before,
  verify: (oldRows, newRows) => {
    const idIssues = compareIds(oldRows, newRows);
    return [...idIssues, ...issues, ...fieldIssues];
  },
  includeSnapshots: true,
  expectedSchema: { version: 2, stores: [] },
  verifyIdempotent: true
});
void report.then(result => {
  const passed: boolean = result.passed;
  const orderCount: number = result.before?.length ?? 0;
  void [passed, orderCount];
});
void readPage<Order>(undefined as never, 'orders', { limit: 20 });
void runMigrationMatrix<Order[]>({
  create: () => {},
  migrate: () => {},
  snapshot: () => before,
  verify: () => [],
  cases: [{ fromVersion: 1, toVersion: 2, expectedSchema: { version: 2, stores: [] } }]
});
