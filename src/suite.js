import { deleteDatabase, inspectDatabase, openDatabase, readAll } from './database.js';
import { checkRequiredFields, compareFields, compareIds, compareSchemas, deepEqual } from './compare.js';
import { readSummary } from './summary.js';
import { runMigration } from './runner.js';

function writeFixtures(db, fixtures, signal) {
  const names = Object.keys(fixtures);
  if (!names.length) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(names, 'readwrite');
    const onAbort = () => { try { transaction.abort(); } catch {} };
    const finish = callback => value => {
      signal?.removeEventListener('abort', onAbort);
      callback(value);
    };
    transaction.oncomplete = finish(resolve);
    transaction.onabort = finish(() => reject(signal?.reason ?? transaction.error ?? new Error('Fixture write aborted')));
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      for (const name of names) {
        const store = transaction.objectStore(name);
        if (store.keyPath == null) throw new TypeError(`Fixture store "${name}" needs an inline key`);
        if (!Array.isArray(fixtures[name])) throw new TypeError(`Fixtures for "${name}" must be an array`);
        for (const row of fixtures[name]) store.put(row);
      }
    } catch (error) {
      signal?.removeEventListener('abort', onAbort);
      try { transaction.abort(); } catch {}
      reject(error);
    }
  });
}

export function createMigrationSuite({ adapter, fixtures, stores, indexedDB = globalThis.indexedDB,
  keyRange = globalThis.IDBKeyRange, verify: extraVerify, allowEmpty = false } = {}) {
  if (!adapter || typeof adapter.open !== 'function' || !Number.isSafeInteger(adapter.versionScale) ||
      adapter.versionScale < 1 || typeof fixtures !== 'function' || typeof allowEmpty !== 'boolean' ||
      !Array.isArray(stores) || !stores.length ||
      stores.some(store => !store || typeof store.name !== 'string' || !store.name) ||
      new Set(stores.map(store => store.name)).size !== stores.length ||
      (extraVerify !== undefined && typeof extraVerify !== 'function') ||
      (stores.every(store => store.preserve === false) && !extraVerify)) {
    throw new TypeError('An adapter, fixtures function and distinct store definitions are required');
  }
  const scale = adapter.versionScale;
  const logicalContext = context => ({
    ...context, fromVersion: context.fromVersion / scale, toVersion: context.toVersion / scale
  });
  async function openApp(context, version) {
    const handle = await adapter.open(context.name, version, logicalContext(context));
    if (context.signal.aborted) {
      handle.close();
      throw context.signal.reason;
    }
    return handle;
  }
  return {
    async run({ fromVersion = 1, toVersion = 2, expectedSchema, schemaCheck = 'fresh', ...options } = {}) {
      if (!['fresh', 'version-only'].includes(schemaCheck)) throw new TypeError('Invalid schemaCheck');
      let firstSnapshot = true;
      let referenceSchema;
      if (!Number.isSafeInteger(fromVersion) || !Number.isSafeInteger(toVersion) ||
          !Number.isSafeInteger(fromVersion * scale) || !Number.isSafeInteger(toVersion * scale)) {
        throw new TypeError('Versions must be safe integers');
      }
      const report = await runMigration({
        ...options, indexedDB, fromVersion: fromVersion * scale, toVersion: toVersion * scale,
        expectedSchema: expectedSchema && { ...expectedSchema, version: expectedSchema.version * scale },
        async create(context) {
          const handle = await openApp(context, fromVersion);
          try {
            const data = await fixtures({ ...logicalContext(context), version: fromVersion });
            await writeFixtures(handle.db, data, context.signal);
          } finally { handle.close(); }
        },
        async migrate(context) {
          const handle = await openApp(context, toVersion);
          handle.close();
        },
        async snapshot({ name, signal, timeoutMs }) {
          const db = await openDatabase(indexedDB, name, null, undefined, { signal, timeoutMs });
          try {
            const result = {};
            for (const store of stores) {
              if (store.optional && !db.objectStoreNames.contains(store.name)) {
                result[store.name] = null;
                continue;
              }
              result[store.name] = store.summary
                ? await readSummary(db, store.name, {
                  ...store.summary, keyRange, signal, required: store.required ?? [],
                  fingerprint: store.preserve === false ? false : (store.fields ?? true)
                })
                : await readAll(db, store.name, { maxRecords: store.maxRecords, signal });
            }
            if (firstSnapshot) {
              firstSnapshot = false;
              const count = Object.values(result).reduce((total, value) =>
                total + (Array.isArray(value) ? value.length : value?.count ?? 0), 0);
              if (!allowEmpty && count === 0) {
                throw new Error('Baseline has no records in tracked stores; set allowEmpty to test an empty database');
              }
            }
            return result;
          } finally { db.close(); }
        },
        async verify(before, after, context) {
          const issues = [];
          for (const store of stores) {
            let found = [];
            const oldRows = before[store.name];
            const newRows = after[store.name];
            if (newRows !== null) {
              found.push(...(store.summary ? newRows.issues ?? [] : checkRequiredFields(newRows, store.required ?? [])));
            }
            if (store.preserve !== false) {
              if (oldRows === null || newRows === null) {
                if (oldRows !== newRows) found.push({
                  code: 'STORE_PRESENCE_CHANGED', message: `Presence changed for "${store.name}"`
                });
              } else if (store.summary) {
                const comparable = summary => ({
                  count: summary.count, sums: summary.sums, fingerprint: summary.fingerprint
                });
                if (!deepEqual(comparable(oldRows), comparable(newRows))) found.push({
                  code: 'SUMMARY_CHANGED', message: `Summary or record fingerprint changed for "${store.name}"`
                });
              } else {
                found.push(
                  ...compareIds(oldRows, newRows, store.key ?? 'id', indexedDB),
                  ...compareFields(oldRows, newRows, { key: store.key ?? 'id', fields: store.fields ?? [], indexedDB })
                );
              }
            }
            issues.push(...found.map(issue => ({ ...issue, path: [store.name, issue.path].filter(Boolean).join('.') })));
          }
          if (extraVerify) issues.push(...await extraVerify(before, after, logicalContext(context)));
          return issues;
        },
        async verifySchema(before, after, context) {
          if (expectedSchema || schemaCheck === 'version-only' || after.version !== context.toVersion) return [];
          if (!referenceSchema) {
            const name = `${context.name}-reference`;
            let failure;
            try {
              const handle = await openApp({ ...context, name }, toVersion);
              handle.close();
              referenceSchema = await inspectDatabase(indexedDB, name, { timeoutMs: context.timeoutMs });
              if (!referenceSchema) throw new Error('Reference database was not created');
            } catch (error) {
              failure = error;
              throw error;
            } finally {
              try { await deleteDatabase(indexedDB, name, context.timeoutMs); }
              catch (cleanupError) {
                if (failure) throw new AggregateError([failure, cleanupError], 'Reference database cleanup failed');
                throw cleanupError;
              }
            }
          }
          return compareSchemas(after, referenceSchema);
        }
      });
      return {
        ...report, fromVersion, toVersion,
        beforeSchema: { ...report.beforeSchema, version: report.beforeSchema.version / scale },
        afterSchema: { ...report.afterSchema, version: report.afterSchema.version / scale }
      };
    }
  };
}
