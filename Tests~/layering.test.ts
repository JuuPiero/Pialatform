// Docs/Architecture.md rule 1: Sim/** imports nothing but Sim/** (no engine, no packages, no Game/).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, assert, done, test } from './harness';

console.log('layering');

const simDir = path.join(ROOT, 'Assets/Scripts/Sim');

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
}

test('Sim imports only Sim', () => {
  const bad: string[] = [];
  for (const f of files(simDir)) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?:import|export)[^'"]*from\s+['"]([^'"]+)['"]/g)) {
      const spec = m[1];
      const ok = spec.startsWith('.') && path.resolve(path.dirname(f), spec).startsWith(simDir);
      if (!ok) bad.push(`${path.relative(ROOT, f)} → ${spec}`);
    }
  }
  assert(bad.length === 0, `forbidden imports:\n    ${bad.join('\n    ')}`);
});

test('Sim never uses Math.random / Date.now / performance.now', () => {
  const code = (f: string): string => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, "");
  const bad = files(simDir).filter((f) => /Math\.random|Date\.now|performance\.now/.test(code(f)));
  assert(bad.length === 0, `non-deterministic calls in ${bad.map((f) => path.relative(ROOT, f)).join(', ')}`);
});

done();
