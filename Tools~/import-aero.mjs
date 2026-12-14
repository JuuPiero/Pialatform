// Imports / draws the art of Aero, the Volt spellblade (Docs/GameDesign.md §2, §3.8):
//   - the character from "Heroes99 free" (the prototype's Assets/Sprites/Heroes99_free): its 800×280 sheet of
//     100×40 cells, cropped to 64×40 frames around the feet, + a Death strip drawn here from a Hurt frame (the pack
//     has none) → Assets/Art/Characters/Aero/Aero.png + clips named by the game's convention (state / move names);
//   - its first portrait (48 px, scaled ×2 like the other 96 px portraits) → Assets/Art/UI/Portraits/aero.png;
//   - Lumera's own Volt art: the spark of the third cut, the Thunderfall storm column, the outro burst
//     (Assets/Art/Projectiles/*) and the Prism Edge icon (Assets/Art/UI/Icons/blade.prism.png).
// Deterministic and safe to re-run (GUIDs / sprite ids derive from paths / names).
//
//   node Tools~/import-aero.mjs [heroes99Dir]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const sharp = require(path.join(root, '../PiaEngine/node_modules/sharp'));
const src = process.argv[2] ?? 'D:/sanbox/2D-Action-platformer/Assets/Sprites/Heroes99_free';

const hex = (s, n) => crypto.createHash('md5').update(s).digest('hex').slice(0, n);
const guidOf = (rel) => hex(`lumera:${rel}`, 32);
const spriteId = (name) => hex(`sprite:${name}`, 12);
const writeJson = (rel, v) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};
const writeMeta = (rel, importer) => writeJson(`${rel}.meta`, { guid: guidOf(rel), importer });

/** An RGBA image in memory (top-left origin). */
class Img {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.d = Buffer.alloc(w * h * 4);
  }
  static async load(file) {
    const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const img = new Img(info.width, info.height);
    data.copy(img.d);
    return img;
  }
  get(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return [0, 0, 0, 0];
    const i = (y * this.w + x) * 4;
    return [this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3]];
  }
  set(x, y, r, g, b, a = 255) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.d[i] = r; this.d[i + 1] = g; this.d[i + 2] = b; this.d[i + 3] = a;
  }
  /** Alpha-blends a color over a pixel. */
  blend(x, y, r, g, b, a) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    a = Math.min(1, a);
    const i = (y * this.w + x) * 4, sa = this.d[i + 3] / 255, na = a + sa * (1 - a);
    for (const [k, v] of [[0, r], [1, g], [2, b]]) this.d[i + k] = Math.round((v * a + this.d[i + k] * sa * (1 - a)) / Math.max(na, 1e-6));
    this.d[i + 3] = Math.round(na * 255);
  }
  /** Copies a w×h block (clipped to both images). */
  blit(s, sx, sy, w, h, dx, dy) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [r, g, b, a] = s.get(sx + x, sy + y);
      if (a > 0) this.set(dx + x, dy + y, r, g, b, a);
    }
  }
  async save(rel) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    await sharp(this.d, { raw: { width: this.w, height: this.h, channels: 4 } }).png({ compressionLevel: 9 }).toFile(p);
  }
}

// deterministic noise
let seed = 0x51ed27;
function rnd() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0xffffffff;
}

function clipJson(name, texRel, frames, fps, loop, events = []) {
  const guid = guidOf(texRel);
  return {
    version: 1,
    name,
    length: +(frames.length / fps).toFixed(5),
    loop,
    frameRate: fps,
    curves: [
      {
        path: '',
        component: 'SpriteRenderer',
        property: 'sprite',
        keys: frames.map((_, i) => ({ t: +(i / fps).toFixed(5), v: i, i: 'constant' })),
        refs: frames.map((f) => `${guid}#${spriteId(f)}`),
      },
    ],
    events,
  };
}
function writeClip(rel, clip) {
  writeJson(rel, clip);
  const meta = path.join(root, `${rel}.meta`);
  if (!fs.existsSync(meta)) writeJson(`${rel}.meta`, { guid: guidOf(rel), importer: {} });
}

/** A strip of frames as one texture: sprites `<prefix>_<k>` with `pivot`. */
async function strip(rel, prefix, frames, fw, fh, pivot, ppu) {
  const img = new Img(fw * frames.length, fh);
  frames.forEach((f, k) => img.blit(f, 0, 0, fw, fh, k * fw, 0));
  await img.save(rel);
  const sprites = [], names = [];
  frames.forEach((_, k) => {
    const name = `${prefix}_${k}`;
    names.push(name);
    sprites.push({ id: spriteId(name), name, x: k * fw, y: 0, width: fw, height: fh, pivot });
  });
  writeMeta(rel, { filterMode: 'Point', pixelsPerUnit: ppu, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: pivot, sprites });
  return names;
}

// ------------------------------------------------------------------------------------------------ Aero
const CW = 100, CH = 40, FW = 64, FH = 40, OX = 8;
const PPU = 20;
/** Feet at row 33 of a cell, x 40 → 32 in the 64 px frame. */
const PIVOT = { x: 0.5, y: 6 / FH };

/** Draws `s` rotated by `deg` around (px, py) (nearest neighbour), shifted by (ox, oy), faded by `alpha`. */
function rotated(s, deg, px, py, ox, oy, alpha) {
  const out = new Img(FW, FH);
  const a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const dx = x - px - ox, dy = y - py - oy;
    const u = Math.round(px + dx * c + dy * sn), v = Math.round(py - dx * sn + dy * c);
    const [r, g, b, al] = s.get(u, v);
    if (al > 0) out.set(x, y, r, g, b, Math.round(al * alpha));
  }
  return out;
}

async function aero() {
  const sheet = await Img.load(path.join(src, 'character_spritesheet.png'));
  const cell = (row, col) => {
    const f = new Img(FW, FH);
    f.blit(sheet, col * CW + OX, row * CH, FW, FH, 0, 0);
    return f;
  };
  const R = (row, cols) => cols.map((c) => cell(row, c));
  const death = [];
  const hurt = cell(5, 1);
  for (let k = 0; k < 8; k++) {
    const t = k / 7;
    death.push(rotated(hurt, -86 * Math.pow(t, 1.4), 32, 33, 2 * t, 2 * t, k < 6 ? 1 : 1 - (k - 5) * 0.3));
  }
  // clip name → frames (source rows: 0 idle, 1 run, 2 jump / fall, 3 slash, 4 thrust, 5 hurt / turn, 6 low swing)
  const clips = [
    ['Idle', R(0, [0, 1, 2, 3, 4, 5]), 8, true],
    ['Run', R(1, [0, 1, 2, 3, 4, 5, 6, 7]), 14, true],
    ['Jump', R(2, [0, 1, 2, 3]), 12, false],
    ['Fall', R(2, [4, 5, 6]), 10, true],
    ['Land', R(2, [7]).concat(R(0, [0])), 12, false],
    ['Dash', R(4, [0, 1]), 10, false],
    ['Slash1', R(3, [0, 1, 2, 3, 4, 5]), 22, false],
    ['Slash2', R(6, [1, 2, 3, 4, 5, 6]), 22, false],
    ['Slash3', R(3, [1, 2, 3]).concat(R(4, [0, 0, 1, 1])), 16, false],
    ['AirSlash', R(3, [2, 3, 4, 5]), 16, false],
    ['VoltStep', R(4, [0, 0, 1]).concat(R(3, [5, 6])), 12, false],
    ['Thunderfall', R(5, [0, 1, 2, 3]).concat(R(0, [0, 1, 2, 3])), 9, false],
    ['Intro', R(4, [0, 1]).concat(R(3, [6, 7])), 10, false],
    ['Hurt', R(5, [1, 2]), 10, false],
    ['Death', death, 10, false],
    ['WallSlide', R(2, [6]), 8, true],
    ['LedgeHang', R(2, [3]), 8, true],
    ['LedgeClimb', R(2, [3, 2, 1, 0]), 12, false],
  ];
  const rel = 'Assets/Art/Characters/Aero/Aero.png';
  const W = FW * Math.max(...clips.map((c) => c[1].length)), H = FH * clips.length;
  const img = new Img(W, H);
  const sprites = [], names = {};
  clips.forEach(([name, frames], row) => {
    names[name] = [];
    frames.forEach((f, k) => {
      img.blit(f, 0, 0, FW, FH, k * FW, row * FH);
      const n = `Aero_${name}_${k}`;
      names[name].push(n);
      sprites.push({ id: spriteId(n), name: n, x: k * FW, y: H - (row + 1) * FH, width: FW, height: FH, pivot: PIVOT });
    });
  });
  await img.save(rel);
  writeMeta(rel, { filterMode: 'Point', pixelsPerUnit: PPU, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: PIVOT, sprites });
  const dir = 'Assets/Art/Characters/Aero/Animations';
  for (const [name, , fps, loop] of clips) {
    const events = name === 'Run' ? [{ time: 0.14, function: 'onFootstep' }, { time: 0.43, function: 'onFootstep' }] : [];
    writeClip(`${dir}/${name}.anim.json`, clipJson(name, rel, names[name], fps, loop, events));
  }
  console.log(`${rel}: ${sprites.length} sprites, ${clips.length} clips`);

  // portrait: the first 48 px face, ×2 (nearest)
  const p = await Img.load(path.join(src, 'demochar_portrait_spritesheet.png'));
  const face = new Img(96, 96);
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const [r, g, b, a] = p.get(x >> 1, y >> 1);
    face.set(x, y, r, g, b, a);
  }
  const prel = 'Assets/Art/UI/Portraits/aero.png';
  await face.save(prel);
  writeMeta(prel, { filterMode: 'Point', pixelsPerUnit: 100, wrapMode: 'Clamp', spriteMode: 'Single' });
}

// ------------------------------------------------------------------------------------------------ Volt art
const VOLT = [
  [255, 255, 255],
  [214, 246, 255],
  [120, 214, 255],
  [92, 132, 255],
];

/** A jagged bolt from (x0, y0) to (x1, y1): `steps` kinks, `jag` px sideways; core white, glow around. */
function bolt(img, x0, y0, x1, y1, steps, jag, width, alpha = 1) {
  const pts = [[x0, y0]];
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
  for (let i = 1; i < steps; i++) {
    const t = i / steps, o = (rnd() * 2 - 1) * jag;
    pts.push([x0 + dx * t + nx * o, y0 + dy * t + ny * o]);
  }
  pts.push([x1, y1]);
  // distance of every pixel near the path to it, then one blend per pixel and layer (outer glow first, white core last)
  const dist = new Map();
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2);
    for (let k = 0; k <= n; k++) {
      const x = ax + ((bx - ax) * k) / n, y = ay + ((by - ay) * k) / n;
      for (let py = Math.floor(y - width - 2); py <= y + width + 2; py++) for (let px = Math.floor(x - width - 2); px <= x + width + 2; px++) {
        const key = py * 4096 + px, d = Math.hypot(px + 0.5 - x, py + 0.5 - y);
        if (!(dist.get(key) <= d)) dist.set(key, d);
      }
    }
  }
  const layers = [[width + 2, VOLT[3], 0.3], [width + 1, VOLT[2], 0.7], [width, VOLT[1], 1], [Math.max(0.5, width * 0.5), VOLT[0], 1]];
  for (const [r, c, al] of layers)
    for (const [key, d] of dist) if (d <= r) img.blend(key % 4096, Math.floor(key / 4096), c[0], c[1], c[2], al * alpha);
  return pts;
}

/** A soft round glow. */
function glow(img, cx, cy, r, c, a) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    const d = Math.hypot(x - cx, y - cy) / r;
    if (d < 1) img.blend(x, y, c[0], c[1], c[2], a * (1 - d) * (1 - d));
  }
}


/** The third cut's spark: a short horizontal bolt flying right (4 frames). */
async function spark() {
  const W = 32, H = 16, frames = [];
  for (let k = 0; k < 4; k++) {
    const f = new Img(W, H);
    glow(f, 20, 8, 9, VOLT[2], 0.5);
    bolt(f, 3, 8, 29, 8, 5, 3, 0.8);
    bolt(f, 14, 8, 24, 2 + (k % 3) * 4, 2, 2, 0.3, 0.7);
    frames.push(f);
  }
  const rel = 'Assets/Art/Projectiles/VoltSpark.png';
  const names = await strip(rel, 'VoltSpark', frames, W, H, { x: 0.5, y: 0.2 }, 16);
  writeClip('Assets/Art/Projectiles/Animations/VoltSpark.anim.json', clipJson('VoltSpark', rel, names, 18, true));
  console.log(rel);
}

/** Thunderfall: bolts striking down through a column, a cloud at the top, a ground flash (8 frames, 64×80). */
async function storm() {
  const W = 64, H = 80, frames = [];
  for (let k = 0; k < 8; k++) {
    const f = new Img(W, H);
    // cloud band at the top
    for (let i = 0; i < 14; i++) glow(f, 6 + rnd() * 52, 4 + rnd() * 6, 6 + rnd() * 5, [60, 70, 120], 0.55);
    // ground flash
    glow(f, 32, H - 4, 22, VOLT[2], 0.35 + 0.25 * (k % 2));
    const n = 2 + (k % 3);
    for (let b = 0; b < n; b++) {
      const x = 10 + rnd() * 44;
      bolt(f, x, 8, x + (rnd() * 2 - 1) * 10, H - 3, 9, 4, b === 0 ? 1.2 : 0.7, b === 0 ? 1 : 0.8);
    }
    frames.push(f);
  }
  const rel = 'Assets/Art/Projectiles/VoltStorm.png';
  const names = await strip(rel, 'VoltStorm', frames, W, H, { x: 0.5, y: 0.05 }, 16);
  writeClip('Assets/Art/Projectiles/Animations/VoltStorm.anim.json', clipJson('VoltStorm', rel, names, 16, true));
  console.log(rel);
}

/** Outro: a ring of arcs bursting out (6 frames, 56×40). */
async function burst() {
  const W = 56, H = 40, frames = [];
  for (let k = 0; k < 6; k++) {
    const f = new Img(W, H);
    const t = (k + 1) / 6, r = 6 + t * 16, fade = k < 4 ? 1 : 1 - (k - 3) * 0.3;
    glow(f, 28, 20, r + 4, VOLT[2], 0.45 * fade);
    for (let a = 0; a < 7; a++) {
      const ang = (a / 7) * Math.PI * 2 + k * 0.4;
      bolt(f, 28 + Math.cos(ang) * r * 0.3, 20 + Math.sin(ang) * r * 0.3, 28 + Math.cos(ang) * r, 20 + Math.sin(ang) * r * 0.75, 3, 2, 0.4, fade);
    }
    frames.push(f);
  }
  const rel = 'Assets/Art/Projectiles/VoltBurst.png';
  const names = await strip(rel, 'VoltBurst', frames, W, H, { x: 0.5, y: 0.13 }, 16);
  writeClip('Assets/Art/Projectiles/Animations/VoltBurst.anim.json', clipJson('VoltBurst', rel, names, 14, false));
  console.log(rel);
}

/** Prism Edge: a crystal blade with a gold guard (32×32 icon). */
async function icon() {
  const f = new Img(32, 32);
  for (let i = 0; i < 20; i++) {
    const x = 9 + i, y = 22 - i;
    for (let w = -2; w <= 2; w++) {
      const edge = Math.abs(w) === 2;
      const c = edge ? [92, 132, 255] : w < 0 ? [214, 246, 255] : [120, 214, 255];
      f.set(x + w, y + w, ...c);
    }
  }
  for (let w = -4; w <= 4; w++) f.set(8 + w, 22 + w, 226, 178, 74); // guard
  for (let i = 0; i < 5; i++) f.set(6 - i, 25 + i, 120, 80, 52); // grip
  bolt(f, 14, 12, 26, 4, 3, 2, 0.2, 0.6);
  const rel = 'Assets/Art/UI/Icons/blade.prism.png';
  await f.save(rel);
  writeMeta(rel, { filterMode: 'Point', pixelsPerUnit: 100, wrapMode: 'Clamp', spriteMode: 'Single' });
  console.log(rel);
}

await aero();
await spark();
await storm();
await burst();
await icon();
