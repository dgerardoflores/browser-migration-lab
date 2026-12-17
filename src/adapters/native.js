export function nativeAdapter(open) {
  if (typeof open !== 'function') throw new TypeError('open must be a function');
  return {
    versionScale: 1,
    async open(name, version, context) {
      const db = await open(name, version, context);
      return { db, close: () => db.close() };
    }
  };
}
