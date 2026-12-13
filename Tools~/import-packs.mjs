// Imports art / sounds from the owner's asset packs (zips + folders in one directory) for the RPG layer:
// Pip the shopkeeper (Battle maid), dialogue portraits, the framed UI kit (Fantasy Minimal Pixel Art GUI by eta) with
// 9-slice borders, menu icons, and the UI menu sounds (RPG Essentials).
//
//   node Tools~/import-packs.mjs [packsDir] [ffmpeg]   (default E:/asset; zips are extracted under $TEMP/lumera-packs;
//                                                       the WAV sounds become small MP3s through ffmpeg)
//
// Safe to re-run: GUIDs and sprite ids derive from paths / names (same scheme as import-prototype.mjs).
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(path.resolve(root, '../PiaEngine/package.json'))('sharp');
const packs = process.argv[2] ?? 'E:/asset';
const scratch = path.join(os.tmpdir(), 'lumera-packs');
const ffmpeg = process.argv[3] ?? (fs.existsSync('E:/App/ffmpeg/bin/ffmpeg.exe') ? 'E:/App/ffmpeg/bin/ffmpeg.exe' : 'ffmpeg');

const hex = (s, n) => crypto.createHash('md5').update(s).digest('hex').slice(0, n);
const guidOf = (rel) => hex(`lumera:${rel}`, 32);
const spriteId = (name) => hex(`sprite:${name}`, 12);
const writeJson = (rel, v) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n');
};
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/** The folder of a pack: a folder of `packs`, or its zip extracted once into the scratch folder. */
function pack(name) {
  const dir = path.join(packs, name);
  if (fs.existsSync(dir)) return dir;
  const out = path.join(scratch, name);
  if (!fs.existsSync(out) || fs.readdirSync(out).length === 0) {
    fs.mkdirSync(out, { recursive: true });
    // Windows' own bsdtar reads zips (an MSYS / GNU tar earlier on PATH reads "E:" as a remote host)
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot ?? 'C:/Windows', 'System32/tar.exe') : 'tar';
    execFileSync(tar, ['-xf', path.join(packs, `${name}.zip`)], { cwd: out });
  }
  return out;
}

function textureMeta(rel, ppu, sprites, pivot, border) {
  const importer = { filterMode: 'Point', pixelsPerUnit: ppu, wrapMode: 'Clamp', spriteMode: sprites ? 'Multiple' : 'Single', spritePivot: pivot };
  if (border) importer.spriteBorder = border;
  if (sprites) importer.sprites = sprites;
  writeJson(`${rel}.meta`, { guid: guidOf(rel), importer });
  return guidOf(rel);
}

function copy(from, rel) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.copyFileSync(from, path.join(root, rel));
}

function clip(dir, name, refs, fps, loop) {
  const rel = `${dir}/${name}.anim.json`;
  writeJson(rel, {
    version: 1,
    name,
    length: +(refs.length / fps).toFixed(5),
    loop,
    frameRate: fps,
    curves: [{ path: '', component: 'SpriteRenderer', property: 'sprite', keys: refs.map((_, i) => ({ t: +(i / fps).toFixed(5), v: i, i: 'constant' })), refs }],
    events: [],
  });
  writeJson(`${rel}.meta`, { guid: guidOf(rel), importer: {} });
}

// ---------------------------------------------------------------------------------------------------- Pip
// Battle maid idle: 4 frames of 384 x 128 (the figure is ~36 x 56 px in the middle of each cell).
{
  const dir = 'Assets/Art/Characters/Pip', rel = `${dir}/Pip.png`;
  copy(path.join(pack('Battle_maid FREE'), 'Battle_maid/idle.png'), rel);
  const pivot = { x: 0.5, y: 0.25 };
  const sprites = range(0, 3).map((i) => ({ id: spriteId(`Pip_Idle_${i}`), name: `Pip_Idle_${i}`, x: i * 384, y: 0, width: 384, height: 128, pivot }));
  const guid = textureMeta(rel, 36, sprites, pivot);
  clip(`${dir}/Animations`, 'Idle', sprites.map((s) => `${guid}#${s.id}`), 6, true);
  console.log('Pip: idle');
}

// ---------------------------------------------------------------------------------------------------- portraits
// Shown by the dialogue box (key = the NPC's `art`): Maren = Eleonore's portrait, Pip = her head cut from the sprite.
{
  const dir = 'Assets/Art/UI/Portraits';
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  copy(path.join(pack('Portraits_v1'), 'Portraits/Eleonore/Eleonore1.png'), `${dir}/maren.png`);
  textureMeta(`${dir}/maren.png`, 100, null, { x: 0.5, y: 0.5 });
  await sharp(path.join(pack('Battle_maid FREE'), 'Battle_maid/idle.png'))
    .extract({ left: 170, top: 30, width: 40, height: 40 })
    .resize(96, 96, { kernel: 'nearest' })
    .png()
    .toFile(path.join(root, `${dir}/pip.png`));
  textureMeta(`${dir}/pip.png`, 100, null, { x: 0.5, y: 0.5 });
  console.log('portraits: maren, pip');
}

// ---------------------------------------------------------------------------------------------------- UI kit
// Framed pieces with their 9-slice borders (pixels: left, bottom, right, top).
{
  const gui = path.join(pack('Fantasy Minimal Pixel Art GUI by eta-commercial-free'), 'UI');
  const dir = 'Assets/Art/UI/Kit';
  const b = (l, bo, r, t) => ({ left: l, bottom: bo, right: r, top: t });
  const PIECES = [
    ['Panel', 'RectangleBox_96x96.png', b(10, 10, 10, 10)],
    ['Slot', 'ItemBox_24x24.png', b(5, 5, 5, 5)],
    ['SlotHighlight', 'HighlightSlot_26x26.png', b(8, 8, 8, 8)],
    ['Button', 'Button_52x14.png', b(7, 4, 7, 4)],
    ['ButtonHighlight', 'HighlightButton_60x23.png', b(9, 8, 9, 8)],
    ['TitleBox', 'TitleBox_64x16.png', b(7, 5, 7, 5)],
    ['ValueBar', 'ValueBar_128x16.png', b(5, 5, 5, 5)],
    ['TabBox', 'MenusBox_34x34.png', b(8, 8, 8, 8)],
    ['PortraitBox', 'HotkeyBox_34x34.png', b(8, 8, 8, 8)],
    ['Coin', 'CoinIcon_16x18.png', null],
    ['ArrowLeft', 'LeftArrowButton_7x10.png', null],
    ['ArrowRight', 'RightArrowButton_7x10.png', null],
  ];
  for (const [name, file, border] of PIECES) {
    copy(path.join(gui, file), `${dir}/${name}.png`);
    textureMeta(`${dir}/${name}.png`, 100, null, { x: 0.5, y: 0.5 }, border);
  }
  // menu tab icons: 4 cells of 34 x 34 (map = quests, figure = party, chest = bag, gear = system)
  const rel = `${dir}/MenuIcons.png`;
  copy(path.join(gui, 'MenusIcons_34x34.png'), rel);
  const sprites = ['quests', 'party', 'bag', 'system'].map((n, i) => ({ id: spriteId(`MenuIcon_${n}`), name: n, x: i * 34, y: 0, width: 34, height: 34, pivot: { x: 0.5, y: 0.5 } }));
  const guid = textureMeta(rel, 100, sprites, { x: 0.5, y: 0.5 });
  writeJson(`${dir}/menuIcons.generated.json`, Object.fromEntries(sprites.map((s) => [s.name, `${guid}#${s.id}`])));
  console.log(`ui kit: ${PIECES.length} pieces + menu icons`);
}

// ---------------------------------------------------------------------------------------------------- UI sounds
{
  const SOUNDS = [
    ['10_UI_Menu_SFX/001_Hover_01.wav', 'UiMove.mp3'],
    ['10_UI_Menu_SFX/013_Confirm_03.wav', 'UiConfirm.mp3'],
    ['10_UI_Menu_SFX/029_Decline_09.wav', 'UiCancel.mp3'],
    ['10_UI_Menu_SFX/033_Denied_03.wav', 'UiDenied.mp3'],
    ['10_UI_Menu_SFX/051_use_item_01.wav', 'UseItem.mp3'],
    ['10_UI_Menu_SFX/070_Equip_10.wav', 'Equip.mp3'],
    ['10_UI_Menu_SFX/079_Buy_sell_01.wav', 'BuySell.mp3'],
    ['10_UI_Menu_SFX/092_Pause_04.wav', 'MenuOpen.mp3'],
    ['10_UI_Menu_SFX/098_Unpause_04.wav', 'MenuClose.mp3'],
    ['8_Buffs_Heals_SFX/02_Heal_02.wav', 'Heal.mp3'],
    ['8_Buffs_Heals_SFX/16_Atk_buff_04.wav', 'LevelUp.mp3'],
  ];
  const src = pack('RPG_Essentials_Free');
  for (const [from, to] of SOUNDS) {
    const rel = `Assets/Audio/Sfx/${to}`;
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    execFileSync(ffmpeg, ['-y', '-loglevel', 'error', '-i', path.join(src, from), '-ac', '1', '-codec:a', 'libmp3lame', '-b:a', '64k', path.join(root, rel)]);
    writeJson(`${rel}.meta`, { guid: guidOf(rel), importer: {} });
  }
  console.log(`ui sounds: ${SOUNDS.length}`);
}
console.log('done');
