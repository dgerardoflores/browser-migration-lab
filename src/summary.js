import { readPage } from './database.js';
import { checkRequiredFields } from './compare.js';
import { createFingerprint } from './fingerprint.js';

function validPaths(paths) {
  return Array.isArray(paths) && paths.every(field => typeof field === 'string' && field &&
    !field.split('.').some(part => !part)) && new Set(paths).size === paths.length;
}

export async function readSummary(db, store, {
  sum = [], required = [], fingerprint = false, pageSize = 500, keyRange = globalThis.IDBKeyRange, signal
} = {}) {
  if (!validPaths(sum) || !validPaths(required) ||
      (fingerprint !== false && fingerprint !== true && !validPaths(fingerprint))) {
    throw new TypeError('sum, required and fingerprint fields must be unique, non-empty paths');
  }
  const sums = Object.fromEntries(sum.map(field => [field, 0]));
  const hash = fingerprint === false ? null : createFingerprint(fingerprint === true ? undefined : fingerprint);
  const issues = [];
  let issueCount = 0;
  let count = 0;
  let afterKey;
  do {
    const page = await readPage(db, store, { afterKey, limit: pageSize, keyRange, signal, includeKeys: Boolean(hash) });
    if (required.length) {
      const found = checkRequiredFields(page.rows, required);
      issueCount += found.length;
      for (const issue of found) {
        if (issues.length < 100) issues.push({ ...issue, recordIndex: count + issue.recordIndex });
      }
    }
    count += page.rows.length;
    for (const row of page.rows) {
      for (const field of sum) {
        const value = field.split('.').reduce((item, part) => item?.[part], row);
        if (!Number.isFinite(value) || !Number.isFinite(sums[field] + value)) {
          throw new TypeError(`Field "${field}" must contain finite numbers`);
        }
        sums[field] += value;
      }
    }
    if (hash) await hash.update(page.keys, page.rows);
    if (!page.hasMore) {
      if (issueCount > issues.length) {
        issues.push({ code: 'ISSUES_TRUNCATED', message: `${issueCount - issues.length} additional missing fields` });
      }
      return { count, sums, ...(hash ? { fingerprint: hash.value() } : {}), ...(required.length ? { issues } : {}) };
    }
    afterKey = page.nextKey;
  } while (true);
}
