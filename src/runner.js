import { deleteDatabase, inspectDatabase } from './database.js';
import { compareSchemas, deepEqual } from './compare.js';

export class MigrationExecutionError extends Error {
  constructor(message, { stage, cause, cleanupError, timeoutMs } = {}) {
    super(message, { cause });
    this.name = 'MigrationExecutionError';
    this.stage = stage;
    this.cleanupError = cleanupError;
    this.timeoutMs = timeoutMs;
  }
}

function validIssues(issues) {
  if (!Array.isArray(issues) || issues.some(issue => !issue || typeof issue.code !== 'string' ||
      !issue.code.trim() || typeof issue.message !== 'string')) {
    throw new TypeError('verifiers must return an array of issues with code and message');
  }
  return issues;
}

function timedStage(stage, callback, context, timeoutMs, steps) {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const start = globalThis.performance?.now?.() ?? Date.now();
    let settled = false;
    const finish = (passed, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const end = globalThis.performance?.now?.() ?? Date.now();
      steps.push({ stage, durationMs: Math.max(0, end - start), status: passed ? 'passed' : 'failed' });
      if (!passed) reject(new MigrationExecutionError(`${stage} failed: ${value?.message ?? String(value)}`, {
        stage,
        cause: value,
        timeoutMs: value instanceof MigrationTimeoutError ? timeoutMs : undefined
      }));
      else resolve(value);
    };
    const timer = setTimeout(() => {
      const error = new MigrationTimeoutError(stage, timeoutMs);
      controller.abort(error);
      finish(false, error);
    }, timeoutMs);
    Promise.resolve().then(() => callback({ ...context, signal: controller.signal }))
      .then(value => finish(true, value), error => finish(false, error));
  });
}

class MigrationTimeoutError extends Error {
  constructor(stage, timeoutMs) {
    super(`${stage} exceeded timeoutMs (${timeoutMs})`);
    this.name = 'MigrationTimeoutError';
    this.stage = stage;
    this.timeoutMs = timeoutMs;
  }
}

function databaseName() {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `browser-migration-lab-${id}`;
}

function errorSummary(error) {
  return { name: error?.name ?? 'Error', message: error?.message ?? String(error) };
}

function snapshotsEqual(compare, before, after) {
  const result = compare(before, after);
  if (typeof result !== 'boolean') throw new TypeError('equalsSnapshot must return a boolean');
  return result;
}

export async function runMigration({
  indexedDB = globalThis.indexedDB,
  seed = 1,
  scenario = 'migration',
  fromVersion = 1,
  toVersion = 2,
  timeoutMs = 5000,
  includeSnapshots = false,
  expectedSchema,
  schemaCheck = 'required',
  expectedMigrationFailure = false,
  verifyIdempotent = false,
  equalsSnapshot = deepEqual,
  create,
  migrate,
  snapshot,
  verify,
  verifySchema
}) {
  if (!indexedDB) throw new TypeError('IndexedDB is unavailable');
  if (![create, migrate, snapshot, verify].every(fn => typeof fn === 'function')) {
    throw new TypeError('create, migrate, snapshot and verify are required');
  }
  if (typeof expectedMigrationFailure !== 'boolean' && typeof expectedMigrationFailure !== 'function') {
    throw new TypeError('expectedMigrationFailure must be a boolean or predicate');
  }
  if (typeof includeSnapshots !== 'boolean' || typeof verifyIdempotent !== 'boolean' || typeof equalsSnapshot !== 'function') {
    throw new TypeError('includeSnapshots, verifyIdempotent and equalsSnapshot are invalid');
  }
  if (verifySchema !== undefined && typeof verifySchema !== 'function') throw new TypeError('verifySchema must be a function');
  if (!['required', 'version-only'].includes(schemaCheck)) throw new TypeError('Invalid schemaCheck');
  if (schemaCheck === 'required' && !expectedSchema && !verifySchema) {
    throw new TypeError('Provide expectedSchema or verifySchema, or explicitly select schemaCheck: version-only');
  }
  if (!Number.isSafeInteger(seed)) throw new TypeError('seed must be a safe integer');
  if (typeof scenario !== 'string' || !scenario.trim()) throw new TypeError('scenario must be a non-empty string');
  if (!Number.isSafeInteger(fromVersion) || fromVersion < 1 || !Number.isSafeInteger(toVersion) || toVersion <= fromVersion) {
    throw new TypeError('toVersion must be an integer greater than fromVersion');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be positive');

  const name = databaseName();
  const context = { indexedDB, name, seed, scenario, fromVersion, toVersion, timeoutMs };
  const steps = [];
  const startedAt = globalThis.performance?.now?.() ?? Date.now();
  let failure;
  try {
    await timedStage('create', create, context, timeoutMs, steps);
    const beforeSchema = await timedStage('inspect-before', stageContext =>
      inspectDatabase(indexedDB, name, { timeoutMs: stageContext.timeoutMs }), context, timeoutMs, steps);
    if (!beforeSchema) {
      throw new MigrationExecutionError('create did not create the test database', { stage: 'inspect-before' });
    }
    if (beforeSchema.version !== fromVersion) {
      throw new MigrationExecutionError(
        `create produced database version ${beforeSchema.version}, expected ${fromVersion}`,
        { stage: 'inspect-before' }
      );
    }

    const before = await timedStage('snapshot-before', snapshot, context, timeoutMs, steps);
    let migrationError;
    try { await timedStage('migrate', migrate, context, timeoutMs, steps); }
    catch (error) {
      if (error.timeoutMs) throw error;
      const expected = expectedMigrationFailure === true ||
        (typeof expectedMigrationFailure === 'function' && expectedMigrationFailure(error));
      if (!expected) throw error;
      migrationError = error;
    }
    const afterSchema = await timedStage('inspect-after', stageContext =>
      inspectDatabase(indexedDB, name, { timeoutMs: stageContext.timeoutMs }), context, timeoutMs, steps);
    if (!afterSchema) throw new MigrationExecutionError('migration removed the test database', { stage: 'inspect-after' });
    const after = await timedStage('snapshot-after', snapshot, context, timeoutMs, steps);
    const issues = [];
    const schemaIssues = [];

    if (migrationError) {
      const rollback = await timedStage('verify-rollback', () => {
        const rollbackIssues = [];
        const rollbackSchemaIssues = [];
        if (afterSchema.version !== fromVersion) {
          rollbackSchemaIssues.push({
            code: 'ROLLBACK_VERSION_CHANGED',
            message: `Failed migration left database at version ${afterSchema.version}, expected ${fromVersion}`
          });
        }
        rollbackSchemaIssues.push(...compareSchemas(afterSchema, beforeSchema).map(issue => ({
          ...issue, code: 'ROLLBACK_SCHEMA_CHANGED', message: 'Failed migration changed the database schema'
        })));
        if (!snapshotsEqual(equalsSnapshot, before, after)) {
          rollbackIssues.push({ code: 'ROLLBACK_DATA_CHANGED', message: 'Failed migration changed snapshot data' });
        }
        return { issues: rollbackIssues, schemaIssues: rollbackSchemaIssues };
      }, context, timeoutMs, steps);
      issues.push(...rollback.issues);
      schemaIssues.push(...rollback.schemaIssues);
    } else {
      issues.push(...validIssues(await timedStage('verify', stageContext =>
        verify(before, after, stageContext), context, timeoutMs, steps)));
      if (afterSchema.version !== toVersion) {
        schemaIssues.push({
          code: 'TARGET_VERSION_MISMATCH',
          message: `Migration left database at version ${afterSchema.version}, expected ${toVersion}`
        });
      }
      if (expectedSchema) schemaIssues.push(...compareSchemas(afterSchema, expectedSchema));
      if (expectedMigrationFailure) {
        issues.push({
          code: 'EXPECTED_FAILURE_NOT_OBSERVED', message: 'Migration completed but this scenario expected it to fail'
        });
      }
    }

    if (verifySchema) {
      schemaIssues.push(...validIssues(await timedStage('verify-schema', stageContext =>
        verifySchema(beforeSchema, afterSchema, stageContext), context, timeoutMs, steps)));
    }

    let afterRepeat;
    let repeatSchema;
    if (verifyIdempotent && !migrationError) {
      await timedStage('migrate-repeat', migrate, context, timeoutMs, steps);
      repeatSchema = await timedStage('inspect-repeat', stageContext =>
        inspectDatabase(indexedDB, name, { timeoutMs: stageContext.timeoutMs }), context, timeoutMs, steps);
      afterRepeat = await timedStage('snapshot-repeat', snapshot, context, timeoutMs, steps);
      if (!snapshotsEqual(equalsSnapshot, after, afterRepeat)) {
        issues.push({ code: 'IDEMPOTENCY_DATA_CHANGED', message: 'Running the migration again changed snapshot data' });
      }
      if (!deepEqual(afterSchema, repeatSchema)) {
        schemaIssues.push({
          code: 'IDEMPOTENCY_SCHEMA_CHANGED', message: 'Running the migration again changed the schema'
        });
      }
      if (verifySchema) {
        schemaIssues.push(...validIssues(await timedStage('verify-repeat-schema', stageContext =>
          verifySchema(afterSchema, repeatSchema, stageContext), context, timeoutMs, steps)));
      }
    }

    const finishedAt = globalThis.performance?.now?.() ?? Date.now();
    const report = {
      passed: issues.length === 0 && schemaIssues.length === 0,
      scenario,
      fromVersion,
      toVersion,
      seed,
      durationMs: Math.max(0, finishedAt - startedAt),
      steps,
      beforeSchema,
      afterSchema,
      issues,
      schemaIssues,
      migrationError: migrationError ? errorSummary(migrationError) : undefined
    };
    if (includeSnapshots) {
      report.before = before;
      report.after = after;
      if (verifyIdempotent) report.afterRepeat = afterRepeat;
    }
    return report;
  } catch (error) {
    failure = error instanceof MigrationExecutionError ? error : new MigrationExecutionError('migration scenario failed', {
      stage: steps.at(-1)?.stage ?? 'validation', cause: error
    });
    throw failure;
  } finally {
    try { await deleteDatabase(indexedDB, name, timeoutMs); }
    catch (cleanupError) {
      if (failure) {
        failure.cleanupError = cleanupError;
        throw failure;
      }
      throw new MigrationExecutionError('test database cleanup failed', { stage: 'cleanup', cause: cleanupError });
    }
  }
}

export async function runMigrationMatrix({ cases, ...sharedOptions } = {}) {
  if (!Array.isArray(cases) || cases.length === 0) throw new TypeError('cases must be a non-empty array');
  const results = [];
  for (const [index, testCase] of cases.entries()) {
    const scenario = testCase.scenario ?? `case-${index + 1}`;
    try {
      results.push(await runMigration({ ...sharedOptions, ...testCase, scenario }));
    } catch (error) {
      results.push({
        passed: false,
        scenario,
        error: errorSummary(error),
        stage: error.stage,
        cleanupError: error.cleanupError ? errorSummary(error.cleanupError) : undefined
      });
    }
  }
  return {
    passed: results.every(result => result.passed),
    results,
    issues: results.flatMap(result => [
      ...(result.issues ?? []),
      ...(result.schemaIssues ?? [])
    ].map(issue => ({ ...issue, scenario: result.scenario })))
  };
}
