export function openDatabase(indexedDB, name, version, upgrade, options = {}) {
  const { timeoutMs = 5000, onBlocked, signal } = options;
  return new Promise((resolve, reject) => {
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      reject(new TypeError('timeoutMs must be positive'));
      return;
    }
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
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
    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };
    const finishWithError = error => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };
    const onAbort = () => finishWithError(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    const timer = setTimeout(() => finishWithError(new Error('IndexedDB open timed out')), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    request.onblocked = event => {
      if (settled) return;
      try { onBlocked?.(event); }
      catch (error) { finishWithError(error); }
    };
    request.onupgradeneeded = event => {
      if (settled) {
        request.transaction.abort();
        return;
      }
      try {
        const result = upgrade?.(request.result, request.transaction, event);
        if (result && typeof result.then === 'function') {
          Promise.resolve(result).catch(() => {});
          throw new TypeError('upgrade must be synchronous');
        }
      } catch (error) {
        upgradeError = error;
        request.transaction.abort();
      }
    };
    request.onerror = () => finishWithError(upgradeError ?? request.error ?? new Error('IndexedDB open failed'));
    request.onsuccess = () => {
      const db = request.result;
      if (settled) { db.close(); return; }
      settled = true;
      cleanup();
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

function readStore(db, storeName, signal, read) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const transaction = db.transaction(storeName, 'readonly');
    const result = read(transaction.objectStore(storeName));
    const onAbort = () => {
      try { transaction.abort(); } catch {}
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    transaction.oncomplete = () => {
      signal?.removeEventListener('abort', onAbort);
      try { resolve(result()); } catch (error) { reject(error); }
    };
    transaction.onabort = () => {
      signal?.removeEventListener('abort', onAbort);
      reject(signal?.reason ?? transaction.error ?? new Error('Read aborted'));
    };
  });
}

export function readAll(db, storeName, { maxRecords = 10000, signal } = {}) {
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 4294967294) {
    return Promise.reject(new TypeError('maxRecords must be an integer from 1 to 4294967294'));
  }
  return readStore(db, storeName, signal, store => {
    const request = store.getAll(undefined, maxRecords + 1);
    return () => {
      if (request.result.length > maxRecords) {
        throw new RangeError(`Store exceeds maxRecords (${maxRecords}); read it in pages`);
      }
      return request.result;
    };
  });
}

export function readPage(db, storeName, {
  query, afterKey, limit = 500, keyRange = globalThis.IDBKeyRange, signal, includeKeys = false
} = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) {
    return Promise.reject(new TypeError('limit must be an integer from 1 to 10000'));
  }
  if (query != null && afterKey !== undefined) {
    return Promise.reject(new TypeError('pass either query or afterKey, not both'));
  }
  if (afterKey !== undefined) {
    if (!keyRange?.lowerBound) return Promise.reject(new TypeError('IDBKeyRange is required when afterKey is set'));
    try { query = keyRange.lowerBound(afterKey, true); }
    catch (error) { return Promise.reject(error); }
  }
  return readStore(db, storeName, signal, store => {
    const recordsRequest = store.getAll(query, limit + 1);
    const keysRequest = store.getAllKeys(query, limit + 1);
    return () => {
      const records = recordsRequest.result;
      const keys = keysRequest.result;
      const hasMore = records.length > limit;
      const rows = records.slice(0, limit);
      const page = { rows, hasMore, nextKey: rows.length ? keys[rows.length - 1] : undefined };
      if (includeKeys) page.keys = keys.slice(0, limit);
      return page;
    };
  });
}

export async function inspectDatabase(indexedDB, name, { timeoutMs = 5000 } = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('timeoutMs must be positive');
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.open(name); }
    catch (cause) { reject(cause); return; }
    let created = false;
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      reject(new Error('IndexedDB schema inspection timed out'));
    }, timeoutMs);
    const finish = callback => value => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    request.onupgradeneeded = event => {
      if (event.oldVersion === 0) {
        created = true;
        request.transaction.abort();
      }
    };
    request.onerror = finish(error => {
      if (created && request.error?.name === 'AbortError') resolve(null);
      else reject(request.error ?? error);
    });
    request.onsuccess = event => {
      if (settled) { event.target.result.close(); return; }
      settled = true;
      clearTimeout(timer);
      const db = event.target.result;
      try {
        const stores = Array.from(db.objectStoreNames).sort().map(storeName => {
          const store = db.transaction(storeName, 'readonly').objectStore(storeName);
          const indexes = Array.from(store.indexNames).sort().map(indexName => {
            const index = store.index(indexName);
            return {
              name: index.name,
              keyPath: index.keyPath,
              unique: index.unique,
              multiEntry: index.multiEntry
            };
          });
          return { name: store.name, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes };
        });
        resolve({ version: db.version, stores });
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

export function deleteDatabase(indexedDB, name, timeoutMs) {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.deleteDatabase(name); }
    catch (error) { reject(error); return; }
    const timer = setTimeout(() => reject(new Error('IndexedDB cleanup timed out; close all connections')), timeoutMs);
    request.onsuccess = () => { clearTimeout(timer); resolve(); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  });
}
