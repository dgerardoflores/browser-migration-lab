import Dexie from 'dexie';
import { compareFields, compareIds } from '../../src/index.js';

export let migrations;
export let PaniniDatabase;
export function setApplication(application) {
  ({ migrations, PaniniDatabase } = application);
}
export const fixtures = {
  matchResults: [{ uid: 'result-1', scenarioId: 'scenario-1', matchId: 'match-1' }],
  knockoutPicks: [{ uid: 'pick-1', scenarioId: 'scenario-1', slot: 'final' }],
  meta: [{ key: 'dbVersionHistory', value: [] }]
};
export function createDatabase(name, version) {
  if (version === 4) return new PaniniDatabase(name);
  const historical = new Dexie(name);
  for (const migration of migrations.filter(item => item.version <= version)) {
    historical.version(migration.version).stores(migration.stores);
  }
  return historical;
}
export function verifyCopies(before, after, { indexedDB }) {
  return [
    ...compareIds(fixtures.matchResults, after.predictions ?? [], 'uid', indexedDB),
    ...compareIds(fixtures.knockoutPicks, after.knockoutPredictions ?? [], 'uid', indexedDB),
    ...compareFields(fixtures.matchResults, after.predictions ?? [], {
      key: 'uid', fields: ['scenarioId', 'matchId'], indexedDB
    }),
    ...compareFields(fixtures.knockoutPicks, after.knockoutPredictions ?? [], {
      key: 'uid', fields: ['scenarioId', 'slot'], indexedDB
    })
  ];
}
