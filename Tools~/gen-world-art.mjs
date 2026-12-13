// Draws Lumera's own pixel art for the world objects no asset pack provides (crates, gates, pressure plates, levers,
// waypoint stones, gatherable herbs, Lumen Seeds, climbable vines), in the palette of the swamp tileset, as one sprite
// sheet: Assets/Art/Props/World/World.png (16 px = 1 tile, PPU 16). Deterministic: re-running gives the same bytes.
//   node Tools~/gen-world-art.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(path.resolve(root, '../PiaEngine/package.json'))('sharp');
const hex = (s, n) => crypto.createHash('md5').update(s).digest('hex').slice(0, n);

const C = {
  outline: '#1b1420',
  woodD: '#3a2418',
  wood: '#6b4429',
  woodL: '#8c5d36',
  woodH: '#b07a48',
  nail: '#c9b28a',
  stoneD: '#2e2a38',
  stone: '#4a4458',
  stoneL: '#6b6680',
  stoneH: '#8d89a3',
  iron: '#3d3a48',
  ironL: '#76728c',
  mossD: '#203320',
  moss: '#3f5f2c',
  mossL: '#6f8f3c',
  mossH: '#9fbf56',
  cyanD: '#1f6f8a',
  cyan: '#45c4dc',
  cyanL: '#a5f3ff',
  white: '#f4fbff',
  dim: '#5b6f82',
  dimL: '#7d93a6',
  goldD: '#a8621e',
  gold: '#f2c14e',
  goldL: '#ffe9a0',
  red: '#b4402c',
  redL: '#e0704a',
  bloomD: '#3b4fa0',
  bloom: '#7f9cff',
  bloomL: '#d0dcff',
};

/** A small RGBA canvas, (0, 0) = top-left. */
class Canvas {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h * 4);
  }
  set(x, y, color) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || !color) return;
    const n = parseInt(color.slice(1), 16);
    const i = (y * this.w + x) * 4;
    this.px[i] = n >> 16;
    this.px[i + 1] = (n >> 8) & 255;
    this.px[i + 2] = n & 255;
    this.px[i + 3] = 255;
  }
  rect(x, y, w, h, color) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, color);
  }
  line(x0, y0, x1, y1, color) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let k = 0; k <= n; k++) this.set(Math.round(x0 + ((x1 - x0) * k) / (n || 1)), Math.round(y0 + ((y1 - y0) * k) / (n || 1)), color);
  }
  /** Rows of characters through a legend ('.' / ' ' = transparent). */
  grid(x, y, rows, legend) {
    rows.forEach((row, j) => [...row].forEach((ch, i) => this.set(x + i, y + j, legend[ch])));
  }
}

// ------------------------------------------------------------------------------------------------ sprites

function crate(c, x, y) {
  c.rect(x, y, 16, 16, C.woodD);
  c.rect(x + 1, y + 1, 14, 14, C.wood);
  // planks
  for (const py of [5, 10]) c.rect(x + 2, y + py, 12, 1, C.woodD);
  for (const py of [2, 6, 11]) c.rect(x + 2, y + py, 12, 1, C.woodL);
  // frame
  c.rect(x + 1, y + 1, 14, 1, C.woodH);
  c.rect(x + 1, y + 1, 1, 14, C.woodL);
  c.rect(x + 1, y + 14, 14, 1, C.woodD);
  c.rect(x + 14, y + 1, 1, 14, C.woodD);
  // brace
  c.line(x + 2, y + 13, x + 13, y + 2, C.woodH);
  c.line(x + 3, y + 13, x + 13, y + 3, C.woodD);
  for (const [nx, ny] of [[2, 2], [13, 2], [2, 13], [13, 13]]) c.set(x + nx, y + ny, C.nail);
}

function gate(c, x, y) {
  // iron bars on a dark back, a cross band; tiles stack vertically
  for (const bx of [1, 6, 11]) {
    c.rect(x + bx, y, 4, 16, C.iron);
    c.rect(x + bx, y, 1, 16, C.ironL);
    c.rect(x + bx + 3, y, 1, 16, C.outline);
  }
  c.rect(x, y + 6, 16, 3, C.iron);
  c.rect(x, y + 6, 16, 1, C.ironL);
  c.rect(x, y + 8, 16, 1, C.outline);
  for (const rx of [3, 8, 13]) c.set(x + rx, y + 7, C.cyan);
}

function plate(c, x, y, down) {
  const top = down ? 14 : 12;
  c.rect(x + 1, y + top, 14, 16 - top, C.stone);
  c.rect(x + 1, y + top, 14, 1, C.stoneH);
  c.rect(x + 1, y + 15, 14, 1, C.stoneD);
  c.set(x + 1, y + top, C.stoneL);
  c.set(x + 14, y + top, C.stoneL);
  // rune: dim when up, glowing when down
  const rune = down ? C.cyanL : C.dim;
  c.rect(x + 6, y + top + 1, 4, 1, rune);
  if (!down) c.rect(x + 7, y + top + 2, 2, 1, C.dimL);
  else {
    c.set(x + 5, y + 15, C.cyan);
    c.set(x + 10, y + 15, C.cyan);
  }
}

function lever(c, x, y, on) {
  // base
  c.rect(x + 3, y + 12, 10, 4, C.stone);
  c.rect(x + 3, y + 12, 10, 1, C.stoneH);
  c.rect(x + 3, y + 15, 10, 1, C.stoneD);
  c.set(x + 8, y + 13, on ? C.cyan : C.dim);
  // stick from the pivot (7, 12) to the knob
  const kx = on ? 12 : 3, ky = 3;
  c.line(x + 7, y + 12, x + kx, y + ky + 1, C.woodL);
  c.line(x + 8, y + 12, x + kx + 1, y + ky + 1, C.woodD);
  c.rect(x + kx - 1, y + ky - 1, 3, 3, on ? C.gold : C.red);
  c.set(x + kx - 1, y + ky - 1, on ? C.goldL : C.redL);
}

function waypoint(c, x, y, attuned) {
  // 16 x 32: an obelisk with a floating crystal
  const leg = { s: C.stone, l: C.stoneL, h: C.stoneH, d: C.stoneD, m: C.moss, n: C.mossL, o: C.outline };
  c.grid(x, y + 10, [
    '......hlld......',
    '......hlsd......',
    '.....hlssd......',
    '.....hlssd......',
    '.....hlssdd.....',
    '.....hlsssd.....',
    '.....hlsssd.....',
    '.....hlsssd.....',
    '....nhlsssd.....',
    '....mhlsssdd....',
    '....hlssssdd....',
    '....hlssssdd....',
    '...nhlssssddm...',
    '..hhhllsssddddd.',
    '.hlllssssssddddo',
    '.hlssssssssdddd.',
    '..sddddddddddd..',
    '....mn....nm....',
    '................',
    '................',
    '................',
    '................',
  ].slice(0, 18), leg);
  // runes on the column
  const rune = attuned ? C.cyan : C.dim;
  c.set(x + 7, y + 14, rune);
  c.set(x + 8, y + 16, rune);
  c.set(x + 7, y + 18, rune);
  c.set(x + 8, y + 20, rune);
  // the crystal (rows 1..8)
  const k = attuned ? { a: C.cyanD, b: C.cyan, c: C.cyanL, w: C.white } : { a: C.stoneD, b: C.dim, c: C.dimL, w: C.dimL };
  c.grid(x, y + 1, [
    '.......w........',
    '......cbb.......',
    '.....cbbba......',
    '....cwbbbaa.....',
    '.....cbbba......',
    '......cba.......',
    '.......a........',
  ], { a: k.a, b: k.b, c: k.c, w: k.w });
  if (attuned) for (const [sx, sy] of [[3, 2], [12, 5], [4, 8], [11, 1]]) c.set(x + sx, y + sy, C.cyanL);
}

function herb(c, x, y) {
  // Moonbloom: two stems with glowing bells
  c.grid(x, y, [
    '................',
    '................',
    '................',
    '....wb..........',
    '...bLb.....wb...',
    '...dbd....bLb...',
    '....g.....dbd...',
    '....g......g....',
    '....gl.....g....',
    '...lg.....lg....',
    '....g.lw..g.....',
    '....gg.bb.g.....',
    '.....g.d.gg.....',
    '..l..g.g.g..l...',
    '..gl.ggggg.lg...',
    '...gggg.gggg....',
  ], { g: C.moss, l: C.mossL, d: C.bloomD, b: C.bloom, L: C.bloomL, w: C.white });
}

function seed(c, x, y) {
  c.grid(x, y, [
    '................',
    '.......y........',
    '................',
    '......dGd.......',
    '.....dgGGd......',
    '....dgGYGgd..y..',
    '....gGYWYGg.....',
    '...dgGYWYGgd....',
    '...dgGGYGGgd....',
    '...dggGGGggd....',
    '....dggGggd.....',
    '.y...ddgdd......',
    '.......d........',
    '................',
    '................',
    '................',
  ], { d: C.goldD, g: C.gold, G: C.gold, Y: C.goldL, W: C.white, y: C.goldL });
}

function vine(c, x, y) {
  // tiles stack vertically: the stem leaves the bottom where it enters the top (column 7)
  c.grid(x, y, [
    '.......dg.......',
    '......dgl.......',
    '.....lgg.d......',
    '....lyg..gd.....',
    '.....dg.lgd.....',
    '......dgg.......',
    '.......ggd......',
    '.......dgll.....',
    '......ggd.ly....',
    '.....gld..d.....',
    '....lyg.dg......',
    '.....dggg.......',
    '.......dg.......',
    '.......gld......',
    '......dgg.ly....',
    '.......dg..d....',
  ], { d: C.mossD, g: C.moss, l: C.mossL, y: C.mossH });
}

// ------------------------------------------------------------------------------------------------ sheet

// name, x, y, w, h (pixels in the sheet, top-left origin), draw, pivot
const SPRITES = [
  ['World_Crate', 0, 0, 16, 16, crate, { x: 0.5, y: 0 }],
  ['World_Gate', 16, 0, 16, 16, gate, { x: 0.5, y: 0.5 }],
  ['World_PlateUp', 32, 0, 16, 16, (c, x, y) => plate(c, x, y, false), { x: 0.5, y: 0 }],
  ['World_PlateDown', 48, 0, 16, 16, (c, x, y) => plate(c, x, y, true), { x: 0.5, y: 0 }],
  ['World_LeverOff', 64, 0, 16, 16, (c, x, y) => lever(c, x, y, false), { x: 0.5, y: 0 }],
  ['World_LeverOn', 80, 0, 16, 16, (c, x, y) => lever(c, x, y, true), { x: 0.5, y: 0 }],
  ['World_Herb', 96, 0, 16, 16, herb, { x: 0.5, y: 0 }],
  ['World_Seed', 112, 0, 16, 16, seed, { x: 0.5, y: 0.25 }],
  ['World_Vine', 0, 16, 16, 16, vine, { x: 0.5, y: 0.5 }],
  ['World_Waypoint', 16, 16, 16, 32, (c, x, y) => waypoint(c, x, y, false), { x: 0.5, y: 0 }],
  ['World_WaypointLit', 32, 16, 16, 32, (c, x, y) => waypoint(c, x, y, true), { x: 0.5, y: 0 }],
];

const W = 128, H = 48;
const canvas = new Canvas(W, H);
for (const [, x, y, , , draw] of SPRITES) draw(canvas, x, y);

const dir = 'Assets/Art/Props/World', rel = `${dir}/World.png`;
fs.mkdirSync(path.join(root, dir), { recursive: true });
await sharp(Buffer.from(canvas.px), { raw: { width: W, height: H, channels: 4 } }).png().toFile(path.join(root, rel));
const sprites = SPRITES.map(([name, x, y, w, h, , pivot]) => ({ id: hex(`sprite:${name}`, 12), name, x, y: H - y - h, width: w, height: h, pivot }));
const meta = {
  guid: hex(`lumera:${rel}`, 32),
  importer: { filterMode: 'Point', pixelsPerUnit: 16, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: { x: 0.5, y: 0.5 }, sprites },
};
fs.writeFileSync(path.join(root, `${rel}.meta`), JSON.stringify(meta, null, 2) + '\n');
console.log(`${rel}: ${SPRITES.length} sprites (guid ${meta.guid})`);
