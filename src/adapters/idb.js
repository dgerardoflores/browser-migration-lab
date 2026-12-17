export function idbAdapter(open, unwrap) {
  if (typeof open !== 'function' || typeof unwrap !== 'function') {
    throw new TypeError('open and unwrap must be functions');
  }
  return {
    versionScale: 1,
    async open(name, version, context) {
      const database = await open(name, version, context);
      try {
        return { db: unwrap(database), close: () => database.close() };
      } catch (error) {
        database.close();
        throw error;
      }
    }
  };
}
