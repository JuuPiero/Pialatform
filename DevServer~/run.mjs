// Bundles DevServer~/server.ts with esbuild (from the engine checkout next to this project) and runs it.
// node DevServer~/run.mjs [--port 5190]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engine = path.resolve(root, '../PiaEngine');
const esbuild = createRequire(path.join(engine, 'package.json'))('esbuild');
const outDir = path.join(process.env.TEMP || process.env.TMP || path.join(root, 'DevServer~'), 'lumera-devserver');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'server.mjs');
await esbuild.build({
  entryPoints: [path.join(root, 'DevServer~/server.ts')],
  outfile: out,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: 'inline',
  nodePaths: [path.join(engine, 'node_modules')],
  external: ['bufferutil', 'utf-8-validate'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'error',
});
const child = spawn(process.execPath, ['--enable-source-maps', out, ...process.argv.slice(2)], { stdio: 'inherit', env: { ...process.env, LUMERA_ROOT: root } });
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
