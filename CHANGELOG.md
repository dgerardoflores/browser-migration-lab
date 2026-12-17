# Changelog

## 0.2.1

- Standardize the bilingual README and use pnpm for development and CI.

## 0.2.0

- Add migration suites, Dexie and idb adapters, and Playwright tab helpers.
- Validate required fields even when preservation is disabled.
- Compare paginated record fingerprints with SHA-256 and detect empty baselines.
- Compare upgraded schemas with a fresh target database by default in suites.
- Include integration guides and an external application example in the package.

### Breaking changes

The low-level `runMigration` now requires `expectedSchema` or `verifySchema`. Use `schemaCheck: 'version-only'` to retain version-only checks. Suites reject empty baselines unless `allowEmpty: true` is set. Suite schema checks may open a fresh target database and run its populate hooks.
