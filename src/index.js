export { openDatabase, readAll, readPage, inspectDatabase } from './database.js';
export { compareIds, compareFields, compareSchemas, checkRequiredFields, checkUnique, checkReferences } from './compare.js';
export { MigrationExecutionError, runMigration, runMigrationMatrix } from './runner.js';
export { createMigrationSuite } from './suite.js';
export { readSummary } from './summary.js';
export { nativeAdapter } from './adapters/native.js';
