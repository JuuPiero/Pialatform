// Imports / draws the art of region 3 (Veil Bastion):
//   - the fortress tileset from "Legacy Dungeon" by Anokolisa (free, commercial use, may be edited; credit optional):
//     Assets/Art/Tilesets/Bastion/Bastion.png — the pack's Assets.png with the backdrop behind the gothic window made
//     transparent, cut into 16 px cells Bastion_<col>_<row> (row from the top) plus a few props by name;
//   - the boss "Veil Sentinel" from "FREE Samurai 2D Pixel Art" (any game, may be modified, no redistribution as an
//     asset): Assets/Art/Enemies/Sentinel/Sentinel.png = its four strips stacked + a Death strip drawn here from the
//     last Hurt frame (the pack has none), with Idle / Walk / Attack / Hurt / Death clips;
//   - Lumera's own art: three parallax backgrounds of a fortress in violet mist (Assets/Art/Backgrounds/Bastion) and
//     the Sentinel's crescent blade (Assets/Art/Projectiles/Crescent.png + clip).
// Credits: Docs/GameDesign.md §8. Deterministic and safe to re-run (GUIDs / sprite ids derive from paths / names).
//
//   node Tools~/import-bastion.mjs [packsDir]   (default E:/asset; zips are extracted under $TEMP/lumera-packs)
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const sharp = require(path.join(root, '../PiaEngine/node_modules/sharp'));
const packs = process.argv[2] ?? 'E:/asset';
const scratch = path.join(os.tmpdir(), 'lumera-packs');

const hex = (s, n) => crypto.createHash('md5').update(s).digest('hex').slice(0, n);
const guidOf = (rel) => hex(`lumera:${rel}`, 32);
const spriteId = (name) => hex(`sprite:${name}`, 12);
const writeJson = (rel, v) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};
const T = 16;

function pack(name) {
  const out = path.join(scratch, name);
  if (!fs.existsSync(out) || fs.readdirSync(out).length === 0) {
    fs.mkdirSync(out, { recursive: true });
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe') : 'tar';
    execFileSync(tar, ['-xf', path.join(packs, `${name}.zip`)], { cwd: out });
  }
  return out;
}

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
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4, sa = this.d[i + 3] / 255, na = a + sa * (1 - a);
    for (const [k, v] of [[0, r], [1, g], [2, b]]) this.d[i + k] = Math.round((v * a + this.d[i + k] * sa * (1 - a)) / Math.max(na, 1e-6));
    this.d[i + 3] = Math.round(na * 255);
  }
  blit(src, sx, sy, w, h, dx, dy) {
    for (let y = 0; y < h; y++) src.d.copy(this.d, ((dy + y) * this.w + dx) * 4, ((sy + y) * src.w + sx) * 4, ((sy + y) * src.w + sx + w) * 4);
  }
  async save(rel) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    await sharp(this.d, { raw: { width: this.w, height: this.h, channels: 4 } }).png({ compressionLevel: 9 }).toFile(p);
  }
}

// deterministic noise
let seed = 0x9e3779b9;
function rnd() {
  seed ^= seed << 13; seed >>>= 0;
  seed ^= seed >>> 17;
  seed ^= seed << 5; seed >>>= 0;
  return seed / 0xffffffff;
}
/** Periodic 1D value noise (period `p` samples), smooth. */
function noise1(p, s) {
  const v = [];
  seed = s >>> 0 || 1;
  for (let i = 0; i < p; i++) v.push(rnd());
  return (x) => {
    const i = Math.floor(x), f = x - i, a = v[((i % p) + p) % p], b = v[(((i + 1) % p) + p) % p];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}
/** Ordered 4×4 Bayer threshold in 0..1 (pixel-art dithering). */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer = (x, y) => (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
/** Picks a color from a palette band list by a 0..1 value, dithered between neighbours. */
function band(pal, t, x, y) {
  const f = Math.max(0, Math.min(0.9999, t)) * (pal.length - 1);
  const i = Math.floor(f);
  return pal[Math.min(pal.length - 1, f - i > bayer(x, y) ? i + 1 : i)];
}

const center = { x: 0.5, y: 0.5 };
const feet = { x: 0.5, y: 0 };
const hang = { x: 0.5, y: 1 };

// ------------------------------------------------------------------------------------------------ tileset + props
async function tileset() {
  const src = path.join(pack('Legacy-Dungeon_V0.2_vacaroxa'), 'Final/Assets/Assets.png');
  const img = await Img.load(src);
  // the gothic window (cells 0..3, 6..12) sits on the pack's dark backdrop color: clear it so the window can hang on
  // any wall (the backdrop is the most common color of the block)
  const count = new Map();
  for (let y = 96; y < 208; y++) for (let x = 0; x < 64; x++) {
    const k = img.get(x, y).join(',');
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  const backdrop = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
  for (let y = 96; y < 208; y++) for (let x = 0; x < 64; x++) if (img.get(x, y).join(',') === backdrop) img.set(x, y, 0, 0, 0, 0);
  // its panes (transparent in the pack: the sky showed through) get a pale moonlit glass, brighter at the top;
  // "outside" = transparent pixels reached from the block's border
  {
    const outside = new Set(), stack = [];
    for (let x = 0; x < 64; x++) stack.push([x, 96], [x, 207]);
    for (let y = 96; y < 208; y++) stack.push([0, y], [63, y]);
    while (stack.length) {
      const [x, y] = stack.pop(), k = y * 64 + x;
      if (x < 0 || x >= 64 || y < 96 || y >= 208 || outside.has(k) || img.get(x, y)[3] !== 0) continue;
      outside.add(k);
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    for (let y = 96; y < 208; y++) for (let x = 0; x < 64; x++) {
      if (img.get(x, y)[3] !== 0 || outside.has(y * 64 + x)) continue;
      const t = (y - 96) / 112;
      img.set(x, y, Math.round(176 - 60 * t), Math.round(160 - 64 * t), Math.round(228 - 40 * t), Math.round(200 - 70 * t));
    }
  }

  // one-way ledges: the pack's stone ledge on wooden braces (cells 7..10, rows 6..7) sits mid-cell on the backdrop;
  // a Sim platform's surface is the top of its cell, so an extra row 14 holds them shifted up 8 px, backdrop cleared
  const sheet = new Img(img.w, img.h + T);
  sheet.blit(img, 0, 0, img.w, img.h, 0, 0);
  for (let col = 7; col <= 10; col++) {
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const [r, g, b, a] = img.get(col * T + x, 6 * T + 8 + y);
      if (a > 0 && [r, g, b, a].join(',') !== backdrop) sheet.set(col * T + x, img.h + y, r, g, b, a);
    }
  }

  const rel = 'Assets/Art/Tilesets/Bastion/Bastion.png';
  await sheet.save(rel);
  const H = sheet.h;
  const sprites = [];
  for (let row = 0; row < H / T; row++) {
    for (let col = 0; col < Math.floor(sheet.w / T); col++) {
      const name = `Bastion_${col}_${row}`;
      sprites.push({ id: spriteId(name), name, x: col * T, y: H - (row + 1) * T, width: T, height: T, pivot: center });
    }
  }
  // props: rectangles in image pixels (top-left origin)
  const PROPS = {
    Bastion_Window: [[2, 98, 60, 110], feet],
    Bastion_Banner: [[128, 16, 16, 32], hang],
    Bastion_Chain: [[112, 16, 16, 32], hang],
    Bastion_Cage: [[106, 16, 26, 78], hang],
    Bastion_Vase: [[306, 1, 12, 15], feet],
  };
  for (const [name, [[x, y, w, h], pivot]] of Object.entries(PROPS)) {
    sprites.push({ id: spriteId(name), name, x, y: H - y - h, width: w, height: h, pivot });
  }
  writeJson(`${rel}.meta`, {
    guid: guidOf(rel),
    importer: { filterMode: 'Point', pixelsPerUnit: T, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: center, sprites },
  });
  fs.writeFileSync(
    path.join(root, 'Assets/Art/Tilesets/Bastion/LICENSE.md'),
    '# Legacy Dungeon (v0.2) by Anokolisa\n\nFree for personal and commercial projects; the assets may be edited. Credit is optional (Lumera credits\nAnokolisa in Docs/GameDesign.md §8). `Bastion.png` = the pack\'s `Assets.png` with the backdrop behind the gothic\nwindow made transparent (Tools~/import-bastion.mjs).\n',
  );
  console.log(`${rel}: ${sprites.length} sprites`);
}

// ------------------------------------------------------------------------------------------------ backgrounds
const W_BG = 2048, H_BG = 400;

/** Far layer: night sky in violet mist, a pale moon, stars, distant crags (opaque). */
async function farSky() {
  const img = new Img(W_BG, H_BG);
  const SKY = [[22, 16, 40], [30, 22, 54], [42, 30, 70], [58, 42, 88], [78, 58, 106], [104, 82, 128], [134, 112, 150]];
  for (let y = 0; y < H_BG; y++) for (let x = 0; x < W_BG; x++) {
    const c = band(SKY, Math.pow(y / H_BG, 1.3), x, y);
    img.set(x, y, c[0], c[1], c[2]);
  }
  // stars in the upper half
  seed = 77;
  for (let i = 0; i < 260; i++) {
    const x = Math.floor(rnd() * W_BG), y = Math.floor(rnd() * H_BG * 0.5), b = 150 + Math.floor(rnd() * 100);
    img.set(x, y, b, b * 0.92, 255);
    if (rnd() < 0.12) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) img.blend(x + dx, y + dy, b, b, 255, 0.45);
  }
  // moon with a soft halo
  const mx = 1480, my = 86, mr = 30;
  for (let y = my - 110; y < my + 110; y++) for (let x = mx - 110; x < mx + 110; x++) {
    const d = Math.hypot(x - mx, y - my);
    if (d < mr) {
      const crater = Math.sin(x * 0.37) * Math.cos(y * 0.41) > 0.6 ? 18 : 0;
      img.set(x, y, 232 - crater, 226 - crater, 240 - crater * 0.5);
    } else if (d < 108) {
      const a = Math.pow(1 - (d - mr) / (108 - mr), 2) * 0.35;
      if (a > bayer(x, y) * 0.35) img.blend(x, y, 190, 170, 220, a);
    }
  }
  // distant crags: two periodic ridgelines
  const ridges = [
    { n: noise1(32, 5), base: 270, amp: 70, col: [64, 48, 86] },
    { n: noise1(48, 9), base: 312, amp: 46, col: [52, 38, 72] },
  ];
  for (const r of ridges) {
    for (let x = 0; x < W_BG; x++) {
      const t = (x / W_BG) * 32;
      const h = r.base - r.amp * (r.n(t) * 0.7 + 0.3 * r.n(t * 3.1));
      for (let y = Math.floor(h); y < H_BG; y++) {
        const fog = Math.min(1, (y - h) / 90);
        const c = band([r.col, [r.col[0] + 18, r.col[1] + 16, r.col[2] + 22]], fog, x, y);
        img.set(x, y, c[0], c[1], c[2]);
      }
    }
  }
  return img;
}

/** Draws a castle silhouette (towers, walls, crenellations, a few lit windows) into `img`. */
function fortress(img, opts) {
  const { base, color, lit, towers, seedValue, wallTop } = opts;
  seed = seedValue;
  const fill = (x0, y0, x1, y1) => {
    x0 = Math.round(x0); x1 = Math.round(x1); y0 = Math.round(y0); y1 = Math.round(y1);
    for (let y = Math.max(0, y0); y < Math.min(img.h, y1); y++) for (let x = x0; x < x1; x++) {
      const xx = ((x % img.w) + img.w) % img.w;
      img.set(xx, y, color[0], color[1], color[2]);
    }
  };
  // curtain wall with crenellations across the whole width (periodic)
  fill(0, wallTop, img.w, base);
  for (let x = 0; x < img.w; x += 10) fill(x, wallTop - 6, x + 6, wallTop);
  for (let i = 0; i < towers; i++) {
    const cx = Math.floor((i + 0.2 + rnd() * 0.6) * (img.w / towers));
    const w = 26 + Math.floor(rnd() * 30), top = wallTop - 60 - Math.floor(rnd() * 120);
    fill(cx - w / 2, top, cx + w / 2, base);
    if (rnd() < 0.55) {
      // pointed roof
      const rh = 30 + Math.floor(rnd() * 30);
      for (let y = 0; y < rh; y++) {
        const half = Math.round(((w / 2 + 4) * y) / rh);
        fill(cx - half, top - rh + y, cx + half + 1, top - rh + y + 1);
      }
      fill(cx, top - rh - 8, cx + 1, top - rh);
    } else {
      fill(cx - w / 2 - 3, top - 4, cx + w / 2 + 3, top);
      for (let x = cx - w / 2 - 3; x < cx + w / 2 + 3; x += 8) fill(x, top - 10, x + 5, top - 4);
    }
    // lit windows
    for (let k = 0; k < 3; k++) {
      if (rnd() < 0.45) continue;
      const wy = top + 12 + Math.floor(rnd() * Math.max(10, wallTop - top - 20)), wx = cx - 2 + Math.floor((rnd() - 0.5) * (w - 10));
      for (let y = wy; y < wy + 6; y++) for (let x = wx; x < wx + 3; x++) img.set(((x % img.w) + img.w) % img.w, y, lit[0], lit[1], lit[2]);
    }
  }
}

/** Fades a band of mist over an image (alpha-blended, dithered), from `y0` down to the bottom. */
function mist(img, y0, color, maxA, wobble) {
  const n = noise1(40, 21);
  for (let x = 0; x < img.w; x++) {
    const top = y0 + wobble * (n((x / img.w) * 40) - 0.5);
    for (let y = Math.max(0, Math.floor(top)); y < img.h; y++) {
      const a = Math.min(1, (y - top) / 70) * maxA;
      if (a > bayer(x, y) * maxA * 0.9) img.blend(x, y, color[0], color[1], color[2], a);
    }
  }
}

/** Mid layer: the Bastion's towers far off, half drowned in mist (transparent above). */
function midFortress() {
  const img = new Img(W_BG, H_BG);
  fortress(img, { base: H_BG, color: [66, 50, 92], lit: [222, 184, 126], towers: 11, seedValue: 1234, wallTop: 292 });
  mist(img, 280, [128, 108, 156], 0.8, 30);
  return img;
}

/** Near layer: dark ramparts and arches close by (transparent above), hanging chains. */
function nearRamparts() {
  const img = new Img(W_BG, H_BG);
  const C = [26, 18, 36];
  const set = (x, y) => img.set(((x % img.w) + img.w) % img.w, y, C[0], C[1], C[2]);
  // a colonnade: arches every 256 px, a buttress between each pair, a broken top edge
  const top = noise1(24, 33);
  for (let ax = 0; ax < W_BG; ax += 256) {
    for (let x = ax; x < ax + 256; x++) {
      const y0 = Math.round(318 - 10 * top((x / W_BG) * 24));
      for (let y = y0; y < H_BG; y++) {
        const lx = x - ax - 128, ly = y - 352;
        const inArch = Math.abs(lx) < 30 && (ly > 0 || lx * lx + ly * ly < 30 * 30) && y < H_BG - 14;
        if (!inArch) set(x, y);
      }
    }
    // a buttress tower with a pointed cap
    const bx = ax + 20, bw = 18, bt = 292 - ((ax / 256) % 3) * 10;
    for (let y = bt; y < H_BG; y++) for (let x = bx; x < bx + bw; x++) set(x, y);
    for (let y = 0; y < 18; y++) for (let x = bx + 11 - Math.round(y * 0.66); x <= bx + 10 + Math.round(y * 0.66); x++) set(x, bt - 18 + y);
  }
  // chains hanging from the top edge here and there
  seed = 4321;
  for (let i = 0; i < 9; i++) {
    const x = Math.floor(rnd() * W_BG), len = 40 + Math.floor(rnd() * 90);
    for (let y = 0; y < len; y++) if ((y >> 1) % 3 !== 2) set(x, y), set(x + 1, y);
  }
  mist(img, 372, [58, 44, 80], 0.45, 12);
  return img;
}

async function backgrounds() {
  for (const [name, make] of [['BG_3.png', farSky], ['BG_2.png', midFortress], ['BG_1.png', nearRamparts]]) {
    const rel = `Assets/Art/Backgrounds/Bastion/${name}`;
    await (await make()).save(rel);
    writeJson(`${rel}.meta`, {
      guid: guidOf(rel),
      importer: { filterMode: 'Point', pixelsPerUnit: T, wrapMode: 'Clamp', spriteMode: 'Single', spritePivot: center },
    });
    console.log(rel);
  }
}

// ------------------------------------------------------------------------------------------------ animation clips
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

// ------------------------------------------------------------------------------------------------ the Sentinel
const F = 96;

/** Draws `src` rotated by `deg` around (px, py) (nearest neighbour, keeps the pixel look), shifted by (ox, oy). */
function rotated(src, sx, deg, px, py, ox, oy, alpha) {
  const out = new Img(F, F);
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const dx = x - px - ox, dy = y - py - oy;
    const u = Math.round(px + dx * c + dy * s), v = Math.round(py - dx * s + dy * c);
    if (u < 0 || v < 0 || u >= F || v >= F) continue;
    const [r, g, b, al] = src.get(sx + u, v);
    if (al > 0) out.set(x, y, r, g, b, Math.round(al * alpha));
  }
  return out;
}

async function sentinel() {
  const dir = path.join(pack('FREE_Samurai 2D Pixel Art v1.2'), 'FREE_Samurai 2D Pixel Art v1.2/Sprites');
  const strips = [
    ['Idle', 'IDLE.png'],
    ['Walk', 'RUN.png'],
    ['Attack', 'ATTACK 1.png'],
    ['Hurt', 'HURT.png'],
  ];
  const imgs = [];
  for (const [clip, file] of strips) imgs.push([clip, await Img.load(path.join(dir, file))]);
  // Death: the last Hurt frame toppling backwards around the feet, sinking and fading
  const hurt = imgs[3][1];
  const last = (hurt.w / F - 1) * F;
  const death = new Img(F * 8, F);
  for (let k = 0; k < 8; k++) {
    const t = k / 7;
    const fr = rotated(hurt, last, 84 * Math.pow(t, 1.4), 46, 80, -4 * t, 3 * t, k < 6 ? 1 : 1 - (k - 5) * 0.3);
    death.blit(fr, 0, 0, F, F, k * F, 0);
  }
  imgs.push(['Death', death]);

  const W = Math.max(...imgs.map(([, i]) => i.w)), H = F * imgs.length;
  const sheet = new Img(W, H);
  imgs.forEach(([, i], row) => sheet.blit(i, 0, 0, i.w, F, 0, row * F));
  const rel = 'Assets/Art/Enemies/Sentinel/Sentinel.png';
  await sheet.save(rel);
  const pivot = { x: 0.48, y: 0.156 };
  const sprites = [], names = {};
  imgs.forEach(([clip, i], row) => {
    names[clip] = [];
    for (let k = 0; k < i.w / F; k++) {
      const name = `Sentinel_${clip}_${k}`;
      names[clip].push(name);
      sprites.push({ id: spriteId(name), name, x: k * F, y: H - (row + 1) * F, width: F, height: F, pivot });
    }
  });
  writeJson(`${rel}.meta`, {
    guid: guidOf(rel),
    importer: { filterMode: 'Point', pixelsPerUnit: T, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: pivot, sprites },
  });
  const anim = 'Assets/Art/Enemies/Sentinel/Animations';
  writeClip(`${anim}/Idle.anim.json`, clipJson('Idle', rel, names.Idle, 10, true));
  writeClip(`${anim}/Walk.anim.json`, clipJson('Walk', rel, names.Walk, 16, true, [
    { time: 0.25, function: 'onFootstep' },
    { time: 0.75, function: 'onFootstep' },
  ]));
  writeClip(`${anim}/Attack.anim.json`, clipJson('Attack', rel, names.Attack, 10, false));
  writeClip(`${anim}/Hurt.anim.json`, clipJson('Hurt', rel, names.Hurt, 12, false));
  writeClip(`${anim}/Death.anim.json`, clipJson('Death', rel, names.Death, 10, false));
  fs.copyFileSync(path.join(dir, '../License.txt'), path.join(root, 'Assets/Art/Enemies/Sentinel/LICENSE.txt'));
  console.log(`${rel}: ${sprites.length} sprites`);
}

// ------------------------------------------------------------------------------------------------ crescent blade
/** The Sentinel's thrown crescent: 4 frames of a moon-shaped blade with a fading trail (white-hot edge). */
async function crescent() {
  const FW = 32, FH = 40, N = 4;
  const img = new Img(FW * N, FH);
  for (let k = 0; k < N; k++) {
    const ox = k * FW, cx = 20, cy = FH / 2, R = 17, r = 15, shift = 6;
    const wob = Math.sin((k / N) * Math.PI * 2);
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
      const dx = x - cx, dy = y - cy;
      const outer = Math.hypot(dx * 1.9, dy) < R; // squashed: a thin crescent facing +x
      const inner = Math.hypot((dx + shift) * 1.9, dy) < r;
      if (outer && !inner) {
        const edge = Math.hypot(dx * 1.9, dy) > R - 2.2;
        const tip = Math.abs(dy) / R;
        const v = edge ? 255 : Math.round(200 - tip * 60);
        img.set(ox + x, y, edge ? 250 : v * 0.82, edge ? 240 : v * 0.7, 255, 255);
      } else if (!outer && Math.hypot(dx * 1.9, dy) < R + 2 && dx > -2) {
        img.set(ox + x, y, 170, 120, 255, 150);
      }
    }
    // trail streaks behind (to the left), flickering by frame
    for (let s = 0; s < 5; s++) {
      const yy = Math.round(cy + (s - 2) * 5 + wob * (s & 1 ? 1 : -1));
      const len = 5 + ((s * 7 + k * 3) % 7);
      for (let x = 0; x < len; x++) img.blend(ox + 12 - x, yy, 200, 160, 255, (1 - x / len) * 0.8);
    }
  }
  const rel = 'Assets/Art/Projectiles/Crescent.png';
  await img.save(rel);
  const sprites = [], names = [];
  for (let k = 0; k < N; k++) {
    const name = `Crescent_${k}`;
    names.push(name);
    sprites.push({ id: spriteId(name), name, x: k * FW, y: 0, width: FW, height: FH, pivot: center });
  }
  writeJson(`${rel}.meta`, {
    guid: guidOf(rel),
    importer: { filterMode: 'Point', pixelsPerUnit: T, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: center, sprites },
  });
  writeClip('Assets/Art/Projectiles/Animations/Crescent.anim.json', clipJson('Crescent', rel, names, 14, true));
  console.log(rel);
}

await tileset();
await backgrounds();
await sentinel();
await crescent();
