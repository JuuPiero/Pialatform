// Imports the art of region 2 (Drowned Jungle) from "Fantasy Swamp Forest" (free version) by The Flavare —
// https://theflavare.itch.io/forest-nature-fantasy-tileset. Its license forbids modifying the assets: the files are
// copied byte for byte; this only writes import settings (sprite rectangles, pixels per unit). Credit: Docs/GameDesign.md §8.
//
//   node Tools~/import-swamp.mjs [packsDir]   (default E:/asset; the zip is extracted under $TEMP/lumera-packs)
//
// Sprites: every 16 px cell of the terrain part as Swamp_<col>_<row> (row from the top of the image) and the props
// below it by name. Safe to re-run (GUIDs / sprite ids derive from paths / names).
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

function pack(name) {
  const out = path.join(scratch, name);
  if (!fs.existsSync(out) || fs.readdirSync(out).length === 0) {
    fs.mkdirSync(out, { recursive: true });
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe') : 'tar';
    execFileSync(tar, ['-xf', path.join(packs, `${name}.zip`)], { cwd: out });
  }
  return out;
}

function copy(from, rel) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.copyFileSync(from, path.join(root, rel));
}

const src = path.join(pack('forest-nature-fantasy-tileset-free'), 'Fantasy Swamp Forest/Free');
const IMAGE_H = 544;
const T = 16;

// ------------------------------------------------------------------------------------------------ tileset + props
{
  const rel = 'Assets/Art/Tilesets/Swamp/Swamp.png';
  copy(path.join(src, 'Terrain_and_Props.png'), rel);
  const sprites = [];
  const center = { x: 0.5, y: 0.5 };
  // terrain: rows 0..16 (above the "props" label)
  for (let row = 0; row < 17; row++) {
    for (let col = 0; col < 20; col++) {
      const name = `Swamp_${col}_${row}`;
      sprites.push({ id: spriteId(name), name, x: col * T, y: IMAGE_H - (row + 1) * T, width: T, height: T, pivot: center });
    }
  }
  // props: rectangles in image pixels (top-left origin), pivot at the bottom centre (they stand on the ground)
  const feet = { x: 0.5, y: 0 };
  const PROPS = {
    Swamp_PillarA: [2, 305, 26, 47],
    Swamp_PillarB: [33, 304, 28, 48],
    Swamp_RockS1: [2, 369, 29, 15],
    Swamp_RockS2: [37, 365, 53, 19],
    Swamp_RockM: [32, 389, 64, 27],
    Swamp_RockL: [4, 424, 103, 40],
    Swamp_GlowShrooms: [114, 448, 44, 32],
    Swamp_RedTree: [21, 466, 86, 78],
    Swamp_Mushroom: [116, 488, 70, 56],
    Swamp_BigRock: [72, 273, 237, 79],
    Swamp_Cliff: [0, 4, 62, 252],
    Swamp_Pillar: [304, 149, 16, 59],
    Swamp_Pole: [292, 160, 8, 48],
  };
  for (const [name, [x, y, w, h]] of Object.entries(PROPS)) {
    sprites.push({ id: spriteId(name), name, x, y: IMAGE_H - y - h, width: w, height: h, pivot: feet });
  }
  writeJson(`${rel}.meta`, {
    guid: guidOf(rel),
    importer: { filterMode: 'Point', pixelsPerUnit: T, wrapMode: 'Clamp', spriteMode: 'Multiple', spritePivot: center, sprites },
  });
  console.log(`${rel}: ${sprites.length} sprites`);
}

// ------------------------------------------------------------------------------------------------ backgrounds
for (const [file, name] of [['BG_1/BG_1.png', 'BG_1.png'], ['BG_2/BG_2.png', 'BG_2.png'], ['BG_3/BG_3.png', 'BG_3.png']]) {
  const rel = `Assets/Art/Backgrounds/Swamp/${name}`;
  copy(path.join(src, file), rel);
  writeJson(`${rel}.meta`, {
    guid: guidOf(rel),
    importer: { filterMode: 'Point', pixelsPerUnit: T, wrapMode: 'Clamp', spriteMode: 'Single', spritePivot: { x: 0.5, y: 0.5 } },
  });
  console.log(rel);
}

// the pack's license travels with its files
copy(path.join(src, '../LICENSE.md'), 'Assets/Art/Tilesets/Swamp/LICENSE.md');
