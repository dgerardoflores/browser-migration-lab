function isComplexKey(value) {
  return value instanceof Date || Array.isArray(value) || value instanceof ArrayBuffer || ArrayBuffer.isView(value);
}

function compareKeys(left, right, indexedDB) {
  if (indexedDB?.cmp) {
    try { return indexedDB.cmp(left, right); }
    catch (cause) { throw new TypeError('Invalid IndexedDB key', { cause }); }
  }
  if (isComplexKey(left) || isComplexKey(right)) {
    throw new TypeError('Pass indexedDB to compare non-scalar IndexedDB keys');
  }
  if (typeof left === 'number' && !Number.isNaN(left) && typeof right === 'number' && !Number.isNaN(right)) {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === 'string' && typeof right === 'string') {
    return left < right ? -1 : left > right ? 1 : 0;
  }
  if (typeof left === 'number' && !Number.isNaN(left) && typeof right === 'string') return -1;
  if (typeof left === 'string' && typeof right === 'number' && !Number.isNaN(right)) return 1;
  throw new TypeError('IDs must be valid IndexedDB keys');
}

function sortedRows(rows, key, indexedDB, phase) {
  const valid = [];
  const issues = [];
  rows.forEach((row, recordIndex) => {
    const id = row?.[key];
    if (id == null) issues.push({ code: 'MISSING_ID', message: `Missing ${key} in ${phase}`, recordIndex });
    else {
      compareKeys(id, id, indexedDB);
      valid.push({ id, row, recordIndex });
    }
  });
  valid.sort((left, right) => compareKeys(left.id, right.id, indexedDB));
  const unique = [];
  for (const entry of valid) {
    if (unique.length && compareKeys(unique.at(-1).id, entry.id, indexedDB) === 0) {
      issues.push({
        code: 'DUPLICATE_ID',
        message: `Duplicate ${key}: ${String(entry.id)}`,
        recordIndex: entry.recordIndex
      });
    } else {
      unique.push(entry);
    }
  }
  return { rows: unique, issues };
}

export function compareIds(before, after, key = 'id', indexedDB = globalThis.indexedDB) {
  if (!Array.isArray(before) || !Array.isArray(after) || typeof key !== 'string') {
    throw new TypeError('before and after must be arrays and key must be a string');
  }
  const oldRows = sortedRows(before, key, indexedDB, 'before');
  const newRows = sortedRows(after, key, indexedDB, 'after');
  const issueOrder = { DUPLICATE_ID: 0, MISSING_ID: 1 };
  const issues = [...oldRows.issues, ...newRows.issues].sort((left, right) =>
    (issueOrder[left.code] ?? 2) - (issueOrder[right.code] ?? 2));
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < oldRows.rows.length && newIndex < newRows.rows.length) {
    const oldEntry = oldRows.rows[oldIndex];
    const newEntry = newRows.rows[newIndex];
    const order = compareKeys(oldEntry.id, newEntry.id, indexedDB);
    if (order === 0) { oldIndex++; newIndex++; }
    else if (order < 0) {
      issues.push({ code: 'REMOVED_ID', message: `ID removed: ${String(oldEntry.id)}`, recordIndex: oldEntry.recordIndex });
      oldIndex++;
    } else {
      issues.push({ code: 'ADDED_ID', message: `ID added: ${String(newEntry.id)}`, recordIndex: newEntry.recordIndex });
      newIndex++;
    }
  }
  for (; oldIndex < oldRows.rows.length; oldIndex++) {
    const entry = oldRows.rows[oldIndex];
    issues.push({ code: 'REMOVED_ID', message: `ID removed: ${String(entry.id)}`, recordIndex: entry.recordIndex });
  }
  for (; newIndex < newRows.rows.length; newIndex++) {
    const entry = newRows.rows[newIndex];
    issues.push({ code: 'ADDED_ID', message: `ID added: ${String(entry.id)}`, recordIndex: entry.recordIndex });
  }
  return issues;
}

export function deepEqual(left, right, seen = new WeakMap()) {
  if (Object.is(left, right)) return true;
  if (left == null || right == null || typeof left !== 'object' || typeof right !== 'object') return false;
  const known = seen.get(left);
  if (known) return known === right;
  seen.set(left, right);
  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime();
  }
  if (left instanceof RegExp || right instanceof RegExp) {
    return left instanceof RegExp && right instanceof RegExp && left.source === right.source && left.flags === right.flags;
  }
  // Blob contents cannot be compared synchronously.
  if (typeof Blob !== 'undefined' && (left instanceof Blob || right instanceof Blob)) return false;
  const isBinary = value => value instanceof ArrayBuffer || ArrayBuffer.isView(value);
  if (isBinary(left) || isBinary(right)) {
    if (!isBinary(left) || !isBinary(right) || left.constructor !== right.constructor) return false;
    const bytes = value => value instanceof ArrayBuffer
      ? new Uint8Array(value)
      : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    const leftBytes = bytes(left);
    const rightBytes = bytes(right);
    return leftBytes.length === rightBytes.length && leftBytes.every((value, index) => value === rightBytes[index]);
  }
  if (left instanceof Map || right instanceof Map) {
    if (!(left instanceof Map && right instanceof Map) || left.size !== right.size) return false;
    const a = [...left];
    const b = [...right];
    return a.every(([key, value], index) => deepEqual(key, b[index][0], seen) && deepEqual(value, b[index][1], seen));
  }
  if (left instanceof Set || right instanceof Set) {
    if (!(left instanceof Set && right instanceof Set) || left.size !== right.size) return false;
    const a = [...left];
    const b = [...right];
    return a.every((value, index) => deepEqual(value, b[index], seen));
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!(Array.isArray(left) && Array.isArray(right)) || left.length !== right.length) return false;
  } else {
    const isPlain = value => [null, Object.prototype].includes(Object.getPrototypeOf(value));
    if (!isPlain(left) || !isPlain(right)) return false;
  }
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return leftKeys.length === rightKeys.length && leftKeys.every((key, index) =>
    key === rightKeys[index] && deepEqual(left[key], right[key], seen));
}

function readPath(value, path) {
  return path.split('.').reduce((current, part) => current?.[part], value);
}

export function checkRequiredFields(rows, fields) {
  if (!Array.isArray(rows) || !Array.isArray(fields)) throw new TypeError('rows and fields must be arrays');
  const issues = [];
  rows.forEach((row, recordIndex) => {
    for (const field of fields) {
      if (typeof field !== 'string' || field.length === 0) throw new TypeError('field names must be non-empty strings');
      const value = readPath(row, field);
      if (value == null || (typeof value === 'string' && value.trim() === '')) {
        issues.push({ code: 'MISSING_FIELD', message: `Missing required field "${field}"`, path: field, recordIndex });
      }
    }
  });
  return issues;
}

export function checkUnique(rows, field) {
  if (!Array.isArray(rows) || typeof field !== 'string' || field.length === 0) {
    throw new TypeError('rows must be an array and field must be a non-empty string');
  }
  const issues = [];
  const seen = new Map();
  rows.forEach((row, recordIndex) => {
    const value = readPath(row, field);
    if (value == null || (typeof value === 'string' && value.trim() === '')) {
      issues.push({ code: 'MISSING_UNIQUE_VALUE', message: `Missing unique value "${field}"`, path: field, recordIndex });
    } else if (!['string', 'number', 'boolean', 'bigint'].includes(typeof value)) {
      throw new TypeError(`Unique field "${field}" must contain scalar values`);
    } else if (seen.has(value)) {
      issues.push({
        code: 'DUPLICATE_VALUE', message: `Duplicate "${field}" value: ${String(value)}`, path: field, recordIndex
      });
    } else seen.set(value, recordIndex);
  });
  return issues;
}

function findKeyIndex(keys, value, indexedDB, getKey = key => key) {
  let low = 0;
  let high = keys.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const order = compareKeys(getKey(keys[middle]), value, indexedDB);
    if (order === 0) return middle;
    if (order < 0) low = middle + 1;
    else high = middle - 1;
  }
  return -1;
}

export function checkReferences(rows, { field, targetIds, allowNull = false, indexedDB = globalThis.indexedDB } = {}) {
  if (!Array.isArray(rows) || typeof field !== 'string' || !field ||
      targetIds == null || typeof targetIds[Symbol.iterator] !== 'function' || typeof allowNull !== 'boolean') {
    throw new TypeError('rows, field and an iterable targetIds are required');
  }
  const targets = [...targetIds];
  for (const target of targets) compareKeys(target, target, indexedDB);
  targets.sort((left, right) => compareKeys(left, right, indexedDB));
  const issues = [];
  rows.forEach((row, recordIndex) => {
    const value = readPath(row, field);
    if (value == null || (typeof value === 'string' && value.trim() === '')) {
      if (!allowNull) {
        issues.push({ code: 'MISSING_REFERENCE', message: `Missing reference "${field}"`, path: field, recordIndex });
      }
    } else {
      compareKeys(value, value, indexedDB);
      if (findKeyIndex(targets, value, indexedDB) < 0) {
        issues.push({
          code: 'DANGLING_REFERENCE', message: `Reference "${field}" does not resolve`, path: field, recordIndex
        });
      }
    }
  });
  return issues;
}

export function compareFields(before, after, {
  key = 'id', fields = [], equals = deepEqual, indexedDB = globalThis.indexedDB
} = {}) {
  if (!Array.isArray(before) || !Array.isArray(after) || !Array.isArray(fields) ||
      typeof key !== 'string' || typeof equals !== 'function') {
    throw new TypeError('before, after, fields and a comparison key are required');
  }
  const oldRows = sortedRows(before, key, indexedDB, 'before').rows;
  const issues = [];
  after.forEach((row, recordIndex) => {
    const id = row?.[key];
    if (id == null) return;
    compareKeys(id, id, indexedDB);
    const index = findKeyIndex(oldRows, id, indexedDB, entry => entry.id);
    if (index < 0) return;
    const oldRow = oldRows[index].row;
    for (const field of fields) {
      if (typeof field !== 'string' || field.length === 0) throw new TypeError('field names must be non-empty strings');
      if (!equals(readPath(oldRow, field), readPath(row, field))) {
        issues.push({ code: 'FIELD_CHANGED', message: `Field "${field}" changed for ${key}`, path: field, recordIndex });
      }
    }
  });
  return issues;
}

export function compareSchemas(actual, expected) {
  const byName = (items, label) => {
    if (!Array.isArray(items) || items.some(item => typeof item?.name !== 'string')) {
      throw new TypeError(`${label} must be an array of named entries`);
    }
    const entries = new Map(items.map(item => [item.name, item]));
    if (entries.size !== items.length) throw new TypeError(`${label} contains duplicate names`);
    return entries;
  };
  if (!actual || !expected || !Number.isSafeInteger(actual.version) || !Number.isSafeInteger(expected.version)) {
    throw new TypeError('actual and expected database schemas are required');
  }
  const actualStores = byName(actual.stores, 'stores');
  const expectedStores = byName(expected.stores, 'stores');
  const issues = [];
  if (actual.version !== expected.version) {
    issues.push({
      code: 'SCHEMA_VERSION_MISMATCH', message: `Expected version ${expected.version}, found ${actual.version}`
    });
  }
  for (const [name, store] of expectedStores) {
    const found = actualStores.get(name);
    if (!found) { issues.push({ code: 'STORE_MISSING', message: `Missing store "${name}"`, path: name }); continue; }
    if (!deepEqual(found.keyPath, store.keyPath) || found.autoIncrement !== store.autoIncrement) {
      issues.push({ code: 'STORE_CHANGED', message: `Key path or auto increment differs for store "${name}"`, path: name });
    }
    const actualIndexes = byName(found.indexes, 'indexes');
    const expectedIndexes = byName(store.indexes, 'indexes');
    for (const [indexName, index] of expectedIndexes) {
      const foundIndex = actualIndexes.get(indexName);
      const path = `${name}.${indexName}`;
      if (!foundIndex) issues.push({ code: 'INDEX_MISSING', message: `Missing index "${path}"`, path });
      else if (!deepEqual(foundIndex.keyPath, index.keyPath) ||
          foundIndex.unique !== index.unique || foundIndex.multiEntry !== index.multiEntry) {
        issues.push({ code: 'INDEX_CHANGED', message: `Definition differs for index "${path}"`, path });
      }
    }
    for (const indexName of actualIndexes.keys()) {
      if (!expectedIndexes.has(indexName)) {
        const path = `${name}.${indexName}`;
        issues.push({ code: 'INDEX_UNEXPECTED', message: `Unexpected index "${path}"`, path });
      }
    }
  }
  for (const name of actualStores.keys()) {
    if (!expectedStores.has(name)) {
      issues.push({ code: 'STORE_UNEXPECTED', message: `Unexpected store "${name}"`, path: name });
    }
  }
  return issues;
}
