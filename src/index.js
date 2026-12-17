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
  create, migrate, snapshot, verify, timeoutMs = 5000 }) {
  if (!indexedDB) throw new Error('IndexedDB is unavailable');
  if (![create, migrate, snapshot, verify].every(fn => typeof fn === 'function')) {
    throw new TypeError('create, migrate, snapshot and verify are required');
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be positive');
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const name = `browser-migration-lab-${id}`;
  const context = { indexedDB, name, seed, timeoutMs };
  let failure;
  try {
    await create(context);
    const before = await snapshot(context);
    await migrate(context);
    const after = await snapshot(context);
    const issues = await verify(before, after);
    if (!Array.isArray(issues)) throw new TypeError('verify must return an array of issues');
    return { passed: issues.length === 0, seed, before, after, issues };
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
