import { createMigrationSuite } from '../../src/index.js';
import { dexieAdapter } from '../../src/adapters/dexie.js';
import { createDatabase, fixtures, verifyCopies } from './shared.js';

export function runSuite() {
  return createMigrationSuite({
    adapter: dexieAdapter(createDatabase),
    fixtures: () => fixtures,
    stores: [
      { name: 'matchResults', key: 'uid' },
      { name: 'knockoutPicks', key: 'uid' },
      { name: 'predictions', optional: true, preserve: false },
      { name: 'knockoutPredictions', optional: true, preserve: false }
    ],
    verify: verifyCopies
  }).run({ fromVersion: 2, toVersion: 4 });
}
