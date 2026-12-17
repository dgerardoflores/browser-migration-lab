/** Open an IndexedDB database. The upgrade callback must be synchronous. */
export function openDatabase(indexedDB, name, version, upgrade, options = {}) {
  const { timeoutMs = 5000, onBlocked } = options;
  return new Promise((resolve, reject) => {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      reject(new TypeError('timeoutMs must be positive'));
      return;
    }
    let request;
    try {
      request = version == null ? indexedDB.open(name) : indexedDB.open(name, version);
    } catch (error) {
      reject(error);
      return;
    }
    let settled = false;
    let upgradeError;
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error('IndexedDB open timed out'));
    }, timeoutMs);
    request.onblocked = event => {
      if (!settled) {
        try { onBlocked?.(event); } catch (error) {
          settled = true;
          clearTimeout(timer);
          reject(error);
        }
      }
    };
    request.onupgradeneeded = event => {
      if (settled) {
        request.transaction.abort();
        return;
      }
      try {
        const result = upgrade?.(request.result, request.transaction, event);
        if (result && typeof result.then === 'function') {
          // An async callback cannot keep an IndexedDB transaction alive.
          Promise.resolve(result).catch(() => {});
          throw new TypeError('upgrade must be synchronous');
        }
      } catch (error) {
        upgradeError = error;
        request.transaction.abort();
      }
    };
    request.onerror = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(upgradeError ?? request.error ?? new Error('IndexedDB open failed'));
      }
    };
    request.onsuccess = () => {
      clearTimeout(timer);
      const db = request.result;
      if (settled) { db.close(); return; }
      settled = true;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

/** Read a store and wait for its transaction to complete. */
export function readAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).getAll();
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error ?? new Error('Read aborted'));
    transaction.onerror = () => {}; // onabort reports the final transaction failure
  });
}

/** Compare IDs in two arrays, reporting missing, added and duplicate IDs. */
export function compareIds(before, after, key = 'id') {
  const issues = [];
  const collect = (rows, phase) => {
    const ids = new Set();
    for (const row of rows) {
      const id = row?.[key];
      if (id == null) {
        issues.push({ code: 'MISSING_ID', message: `Missing ${key} in ${phase}` });
      } else if (ids.has(id)) {
        issues.push({ code: 'DUPLICATE_ID', message: `Duplicate ${key} in ${phase}: ${id}` });
      } else {
        ids.add(id);
      }
    }
    return ids;
  };
  const oldIds = collect(before, 'before');
  const newIds = collect(after, 'after');
  for (const id of oldIds) if (!newIds.has(id)) {
    issues.push({ code: 'REMOVED_ID', message: `ID removed: ${id}` });
  }
  for (const id of newIds) if (!oldIds.has(id)) {
    issues.push({ code: 'ADDED_ID', message: `ID added: ${id}` });
  }
  return issues;
}

function readPath(value, path) {
  return path.split('.').reduce((current, part) => current?.[part], value);
}

function describeRecord(row, index, key) {
  const id = row?.[key];
  return id == null ? `row ${index}` : `${key} ${String(id)}`;
}

/** Report records missing one or more required fields. Dot paths are supported. */
export function checkRequiredFields(rows, fields) {
  if (!Array.isArray(rows) || !Array.isArray(fields)) {
    throw new TypeError('rows and fields must be arrays');
  }
  const issues = [];
  rows.forEach((row, index) => {
    for (const field of fields) {
      if (typeof field !== 'string' || field.length === 0) {
        throw new TypeError('field names must be non-empty strings');
      }
      const value = readPath(row, field);
      if (value == null || (typeof value === 'string' && value.trim() === '')) {
        issues.push({
          code: 'MISSING_FIELD',
          message: `Missing required field "${field}" in ${describeRecord(row, index, 'id')}`,
          path: field,
          recordIndex: index
        });
      }
    }
  });
  return issues;
}

/** Report missing or duplicate values in a field. Values should be scalar keys. */
export function checkUnique(rows, field) {
  if (!Array.isArray(rows) || typeof field !== 'string' || field.length === 0) {
    throw new TypeError('rows must be an array and field must be a non-empty string');
  }
  const issues = [];
  const seen = new Map();
  rows.forEach((row, index) => {
    const value = readPath(row, field);
    if (value == null || (typeof value === 'string' && value.trim() === '')) {
      issues.push({
        code: 'MISSING_UNIQUE_VALUE',
        message: `Missing unique value "${field}" in row ${index}`,
        path: field,
        recordIndex: index
      });
    } else if (!['string', 'number', 'boolean', 'bigint'].includes(typeof value)) {
      throw new TypeError(`Unique field "${field}" must contain scalar values`);
    } else if (seen.has(value)) {
      issues.push({
        code: 'DUPLICATE_VALUE',
        message: `Duplicate "${field}" value: ${String(value)}`,
        path: field,
        recordIndex: index
      });
    } else {
      seen.set(value, index);
    }
  });
  return issues;
}

/** Report foreign keys that do not resolve to an ID in targetIds. */
export function checkReferences(rows, { field, targetIds, allowNull = false } = {}) {
  if (!Array.isArray(rows) || typeof field !== 'string' || field.length === 0 ||
      targetIds == null || typeof targetIds[Symbol.iterator] !== 'function') {
    throw new TypeError('rows, field and an iterable targetIds are required');
  }
  const targets = new Set(targetIds);
  for (const id of targets) {
    if (!['string', 'number', 'boolean', 'bigint'].includes(typeof id)) {
      throw new TypeError('targetIds must contain scalar values');
    }
  }
  const issues = [];
  rows.forEach((row, index) => {
    const value = readPath(row, field);
    if (value == null || (typeof value === 'string' && value.trim() === '')) {
      if (!allowNull) {
        issues.push({
          code: 'MISSING_REFERENCE',
          message: `Missing reference "${field}" in row ${index}`,
          path: field,
          recordIndex: index
        });
      }
    } else if (!targets.has(value)) {
      issues.push({
        code: 'DANGLING_REFERENCE',
        message: `Reference "${field}" does not resolve: ${String(value)}`,
        path: field,
        recordIndex: index
      });
    }
  });
  return issues;
}

/** Compare selected fields for records that share an ID across two snapshots. */
export function compareFields(before, after, {
  key = 'id', fields = [], equals = Object.is
} = {}) {
  if (!Array.isArray(before) || !Array.isArray(after) || !Array.isArray(fields) ||
      typeof key !== 'string' || typeof equals !== 'function') {
    throw new TypeError('before, after, fields and a comparison key are required');
  }
  const oldRows = new Map();
  for (const row of before) {
    const id = row?.[key];
    if (id != null && !oldRows.has(id)) oldRows.set(id, row);
  }
  const issues = [];
  after.forEach((row, index) => {
    const id = row?.[key];
    if (id == null || !oldRows.has(id)) return;
    const oldRow = oldRows.get(id);
    for (const field of fields) {
      if (typeof field !== 'string' || field.length === 0) {
        throw new TypeError('field names must be non-empty strings');
      }
      if (!equals(readPath(oldRow, field), readPath(row, field))) {
        issues.push({
          code: 'FIELD_CHANGED',
          message: `Field "${field}" changed for ${key} ${String(id)}`,
          path: field,
          recordIndex: index
        });
      }
    }
  });
  return issues;
}

function deleteDatabase(indexedDB, name, timeoutMs) {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.deleteDatabase(name); } catch (error) { reject(error); return; }
    const timer = setTimeout(() => reject(new Error('IndexedDB cleanup timed out; close all connections')), timeoutMs);
    request.onsuccess = () => { clearTimeout(timer); resolve(); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  });
}

/**
 * Run application callbacks against a uniquely named, disposable database.
 * Callbacks must close every connection they open, including on failure.
 */
export async function runMigration({ indexedDB = globalThis.indexedDB, seed = 1,
  scenario = 'migration', fromVersion = 1, toVersion = 2,
  create, migrate, snapshot, verify, timeoutMs = 5000 }) {
  if (!indexedDB) throw new Error('IndexedDB is unavailable');
  if (![create, migrate, snapshot, verify].every(fn => typeof fn === 'function')) {
    throw new TypeError('create, migrate, snapshot and verify are required');
  }
  if (!Number.isSafeInteger(seed)) throw new TypeError('seed must be a safe integer');
  if (typeof scenario !== 'string' || scenario.trim() === '') {
    throw new TypeError('scenario must be a non-empty string');
  }
  if (!Number.isSafeInteger(fromVersion) || fromVersion < 1 ||
      !Number.isSafeInteger(toVersion) || toVersion <= fromVersion) {
    throw new TypeError('toVersion must be an integer greater than fromVersion');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be positive');
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const name = `browser-migration-lab-${id}`;
  const context = { indexedDB, name, seed, scenario, fromVersion, toVersion, timeoutMs };
  const steps = [];
  const startedAt = globalThis.performance?.now?.() ?? Date.now();
  const execute = async (stage, callback) => {
    const start = globalThis.performance?.now?.() ?? Date.now();
    const result = await callback();
    const finish = globalThis.performance?.now?.() ?? Date.now();
    steps.push({ stage, durationMs: Math.max(0, finish - start) });
    return result;
  };
  let failure;
  try {
    await execute('create', () => create(context));
    const before = await execute('snapshot-before', () => snapshot(context));
    await execute('migrate', () => migrate(context));
    const after = await execute('snapshot-after', () => snapshot(context));
    const issues = await execute('verify', () => verify(before, after, context));
    if (!Array.isArray(issues)) throw new TypeError('verify must return an array of issues');
    if (issues.some(issue => !issue || typeof issue.code !== 'string' || issue.code.trim() === '' ||
        typeof issue.message !== 'string')) {
      throw new TypeError('every issue must include a non-empty code and a message');
    }
    const finishedAt = globalThis.performance?.now?.() ?? Date.now();
    return {
      passed: issues.length === 0,
      scenario,
      fromVersion,
      toVersion,
      seed,
      durationMs: Math.max(0, finishedAt - startedAt),
      steps,
      before,
      after,
      issues
    };
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    try { await deleteDatabase(indexedDB, name, timeoutMs); }
    catch (error) {
      if (!failure) throw error;
      // Preserve the original error if cleanup also fails.
    }
  }
}
