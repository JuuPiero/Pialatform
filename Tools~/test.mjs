// Runs the Node tests of the game: node Tools~/test.mjs [filter]
// Each Tests~/*.test.ts is bundled with esbuild (from the engine checkout next to this project) and run in its own
// Node process. Exit code 1 if any test file fails.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engine = path.resolve(root, '../PiaEngine');
const esbuild = createRequire(path.join(engine, 'package.json'))('esbuild');
const filter = process.argv[2] ?? '';
const testsDir = path.join(root, 'Tests~');
const outDir = path.join(process.env.TEMP || process.env.TMP || testsDir, 'lumera-tests');
fs.mkdirSync(outDir, { recursive: true });

let failed = 0;
for (const name of fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.ts') && f.includes(filter)).sort()) {
  const out = path.join(outDir, name.replace(/\.ts$/, '.mjs'));
  await esbuild.build({
    entryPoints: [path.join(testsDir, name)],
    outfile: out,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    keepNames: true,
    sourcemap: 'inline',
    logLevel: 'error',
  });
  const r = spawnSync(process.execPath, ['--enable-source-maps', out], { stdio: 'inherit', env: { ...process.env, LUMERA_ROOT: root } });
  if (r.status !== 0) {
    failed++;
    console.log(`✖ ${name} failed`);
  }
}
console.log(failed ? `\n${failed} test file(s) failed` : '\nall tests passed');
process.exit(failed ? 1 : 0);
