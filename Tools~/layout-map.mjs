// Places every room on its region's map (RoomDef.map = [x, y] of its bottom-left corner, tiles, y up) so that
// connected exits touch: rooms are placed through their exit pairs (breadth-first from the region's first room),
// then the map is shifted so its lowest / leftmost room edge is at 0. Rooms reached from two sides must agree, else
// the tool reports the conflict. Rewrites Assets/Data/rooms/*.json in place.
//   node "Tools~/layout-map.mjs"
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'Assets/Data/rooms');
const rooms = new Map();
for (const f of readdirSync(DIR).filter((f) => f.endsWith('.json')).sort()) {
  const file = join(DIR, f);
  const def = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
  rooms.set(def.id, { def, file });
}

/** Cells of exit `key` (x, y with y up) and the side of the room they are on. */
function exitOf(def, key) {
  const H = def.rows.length, W = def.rows[0].length;
  const cells = [];
  def.rows.forEach((row, r) => {
    for (let x = 0; x < row.length; x++) if (row[x] === key) cells.push([x, H - 1 - r]);
  });
  if (!cells.length) throw new Error(`${def.id}: no exit '${key}'`);
  const [x, y] = cells[0];
  const side = x === 0 ? 'left' : x === W - 1 ? 'right' : y === H - 1 ? 'top' : 'bottom';
  const minX = Math.min(...cells.map((c) => c[0])), minY = Math.min(...cells.map((c) => c[1]));
  return { side, x: minX, y: minY };
}

const STEP = { left: [-1, 0], right: [1, 0], top: [0, 1], bottom: [0, -1] };
const placed = new Map();
const problems = [];
const byRegion = new Map();
for (const r of rooms.values()) {
  if (!byRegion.has(r.def.region)) byRegion.set(r.def.region, []);
  byRegion.get(r.def.region).push(r.def.id);
}
for (const [region, ids] of byRegion) {
  const origin = ids[0];
  placed.set(origin, [0, 0]);
  const queue = [origin];
  while (queue.length) {
    const id = queue.shift();
    const a = rooms.get(id).def;
    const [ax, ay] = placed.get(id);
    for (const [key, exit] of Object.entries(a.exits ?? {})) {
      const b = rooms.get(exit.room)?.def;
      if (!b || b.region !== region) continue; // another region's map
      const ea = exitOf(a, key), eb = exitOf(b, exit.exit);
      const [dx, dy] = STEP[ea.side];
      // the cell beyond A's exit is B's exit cell
      const bx = ax + ea.x + dx - eb.x, by = ay + ea.y + dy - eb.y;
      const prev = placed.get(b.id);
      if (prev) {
        if (prev[0] !== bx || prev[1] !== by) problems.push(`${a.id} → ${b.id}: at (${prev}) but its exit wants (${bx}, ${by})`);
        continue;
      }
      placed.set(b.id, [bx, by]);
      queue.push(b.id);
    }
  }
  for (const id of ids) if (!placed.has(id)) problems.push(`${id}: not connected to ${origin} inside region ${region}`);
  // the region's map starts at (0, 0): its lowest / leftmost room
  const pos = ids.filter((id) => placed.has(id)).map((id) => placed.get(id));
  const minX = Math.min(...pos.map((p) => p[0])), minY = Math.min(...pos.map((p) => p[1]));
  for (const p of pos) {
    p[0] -= minX;
    p[1] -= minY;
  }
}

for (const [id, pos] of placed) {
  const r = rooms.get(id);
  r.def.map = pos;
  writeFileSync(r.file, JSON.stringify(r.def, null, 2) + '\n');
  console.log(`${id.padEnd(20)} ${pos.join(', ')}`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
