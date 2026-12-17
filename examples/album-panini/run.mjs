import 'fake-indexeddb/auto';
import { mkdtemp, readFile, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as nodeModule from 'node:module';
import { setApplication } from './shared.js';
import { runSuite } from './suite.js';
import { runBaseline } from './baseline.js';

const checkout = process.argv[2];
if (!checkout) throw new Error('Pass the path to the pinned AlbumPanini checkout');
const temporary = await mkdtemp(join(tmpdir(), 'migration-lab-panini-'));
try {
  const modules = fileURLToPath(new URL('../../node_modules', import.meta.url));
  await symlink(modules, join(temporary, 'node_modules'), 'dir');
  for (const file of ['migrations', 'database']) {
    const source = await readFile(join(resolve(checkout), 'src', 'db', `${file}.ts`), 'utf8');
    if (!nodeModule.stripTypeScriptTypes) throw new Error('This example requires Node.js 22.13 or newer');
    const output = nodeModule.stripTypeScriptTypes(source, { mode: 'strip' })
      .replaceAll("'./migrations'", "'./migrations.mjs'");
    await writeFile(join(temporary, `${file}.mjs`), output);
  }
  const { migrations } = await import(pathToFileURL(join(temporary, 'migrations.mjs')));
  const { PaniniDatabase } = await import(pathToFileURL(join(temporary, 'database.mjs')));
  setApplication({ migrations, PaniniDatabase });
  const baseline = await runBaseline();
  const report = await runSuite();
  if (!baseline.passed) throw new Error(`Baseline failed: ${JSON.stringify(baseline.issues)}`);
  console.log(JSON.stringify({ passed: report.passed, issues: report.issues, schemaIssues: report.schemaIssues }, null, 2));
  if (!report.passed) process.exitCode = 1;
} finally {
  await rm(temporary, { recursive: true, force: true });
}
