export function dexieAdapter(create) {
  if (typeof create !== 'function') throw new TypeError('create must be a function');
  return {
    versionScale: 10,
    async open(name, version, context) {
      const database = await create(name, version, context);
      try {
        await database.open();
        return { db: database.backendDB(), close: () => database.close() };
      } catch (error) {
        database.close();
        throw error;
      }
    }
  };
}
