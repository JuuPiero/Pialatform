// Content files: valid, cross-referenced, rooms well-formed.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { Room } from '../Assets/Scripts/Sim/world/Room';
import { assert, done, loadContent, test } from './harness';

console.log('content');

const db = loadContent();

test('rooms are rectangles closed by walls except at exits', () => {
  for (const def of db.rooms.values()) {
    const w = def.rows[0].length;
    def.rows.forEach((r, i) => assert(r.length === w, `${def.id}: row ${i} is ${r.length} wide, expected ${w}`));
    const open = (ch: string): boolean => ch !== '#' && !(ch >= '1' && ch <= '9');
    const last = def.rows.length - 1;
    for (let x = 0; x < w; x++) {
      assert(!open(def.rows[0][x]), `${def.id}: top border open at column ${x}`);
      assert(!open(def.rows[last][x]), `${def.id}: bottom border open at column ${x}`);
    }
    def.rows.forEach((r, y) => assert(!open(r[0]) && !open(r[w - 1]), `${def.id}: side border open at row ${y}`));
  }
});

test('exits come in pairs (A → B and B → A)', () => {
  for (const def of db.rooms.values()) {
    for (const [key, to] of Object.entries(def.exits)) {
      const back = db.room(to.room).exits[to.exit];
      assert(back && back.room === def.id && back.exit === key, `${def.id} exit ${key} → ${to.room}:${to.exit} has no way back`);
    }
  }
});

test('spawn markers stand on ground', () => {
  for (const def of db.rooms.values()) {
    const room = new Room(def);
    for (const m of [...room.enemies, room.start, room.shrine]) {
      if (!m) continue;
      const below = room.grid.get(Math.floor(m.x), m.y - 1);
      assert(below === 1 || below === 2, `${def.id}: marker at (${m.x}, ${m.y}) floats`);
    }
  }
});

test('tutorial hints: inside their rooms, known inputs, unique ids', () => {
  let n = 0;
  for (const def of db.rooms.values()) n += def.hints?.length ?? 0;
  assert(n >= 10, `region 1 has its hints (${n})`);
  const room = (hints: unknown) => ({ kind: 'room', id: 'test.hints', name: 'T', region: 'test', tileset: '', rows: ['####', '#P.#', '####'], spawns: {}, exits: {}, hints });
  const problems = (hints: unknown): string => {
    try {
      loadContent([room(hints)]);
      return '';
    } catch (e) {
      return String((e as Error).message);
    }
  };
  assert(problems([{ id: 'ok', x: [1, 2], text: 'Press {Jump}.' }]) === '', 'a valid hint passes');
  assert(problems([{ id: 'a', x: [1, 9], text: 'x' }]).includes('columns inside the room'), 'columns past the room are refused');
  assert(problems([{ id: 'b', x: [1, 2], text: 'Press {Fly}' }]).includes("unknown input '{Fly}'"), 'unknown inputs are refused');
  assert(problems([{ id: 'gate.move', x: [1, 2], text: 'x' }]).includes('used twice'), 'ids are unique across rooms');
});

test('every shown string has a translation that keeps its tokens', () => {
  // locale.mjs --check extracts the strings again (content, scenes, code) and fails on any without a translation
  let out = '';
  try {
    execFileSync(process.execPath, ['Tools~/locale.mjs', '--check'], { encoding: 'utf8' });
  } catch (e) {
    out = String((e as { stdout?: string }).stdout ?? e);
  }
  assert(out === '', `untranslated strings:\n${out}`);
  const tokens = (s: string): string => (s.match(/\{[^}]*\}|<[^>]*>/g) ?? []).sort().join(' ');
  const table = JSON.parse(fs.readFileSync('Assets/Locale/vi.json', 'utf8').replace(/^\uFEFF/, '')) as { entries: { en: string; text: string }[] };
  for (const e of table.entries) assert(tokens(e.en) === tokens(e.text), `vi: tokens differ in ${JSON.stringify(e.en)} → ${JSON.stringify(e.text)}`);
});

done();
