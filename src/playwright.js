import { randomUUID } from 'node:crypto';

export async function withMigrationTabs({ context, url }, run) {
  if (!context || !url || typeof run !== 'function') throw new TypeError('context, url and run are required');
  const pages = [];
  try {
    const first = await context.newPage();
    pages.push(first);
    const second = await context.newPage();
    pages.push(second);
    await Promise.all(pages.map(page => page.goto(url)));
    if (new URL(first.url()).origin !== new URL(second.url()).origin) {
      throw new Error('Migration tabs must share an origin');
    }
    return await run({ first, second });
  } finally {
    await Promise.allSettled(pages.map(page => page.close()));
  }
}

export async function holdDatabase(page, { name, version, timeoutMs = 5000 }) {
  const token = `migration-lab-${randomUUID()}`;
  await page.evaluate(({ name, version, token, timeoutMs }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    let settled = false;
    const timer = setTimeout(() => { settled = true; reject(new Error('Opening held database timed out')); }, timeoutMs);
    const fail = error => { settled = true; clearTimeout(timer); reject(error); };
    request.onupgradeneeded = () => request.transaction.abort();
    request.onerror = () => fail(request.error ?? new Error('Could not open held database'));
    request.onsuccess = () => {
      const db = request.result;
      if (settled) { db.close(); return; }
      clearTimeout(timer);
      settled = true;
      const state = { db, change: null };
      db.onversionchange = event => { state.change = { oldVersion: event.oldVersion, newVersion: event.newVersion }; };
      window[token] = state;
      resolve();
    };
  }), { name, version, token, timeoutMs });

  return {
    async waitForVersionChange() {
      await page.waitForFunction(token => Boolean(window[token]?.change), token, { timeout: timeoutMs });
      return page.evaluate(token => window[token].change, token);
    },
    async release() {
      if (page.isClosed()) return;
      await page.evaluate(token => {
        window[token]?.db.close();
        delete window[token];
      }, token);
    }
  };
}

export async function checkBlockedUpgrade({ context, url, fromVersion = 1, toVersion = 2, timeoutMs = 5000, prepare } = {}) {
  if (!Number.isSafeInteger(fromVersion) || fromVersion < 1 || !Number.isSafeInteger(toVersion) ||
      toVersion <= fromVersion || !Number.isFinite(timeoutMs) || timeoutMs <= 0 ||
      (prepare !== undefined && typeof prepare !== 'function')) throw new TypeError('Invalid upgrade options');
  const name = `migration-lab-tabs-${randomUUID()}`;
  return withMigrationTabs({ context, url }, async ({ first, second }) => {
    let held;
    try {
      if (prepare) await prepare({ page: first, name, version: fromVersion });
      else {
        await first.evaluate(({ name, version }) => new Promise((resolve, reject) => {
          const request = indexedDB.open(name, version);
          request.onerror = () => reject(request.error);
          request.onsuccess = () => { request.result.close(); resolve(); };
        }), { name, version: fromVersion });
      }
      held = await holdDatabase(first, { name, version: fromVersion, timeoutMs });
      await second.evaluate(({ name, version }) => {
        const state = { blocked: false, version: null, error: null };
        window[name] = state;
        const request = indexedDB.open(name, version);
        request.onblocked = () => { state.blocked = true; };
        request.onerror = () => { state.error = request.error?.message ?? 'Upgrade failed'; };
        request.onsuccess = () => { state.version = request.result.version; request.result.close(); };
      }, { name, version: toVersion });
      const change = await held.waitForVersionChange();
      await second.waitForFunction(name => window[name]?.blocked || window[name]?.error, name, { timeout: timeoutMs });
      const blocked = await second.evaluate(name => window[name], name);
      if (blocked.error) throw new Error(blocked.error);
      await held.release();
      await second.waitForFunction(name => window[name]?.version || window[name]?.error, name, { timeout: timeoutMs });
      const result = await second.evaluate(name => window[name], name);
      if (result.error) throw new Error(result.error);
      return { blocked: blocked.blocked, change, version: result.version };
    } finally {
      await held?.release();
      await first.evaluate(({ name, timeoutMs }) => new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        const timer = setTimeout(() => reject(new Error('Tab database cleanup timed out')), timeoutMs);
        request.onsuccess = () => { clearTimeout(timer); resolve(); };
        request.onerror = () => { clearTimeout(timer); reject(request.error); };
      }), { name, timeoutMs });
    }
  });
}
