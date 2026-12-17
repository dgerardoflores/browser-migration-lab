function toCents(total) {
  const match = typeof total === 'string' && /^(\d+)\.(\d{2})$/.exec(total);
  if (!match) throw new Error('Invalid invoice total');
  const cents = Number(match[1]) * 100 + Number(match[2]);
  if (!Number.isSafeInteger(cents)) throw new Error('Invoice total is too large');
  return cents;
}

export function openInvoiceDatabase(indexedDB, name, version, { signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const request = indexedDB.open(name, version);
    let migrationError;
    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      try { request.transaction?.abort(); } catch {}
      reject(signal.reason);
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });

    request.onupgradeneeded = event => {
      const db = request.result;
      const transaction = request.transaction;
      if (cancelled) { transaction.abort(); return; }
      try {
        if (event.oldVersion < 1) db.createObjectStore('invoices', { keyPath: 'id' });
        const invoices = transaction.objectStore('invoices');
        if (event.oldVersion < 2 && event.newVersion >= 2) {
          const cursorRequest = invoices.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            try {
              const { total, paid, ...invoice } = cursor.value;
              cursor.update({ ...invoice, amountCents: toCents(total), status: paid ? 'paid' : 'open' });
              cursor.continue();
            } catch (error) {
              migrationError = error;
              transaction.abort();
            }
          };
        }
        if (event.oldVersion < 3 && event.newVersion >= 3) invoices.createIndex('byStatus', 'status');
      } catch (error) {
        migrationError = error;
        transaction.abort();
      }
    };
    request.onerror = () => { cleanup(); reject(migrationError ?? request.error); };
    request.onsuccess = () => {
      cleanup();
      const db = request.result;
      if (cancelled) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
