import { compareIds, runMigration } from '../../src/index.js';

interface Order { id: number; cents: number }
declare const before: Order[];
declare const after: Order[];

const issues = compareIds(before, after);
const report = runMigration<Order[]>({
  create: async () => {},
  migrate: async () => {},
  snapshot: async () => before,
  verify: (oldRows, newRows) => {
    const idIssues = compareIds(oldRows, newRows);
    return [...idIssues, ...issues];
  }
});
void report.then(result => {
  const passed: boolean = result.passed;
  const orderCount: number = result.before.length;
  void [passed, orderCount];
});
