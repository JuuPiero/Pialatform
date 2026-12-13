// Shared helpers of the Node tests: a tiny assertion runner and the content loaded from Assets/Data.
import fs from 'node:fs';
import path from 'node:path';
import { ContentDB } from '../Assets/Scripts/Sim/content/ContentDB';

export const ROOT = process.env.LUMERA_ROOT ?? process.cwd();

let failures = 0;

export function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (e) {
    failures++;
    console.log(`  ✖ ${name}\n    ${(e as Error).stack ?? e}`);
  }
}

export function done(): void {
  if (failures) process.exitCode = 1;
}

export function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

export function near(a: number, b: number, eps: number, msg: string): void {
  if (Math.abs(a - b) > eps) throw new Error(`${msg}: ${a} not within ${eps} of ${b}`);
}

/** Every JSON file under Assets/Data. */
export function dataFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) out.push(p);
    }
  };
  walk(path.join(ROOT, 'Assets/Data'));
  return out.sort();
}

/** The game's content, loaded and validated like the game does. */
export function loadContent(extra: unknown[] = []): ContentDB {
  const db = new ContentDB();
  for (const f of dataFiles()) db.add(JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')), path.relative(ROOT, f));
  // test rooms use region 'test'
  db.add({ kind: 'region', id: 'test', name: 'Test', music: '', ambience: '' }, 'extra[region]');
  extra.forEach((json, i) => db.add(json, `extra[${i}]`));
  return db.finish();
}

/** One JSON file of Assets/Data (path relative to it). */
export function readData(rel: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'Assets/Data', rel), 'utf8').replace(/^﻿/, ''));
}
