import { IDBFactory } from 'fake-indexeddb';
import { checkInvoiceMigration } from './check.js';

for (const invalid of [false, true]) {
  const report = await checkInvoiceMigration(new IDBFactory(), { invalid });
  console.log(JSON.stringify({
    scenario: report.scenario,
    passed: report.passed,
    version: report.afterSchema.version,
    issues: [...report.issues, ...report.schemaIssues]
  }, null, 2));
  if (!report.passed) process.exitCode = 1;
}
