// Imports the art of the old Unity prototype into Assets/Art: textures (character strips packed into one atlas per
// character), Pia .meta files with sprite sheets (pivot at the feet), and .anim.json sprite clips.
//
//   node Tools~/import-prototype.mjs [prototypeAssetsDir]      (default D:/sanbox/2D-Action-platformer/Assets)
//
// Safe to re-run: GUIDs and sprite ids are derived from paths / names, so references stay valid.
// Clip naming convention (Game/view/ActorView.ts relies on it): one clip per Sim state, named like the state in
// PascalCase (Idle, Run, Jump, Fall, Dash, Hurt, Death, LedgeHang, LedgeClimb, WallSlide...); attack clips are named
// after the move id's last part (aria.slash1 → Slash1).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(path.resolve(root, '../PiaEngine/package.json'))('sharp');
const src = path.join(process.argv[2] ?? 'D:/sanbox/2D-Action-platformer/Assets', 'Sprites');

const hex = (s, n) => crypto.createHash('md5').update(s).digest('hex').slice(0, n);
const guidOf = (rel) => hex(`lumera:${rel}`, 32);
const spriteId = (name) => hex(`sprite:${name}`, 12);
const write = (rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
};
const writeJson = (rel, v) => write(rel, JSON.stringify(v, null, 2) + '\n');

/** Meta of a texture: Multiple sprites (rects in Unity's bottom-up pixels) or Single. */
function textureMeta(rel, ppu, sprites, pivot = { x: 0.5, y: 0 }) {
  const importer = { filterMode: 'Point', pixelsPerUnit: ppu, wrapMode: 'Clamp', spriteMode: sprites ? 'Multiple' : 'Single', spritePivot: pivot };
  if (sprites) importer.sprites = sprites;
  writeJson(`${rel}.meta`, { guid: guidOf(rel), importer });
  return guidOf(rel);
}

/**
 * Animation events per clip (key = "<folder>/<clip>", frame index → method sent to the actor view's object by
 * ActorView when the Sim-driven animation crosses it). Footsteps: the frames a foot touches the ground.
 */
const CLIP_EVENTS = {
  'Characters/Aria/Run': [
    { frame: 1, function: 'onFootstep' },
    { frame: 5, function: 'onFootstep' },
  ],
  'Enemies/Skeleton/Walk': [
    { frame: 2, function: 'onFootstep' },
    { frame: 8, function: 'onFootstep' },
  ],
};

/** A sprite clip: one reference curve on the SpriteRenderer of the animated object itself (+ its CLIP_EVENTS). */
function clip(dir, name, refs, fps, loop) {
  const rel = `${dir}/${name}.anim.json`;
  const key = `${dir.replace(/^Assets\/Art\//, '').replace(/\/Animations$/, '')}/${name}`;
  const events = (CLIP_EVENTS[key] ?? []).map((e) => ({ time: +(e.frame / fps).toFixed(5), function: e.function }));
  writeJson(rel, {
    version: 1,
    name,
    length: +(refs.length / fps).toFixed(5),
    loop,
    frameRate: fps,
    curves: [
      {
        path: '',
        component: 'SpriteRenderer',
        property: 'sprite',
        keys: refs.map((_, i) => ({ t: +(i / fps).toFixed(5), v: i, i: 'constant' })),
        refs,
      },
    ],
    events,
  });
  writeJson(`${rel}.meta`, { guid: guidOf(rel), importer: {} });
}

/** Is the cell fully transparent? */
function emptyCell(raw, width, x0, y0, w, h) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) if (raw[(y * width + x) * 4 + 3] > 8) return false;
  return true;
}

/**
 * A character: strips (one animation per file, frames side by side) packed as rows of one atlas.
 * anims: [clipName, file, frameCount, fps, loop]
 */
async function character(name, folder, frameW, frameH, ppu, pivot, anims) {
  const dir = `Assets/Art/Characters/${name}`;
  const atlasRel = `${dir}/${name}.png`;
  const width = Math.max(...anims.map((a) => a[2] * frameW));
  const height = anims.length * frameH;
  const composites = anims.map((a, row) => ({ input: path.join(src, folder, a[1]), left: 0, top: row * frameH }));
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  await sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composites).png().toFile(path.join(root, atlasRel));
  const sprites = [];
  anims.forEach(([clipName, , count], row) => {
    for (let i = 0; i < count; i++) {
      const n = `${name}_${clipName}_${i}`;
      sprites.push({ id: spriteId(n), name: n, x: i * frameW, y: height - (row + 1) * frameH, width: frameW, height: frameH, pivot });
    }
  });
  const guid = textureMeta(atlasRel, ppu, sprites, pivot);
  for (const [clipName, , count, fps, loop] of anims) {
    const refs = [];
    for (let i = 0; i < count; i++) refs.push(`${guid}#${spriteId(`${name}_${clipName}_${i}`)}`);
    clip(`${dir}/Animations`, clipName, refs, fps, loop);
  }
  console.log(`${name}: ${anims.length} clips, atlas ${width}x${height}`);
}

/** A sheet that already is a grid: rows = [clipName, frameCount, fps, loop] from the top. */
async function gridSheet(kind, name, file, frameW, frameH, ppu, pivot, rows) {
  const dir = `Assets/Art/${kind}/${name}`;
  const rel = `${dir}/${name}.png`;
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.copyFileSync(path.join(src, file), path.join(root, rel));
  const { height } = await sharp(path.join(root, rel)).metadata();
  const sprites = [];
  rows.forEach(([clipName, count], row) => {
    for (let i = 0; i < count; i++) {
      const n = `${name}_${clipName}_${i}`;
      sprites.push({ id: spriteId(n), name: n, x: i * frameW, y: height - (row + 1) * frameH, width: frameW, height: frameH, pivot });
    }
  });
  const guid = textureMeta(rel, ppu, sprites, pivot);
  for (const [clipName, count, fps, loop] of rows) {
    const refs = [];
    for (let i = 0; i < count; i++) refs.push(`${guid}#${spriteId(`${name}_${clipName}_${i}`)}`);
    clip(`${dir}/Animations`, clipName, refs, fps, loop);
  }
  console.log(`${name}: ${rows.length} clips`);
}

/**
 * A character sheet that is a grid of `cols` cells numbered row by row from the top-left (the frame indices of the
 * old prototype's clips): copied as it is, one sprite per frame a clip uses, clips = [clipName, indices, fps, loop].
 * `file` is relative to the project (the sheets live in Assets/Sprites).
 */
async function indexedSheet(name, file, cellW, cellH, cols, ppu, pivot, clips) {
  const dir = `Assets/Art/Characters/${name}`;
  const rel = `${dir}/${name}.png`;
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.copyFileSync(path.join(root, file), path.join(root, rel));
  const { height } = await sharp(path.join(root, rel)).metadata();
  const used = [...new Set(clips.flatMap((c) => c[1]))].sort((a, b) => a - b);
  const sprites = used.map((i) => {
    const n = `${name}_${i}`;
    return { id: spriteId(n), name: n, x: (i % cols) * cellW, y: height - (Math.floor(i / cols) + 1) * cellH, width: cellW, height: cellH, pivot };
  });
  const guid = textureMeta(rel, ppu, sprites, pivot);
  for (const [clipName, indices, fps, loop] of clips) clip(`${dir}/Animations`, clipName, indices.map((i) => `${guid}#${spriteId(`${name}_${i}`)}`), fps, loop);
  console.log(`${name}: ${clips.length} clips, ${sprites.length} frames`);
}

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** A tileset cut in square cells; empty cells are skipped. Sprite names: <prefix>_<col>_<row> (row from the top). */
async function tileset(name, file, cell, ppu) {
  const dir = `Assets/Art/Tilesets/${name}`;
  const rel = `${dir}/${name}.png`;
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.copyFileSync(path.join(src, file), path.join(root, rel));
  const { data, info } = await sharp(path.join(root, rel)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const cols = Math.floor(info.width / cell), rows = Math.floor(info.height / cell);
  const sprites = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (emptyCell(data, info.width, c * cell, r * cell, cell, cell)) continue;
      const n = `${name}_${c}_${r}`;
      sprites.push({ id: spriteId(n), name: n, x: c * cell, y: info.height - (r + 1) * cell, width: cell, height: cell, pivot: { x: 0.5, y: 0.5 } });
    }
  }
  textureMeta(rel, ppu, sprites, { x: 0.5, y: 0.5 });
  console.log(`${name}: ${sprites.length} tiles`);
}

/** Single-sprite images copied as they are. */
function singles(dir, files, ppu, pivot) {
  for (const f of files) {
    const rel = `${dir}/${path.basename(f)}`;
    fs.mkdirSync(path.join(root, dir), { recursive: true });
    fs.copyFileSync(path.join(src, f), path.join(root, rel));
    textureMeta(rel, ppu, null, pivot);
  }
  console.log(`${dir}: ${files.length} images`);
}

/** Frames in separate files → one strip texture + a clip. */
async function frameFiles(dir, name, files, ppu, pivot, fps, loop) {
  const metas = await Promise.all(files.map((f) => sharp(path.join(src, f)).metadata()));
  const fw = metas[0].width, fh = metas[0].height;
  const rel = `${dir}/${name}.png`;
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  await sharp({ create: { width: fw * files.length, height: fh, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(files.map((f, i) => ({ input: path.join(src, f), left: i * fw, top: 0 })))
    .png()
    .toFile(path.join(root, rel));
  const sprites = files.map((_, i) => ({ id: spriteId(`${name}_${i}`), name: `${name}_${i}`, x: i * fw, y: 0, width: fw, height: fh, pivot }));
  const guid = textureMeta(rel, ppu, sprites, pivot);
  clip(`${dir}/Animations`, name, sprites.map((s) => `${guid}#${s.id}`), fps, loop);
  console.log(`${name}: ${files.length} frames`);
}

// ---------------------------------------------------------------------------------------------------- the art

const FEET = { x: 0.49, y: 0 };
await character('Aria', 'Knight_player', 100, 64, 32, FEET, [
  ['Idle', 'Idle_KG_1.png', 4, 7, true],
  ['Run', 'Walking_KG_1.png', 7, 12, true],
  ['Jump', 'Jump_KG_1.png', 6, 14, false],
  ['Fall', 'Fall_KG_1.png', 3, 10, true],
  ['Land', 'Landing_KG_1.png', 4, 16, false],
  ['Dash', 'Dashing_KG_1.png', 4, 24, false],
  ['Slash1', 'Attack_KG_1.png', 6, 12, false],
  ['Slash2', 'Attack_KG_2.png', 6, 12, false],
  ['Slash3', 'Attack_KG_3.png', 9, 12, false],
  ['AirSlash', 'Attack_KG_4.png', 5, 12, false],
  ['Hurt', 'Hurt_KG_1.png', 4, 14, false],
  ['Death', 'Dying_KG_1.png', 5, 8, false],
  ['LedgeHang', 'Grab_idle_KG_1.png', 3, 6, true],
  ['LedgeClimb', 'Ledge_Grab_KG_1.png', 6, 20, false],
  ['WallSlide', 'Wallside_KG_1.png', 2, 6, true],
  ['ShieldBash', 'Shield_Bash_KG.png', 5, 14, false],
  ['Quake', 'Power_Up_KG_1.png', 10, 14, false],
  ['Intro', 'Attack_KG_3.png', 9, 16, false],
]);
// Rhea (Red Hood, Legnops): 12 x 11 cells of 112 x 133; frame indices from the prototype's clips + the sheet's
// melee rows (56-119). Smaller pixel art than Aria: ppu 20 keeps her about 1.5 tiles tall.
await indexedSheet('Rhea', 'Assets/Sprites/Redhood/red hood itch free Copy-Sheet.png', 112, 133, 12, 20, { x: 0.5, y: 0.2707 }, [
  ['Idle', [0, 120], 3, true],
  ['Run', range(1, 24), 24, true],
  ['Jump', range(34, 40), 16, false],
  ['Fall', range(41, 47), 10, true],
  ['Land', range(48, 51), 16, false],
  ['Dash', range(52, 55), 24, false],
  ['Shot1', range(25, 33), 24, false],
  ['Shot2', range(25, 33), 24, false],
  ['Gust', range(71, 79), 18, false],
  ['AirShot', range(25, 33), 24, false],
  ['GaleCutter', range(96, 103), 16, false],
  ['Tempest', range(104, 119), 16, false],
  ['Intro', range(56, 62), 16, false],
  ['Hurt', [122, 121, 0], 14, false],
  ['Death', [122, 123, 124, 125, 54, 55], 8, false],
  ['LedgeHang', [41], 6, true],
  ['LedgeClimb', range(34, 37), 14, false],
  ['WallSlide', [44], 6, true],
]);
// Vex (Rogue): 13 x 11 cells of 64 x 64.
await indexedSheet('Vex', 'Assets/Sprites/Assasin(Rouge)/Rogue - Full.png', 64, 64, 13, 18, { x: 0.48, y: 0.25 }, [
  ['Idle', range(0, 5), 8, true],
  ['Run', range(13, 18), 12, true],
  ['Jump', range(26, 29), 12, false],
  ['Fall', [39, 40], 8, true],
  ['Land', [31, 0], 16, false],
  ['Dash', range(104, 111), 40, false],
  ['Slash1', range(65, 68), 16, false],
  ['Slash2', range(78, 81), 16, false],
  ['Slash3', range(52, 58), 16, false],
  ['AirSlash', range(65, 68), 16, false],
  ['Shadowstep', range(91, 103), 20, false],
  ['KnifeFan', [99, 100, 101, 102, 103, 65, 66, 67, 68], 14, false],
  ['Intro', range(99, 103), 16, false],
  ['Hurt', [117, 118, 0], 14, false],
  ['Death', range(130, 138), 10, false],
  ['LedgeHang', [39], 6, true],
  ['LedgeClimb', [27, 28, 29], 14, false],
  ['WallSlide', [40], 6, true],
]);
// Projectiles: Vex's spinning knife (8 frames of 16 x 16), Rhea's arrow (drawn below).
{
  const dir = 'Assets/Art/Projectiles';
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  fs.copyFileSync(path.join(root, 'Assets/Sprites/Assasin(Rouge)/Flying Knife.png'), path.join(root, `${dir}/Knife.png`));
  const sprites = range(0, 7).map((i) => ({ id: spriteId(`Knife_${i}`), name: `Knife_${i}`, x: i * 16, y: 0, width: 16, height: 16, pivot: { x: 0.5, y: 0.5 } }));
  const guid = textureMeta(`${dir}/Knife.png`, 20, sprites, { x: 0.5, y: 0.5 });
  clip(`${dir}/Animations`, 'KnifeSpin', sprites.map((s) => `${guid}#${s.id}`), 24, true);
  // arrow: 16 x 5, shaft + steel head + pale fletching, pointing right
  const W = 16, H = 5, px = Buffer.alloc(W * H * 4);
  const set = (x, y, r, g, b) => { const i = (y * W + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255; };
  for (let x = 2; x < 13; x++) set(x, 2, 150, 104, 62);
  for (let x = 0; x < 4; x++) { set(x, 1, 232, 226, 214); set(x, 3, 232, 226, 214); }
  set(13, 1, 120, 126, 140); set(13, 2, 210, 216, 228); set(13, 3, 120, 126, 140); set(14, 2, 236, 240, 248); set(15, 2, 170, 176, 190);
  await sharp(px, { raw: { width: W, height: H, channels: 4 } }).png().toFile(path.join(root, `${dir}/Arrow.png`));
  textureMeta(`${dir}/Arrow.png`, 20, null, { x: 0.5, y: 0.5 });
}
await gridSheet('Enemies', 'Skeleton', 'Skeleton enemy.png', 64, 64, 20, { x: 0.47, y: 0.25 }, [
  ['Flail', 13, 12, false],
  ['Death', 13, 12, false],
  ['Walk', 12, 10, true],
  ['Idle', 4, 6, true],
  ['Hurt', 3, 10, false],
]);
await gridSheet('Enemies', 'Slime', 'Slime_Green.png', 32, 32, 24, { x: 0.5, y: 0.03 }, [
  ['Idle', 6, 8, true],
  ['Hurt', 6, 16, false],
  ['Hop', 9, 12, false],
  ['Death', 9, 14, false],
]);
await tileset('OakWoods', 'oak_woods_v1.0/oak_woods_tileset.png', 24, 24);
singles('Assets/Art/Backgrounds/OakWoods', ['oak_woods_v1.0/background/background_layer_1.png', 'oak_woods_v1.0/background/background_layer_2.png', 'oak_woods_v1.0/background/background_layer_3.png'], 15, { x: 0.5, y: 0.5 });
singles(
  'Assets/Art/Props/OakWoods',
  ['fence_1', 'fence_2', 'grass_1', 'grass_2', 'grass_3', 'lamp', 'rock_1', 'rock_2', 'rock_3', 'sign', 'shop'].map((n) => `oak_woods_v1.0/decorations/${n}.png`),
  24,
  { x: 0.5, y: 0 },
);
await frameFiles('Assets/Art/Props/Portal', 'Portal', [1, 2, 3, 4, 5, 6, 7].map((i) => `Portal Gate/portal1_frame_${i}.png`), 24, { x: 0.5, y: 0 }, 10, true);
// Spikes: drawn here (no spike art in the packs): 3 grey-steel teeth on a dark base, 24 x 24.
{
  const S = 24, px = Buffer.alloc(S * S * 4);
  const set = (x, y, r, g, b) => { const i = (y * S + x) * 4; px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255; };
  for (let k = 0; k < 3; k++) {
    const cx = 4 + k * 8;
    for (let y = 6; y < 21; y++) {
      const half = Math.floor(((y - 6) / 15) * 4);
      for (let x = cx - half; x <= cx + half; x++) {
        const edge = x === cx - half || x === cx + half;
        const lit = x <= cx;
        set(x, y, edge ? 40 : lit ? 196 : 128, edge ? 38 : lit ? 200 : 132, edge ? 48 : lit ? 210 : 146);
      }
    }
  }
  for (let y = 21; y < S; y++) for (let x = 0; x < S; x++) set(x, y, 46, 34, 30);
  const rel = 'Assets/Art/Props/Spikes.png';
  await sharp(px, { raw: { width: S, height: S, channels: 4 } }).png().toFile(path.join(root, rel));
  textureMeta(rel, 24, null, { x: 0.5, y: 0.5 });
}
// VFX strips (one-shot / looping effects drawn by Game/fx): wind slash (Slash pack), dust smoke, lightning strike
// (Lightling VFX3), flame burst (FXpack13 Effect2, every 3rd frame).
{
  const CENTER = { x: 0.5, y: 0.5 };
  await frameFiles('Assets/Art/Vfx', 'WindSlash', range(1, 9).map((i) => `Slash/Slash_color5_frame${i}.png`), 48, CENTER, 18, false);
  await frameFiles('Assets/Art/Vfx', 'FlameBurst', range(0, 19).map((i) => `FXpack13/Effect2/${1 + i * 3}.png`), 32, CENTER, 30, false);
  /** A one-row sheet cut in `count` frames. */
  const strip = async (name, file, fw, fh, count, ppu, pivot, fps, loop) => {
    const rel = `Assets/Art/Vfx/${name}.png`;
    fs.copyFileSync(path.join(src, file), path.join(root, rel));
    const sprites = range(0, count - 1).map((i) => ({ id: spriteId(`${name}_${i}`), name: `${name}_${i}`, x: i * fw, y: 0, width: fw, height: fh, pivot }));
    const guid = textureMeta(rel, ppu, sprites, pivot);
    clip('Assets/Art/Vfx/Animations', name, sprites.map((sp) => `${guid}#${sp.id}`), fps, loop);
    console.log(`${name}: ${count} frames`);
  };
  await strip('Smoke', 'Smoke Effect 01/Smoke VFX 1.png', 48, 32, 7, 24, CENTER, 16, false);
  await strip('Strike', 'Lightling/VFX3/Sprite-sheet/Sprite-sheet.png', 128, 256, 5, 48, { x: 0.5, y: 0.1 }, 16, false);
}
// Element marks (9 x 9 diamonds): over marked enemies and on the HUD.
{
  const COLORS = { solar: [255, 123, 46], tide: [58, 160, 255], volt: [255, 217, 58], umbra: [155, 92, 255], gale: [111, 227, 180], stone: [201, 162, 107] };
  const S = 9, dir = 'Assets/Art/UI/Elements';
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  for (const [el, [r, g, b]] of Object.entries(COLORS)) {
    const px = Buffer.alloc(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const d = Math.abs(x - 4) + Math.abs(y - 4);
      if (d > 4) continue;
      const i = (y * S + x) * 4;
      const edge = d === 4, lit = x + y < 7 && d < 3;
      const k = edge ? 0.35 : lit ? 1.25 : 1;
      px[i] = Math.min(255, r * k); px[i + 1] = Math.min(255, g * k); px[i + 2] = Math.min(255, b * k); px[i + 3] = 255;
    }
    const rel = `${dir}/${el}.png`;
    await sharp(px, { raw: { width: S, height: S, channels: 4 } }).png().toFile(path.join(root, rel));
    textureMeta(rel, 24, null, { x: 0.5, y: 0.5 });
  }
  console.log('element icons');
}
// NPCs (Data/npcs/*.json `art`): Maren = Eleonore's idle (9 frames of 64 x 64); Pip comes from Tools~/import-packs.mjs.
await frameFiles('Assets/Art/Characters/Maren', 'Idle', range(1, 9).map((i) => `Eleonore/Idle/Idle${i}.png`), 32, { x: 0.5, y: 0.11 }, 9, true);
// Chests (Data/chests/*.json `art`): 'chest' = closed frame + the open strip; 'shard' = a crystal with a sparkle loop.
await frameFiles('Assets/Art/Props/Chest', 'Open', range(1, 9).map((i) => `Chest/Open/NoDust/OpenChest${i}.png`), 24, { x: 0.47, y: 0.03 }, 14, false);
singles('Assets/Art/Props/Chest', ['Chest/Chest.png'], 24, { x: 0.47, y: 0.03 });
await frameFiles('Assets/Art/Props/Chest', 'Sparkle', range(1, 12).map((i) => `Chest/ItemSparkle/ItemSparkle${i}.png`), 24, { x: 0.5, y: 0.5 }, 12, true);
// Item icons (Data/items/*.json `icon`) packed in one atlas of 32 x 32 cells, sprite name = the icon key; variants
// of one picture are hue-shifted. Plus 'gold' and 'exp' for rewards.
{
  const ICONS = {
    'sword.training': ['Weapon & Tool/Wooden Sword.png'],
    'sword.oakheart': ['Weapon & Tool/Silver Sword.png'],
    'bow.hunter': ['Weapon & Tool/Bow.png'],
    'bow.windstring': ['Weapon & Tool/Bow.png', 110],
    'dagger.twin': ['Weapon & Tool/Knife.png'],
    'dagger.duskfang': ['Weapon & Tool/Knife.png', 250],
    draught: ['Potion/Green Potion.png'],
    tonic: ['Potion/Red Potion 2.png'],
    notes: ['Misc/Book.png'],
    journal: ['Misc/Book 2.png'],
    slimeGel: ['Monster Part/Slime Gel.png'],
    boneShard: ['Monster Part/Bone.png'],
    emberCore: ['Ore & Gem/Cut Ruby.png'],
    mireCore: ['Ore & Gem/Cut Sapphire.png'],
    wardenHeart: ['Misc/Heart.png'],
    heartShard: ['Ore & Gem/Crystal.png'],
    gold: ['Misc/Golden Coin.png'],
    exp: ['Misc/Scroll.png'],
  };
  const C = 32, keys = Object.keys(ICONS), cols = 8, rows = Math.ceil(keys.length / cols);
  const dir = 'Assets/Art/UI/Items', rel = `${dir}/Items.png`;
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  const composites = await Promise.all(
    keys.map(async (k, i) => {
      const [file, hue] = ICONS[k];
      let img = sharp(path.join(src, 'Items', file)).resize(C, C, { kernel: 'nearest', fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
      if (hue) img = img.modulate({ hue });
      return { input: await img.png().toBuffer(), left: (i % cols) * C, top: Math.floor(i / cols) * C };
    }),
  );
  await sharp({ create: { width: cols * C, height: rows * C, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(composites).png().toFile(path.join(root, rel));
  const sprites = keys.map((k, i) => ({ id: spriteId(`Item_${k}`), name: k, x: (i % cols) * C, y: (rows - 1 - Math.floor(i / cols)) * C, width: C, height: C, pivot: { x: 0.5, y: 0.5 } }));
  const guid = textureMeta(rel, 32, sprites, { x: 0.5, y: 0.5 });
  writeJson(`${dir}/icons.generated.json`, Object.fromEntries(keys.map((k) => [k, `${guid}#${spriteId(`Item_${k}`)}`])));
  console.log(`item icons: ${keys.length}`);
}
console.log('done');
