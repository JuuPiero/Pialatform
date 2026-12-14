// Draws Lumera's menu / HUD kit ("Wave" look: night-navy glass, thin champagne lines, line-art icons) as SVG and
// rasterizes it with sharp into Assets/Art/UI/Wave/*.png, plus trimmed party portraits from the characters' idle
// frames (Assets/Art/UI/Wave/Portraits/<id>.png, nearest-neighbour). Writes a .meta for new files (fixed GUIDs from
// the file name, 9-slice borders below); existing metas are kept. Deterministic.
//   node Tools~/gen-ui-art.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sharp = createRequire(path.resolve(root, '../PiaEngine/package.json'))('sharp');
const OUT = 'Assets/Art/UI/Wave';
fs.mkdirSync(path.join(root, OUT, 'Portraits'), { recursive: true });

const guidOf = (rel) => crypto.createHash('md5').update(`lumera-ui:${rel}`).digest('hex');

function writeMeta(rel, { border = 0, filter = 'Bilinear' } = {}) {
  const file = path.join(root, rel + '.meta');
  if (fs.existsSync(file)) return;
  const importer = { filterMode: filter, pixelsPerUnit: 100, wrapMode: 'Clamp', spriteMode: 'Single', spritePivot: { x: 0.5, y: 0.5 } };
  if (border) importer.spriteBorder = { left: border, bottom: border, right: border, top: border };
  fs.writeFileSync(file, JSON.stringify({ guid: guidOf(rel), importer }, null, 2) + '\n');
}

async function svg(name, w, h, body, opts = {}) {
  const rel = `${OUT}/${name}.png`;
  const doc = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
  await sharp(Buffer.from(doc)).png().toFile(path.join(root, rel));
  writeMeta(rel, opts);
}

// ------------------------------------------------------------------------------------------------ deterministic noise

let seed = 1234567;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

// ------------------------------------------------------------------------------------------------ backgrounds

{
  // menu backdrop: deep night sky, a faint nebula band, a pale horizon glow, stars
  let stars = '';
  for (let i = 0; i < 140; i++) {
    const x = rand() * 512, y = rand() * 288, r = rand() < 0.08 ? 1.1 : 0.45 + rand() * 0.4;
    stars += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#fff" opacity="${(0.25 + rand() * 0.6).toFixed(2)}"/>`;
  }
  await svg(
    'Backdrop',
    512,
    288,
    `<defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1020"/><stop offset="0.62" stop-color="#16213a"/><stop offset="1" stop-color="#3a4a66"/></linearGradient>
      <radialGradient id="neb" cx="0.62" cy="0.38" r="0.55"><stop offset="0" stop-color="#5b6fae" stop-opacity="0.32"/><stop offset="1" stop-color="#5b6fae" stop-opacity="0"/></radialGradient>
      <radialGradient id="neb2" cx="0.2" cy="0.75" r="0.45"><stop offset="0" stop-color="#2f6f8a" stop-opacity="0.22"/><stop offset="1" stop-color="#2f6f8a" stop-opacity="0"/></radialGradient>
      <linearGradient id="left" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#060a14" stop-opacity="0.75"/><stop offset="0.45" stop-color="#060a14" stop-opacity="0"/></linearGradient>
    </defs>
    <rect width="512" height="288" fill="url(#sky)"/>
    <rect width="512" height="288" fill="url(#neb)"/>
    <rect width="512" height="288" fill="url(#neb2)"/>
    ${stars}
    <circle cx="380" cy="150" r="118" fill="none" stroke="#c9d6ff" stroke-opacity="0.08" stroke-width="1"/>
    <circle cx="380" cy="150" r="96" fill="none" stroke="#c9d6ff" stroke-opacity="0.05" stroke-width="0.6"/>
    <rect width="512" height="288" fill="url(#left)"/>`,
  );

  // soft radial light (selected rail tab, behind the showcased character)
  await svg(
    'Glow',
    128,
    128,
    `<defs><radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <rect width="128" height="128" fill="url(#g)"/>`,
  );

  // dark strip fading to the right (HUD backings, toasts) and a gold band fading right (detail headers)
  await svg(
    'Fade',
    256,
    32,
    `<defs><linearGradient id="f" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="0.6" stop-color="#fff" stop-opacity="0.55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect width="256" height="32" fill="url(#f)"/>`,
  );
  // vertical shade: clear at the top, solid at the bottom (dialogue backing)
  await svg(
    'Shade',
    16,
    128,
    `<defs><linearGradient id="v" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.45" stop-color="#fff" stop-opacity="0.7"/><stop offset="1" stop-color="#fff" stop-opacity="1"/></linearGradient></defs>
    <rect width="16" height="128" fill="url(#v)"/>`,
  );
  await svg(
    'Band',
    256,
    64,
    `<defs><linearGradient id="b" x1="0" x2="1"><stop offset="0" stop-color="#c9a254"/><stop offset="0.55" stop-color="#a98a4c" stop-opacity="0.75"/><stop offset="1" stop-color="#6b5a3a" stop-opacity="0"/></linearGradient>
    <linearGradient id="t" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.25"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
    <rect width="256" height="64" fill="url(#b)"/><rect width="256" height="30" fill="url(#t)"/>
    <rect y="62" width="256" height="2" fill="#f3dc9a" opacity="0.9"/>`,
  );
}

// ------------------------------------------------------------------------------------------------ frames / slots / buttons

{
  // item / character card: lit from the top, 1 px rim
  await svg(
    'Card',
    96,
    120,
    `<defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#46506a"/><stop offset="0.55" stop-color="#262d40"/><stop offset="1" stop-color="#141927"/></linearGradient></defs>
    <rect x="1" y="1" width="94" height="118" rx="7" fill="url(#c)" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.5"/>`,
    { border: 14 },
  );
  // selection outline (tinted by the Image color)
  await svg('Frame', 48, 48, `<rect x="2" y="2" width="44" height="44" rx="8" fill="none" stroke="#fff" stroke-width="3"/>`, { border: 14 });
  // button: grey body + bright rim, tinted by the Button's colors (navy normally, warm when selected)
  await svg(
    'Button',
    128,
    48,
    `<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9a9a9a"/><stop offset="1" stop-color="#6e6e6e"/></linearGradient></defs>
    <rect x="1" y="1" width="126" height="46" rx="5" fill="url(#b)" stroke="#fff" stroke-width="1.6"/>
    <path d="M6 9 V5 H10 M122 9 V5 H118 M6 39 V43 H10 M122 39 V43 H118" fill="none" stroke="#fff" stroke-width="1.4"/>`,
    { border: 16 },
  );
  // light button (primary actions: dark text)
  await svg(
    'ButtonLight',
    128,
    48,
    `<defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f4f1"/><stop offset="1" stop-color="#d4d5d3"/></linearGradient></defs>
    <rect x="1" y="1" width="126" height="46" rx="3" fill="url(#b)" stroke="#9fa3a8" stroke-width="1.2"/>
    <path d="M100 47 C108 30 116 22 127 18 M110 47 C116 36 121 31 127 29" fill="none" stroke="#b9bcc0" stroke-width="1"/>`,
    { border: 16 },
  );
  // a row pill (stat rows, list rows); white, tinted
  await svg('Round', 32, 32, `<rect width="32" height="32" rx="9" fill="#fff"/>`, { border: 12 });
  // rings / discs (HUD portraits, skill buttons)
  await svg('Disc', 128, 128, `<circle cx="64" cy="64" r="62" fill="#fff"/>`);
  await svg('Ring', 128, 128, `<circle cx="64" cy="64" r="60" fill="none" stroke="#fff" stroke-width="4"/>`);
  await svg(
    'RingDeco',
    128,
    128,
    `<circle cx="64" cy="64" r="58" fill="none" stroke="#fff" stroke-width="3"/>
     <path d="M64 1 L68 6 L64 11 L60 6 Z M64 117 L68 122 L64 127 L60 122 Z" fill="#fff"/>
     <circle cx="64" cy="64" r="51" fill="none" stroke="#fff" stroke-opacity="0.35" stroke-width="1.2" stroke-dasharray="3 5"/>`,
  );
  // section line: a hairline ending in a small diamond (sliced: the diamond stays at the right end)
  await svg(
    'Line',
    64,
    12,
    `<rect x="0" y="5.4" width="52" height="1.2" fill="#fff"/><path d="M58 1 L63 6 L58 11 L53 6 Z" fill="none" stroke="#fff" stroke-width="1.2"/>`,
    { border: 14 },
  );
  await svg('Diamond', 24, 24, `<path d="M12 1 L23 12 L12 23 L1 12 Z" fill="#fff"/>`);
}

// ------------------------------------------------------------------------------------------------ icons (white line art, 96 px)

const S = 'fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"';
const S4 = S.replace('stroke-width="5"', 'stroke-width="4"');
const gear = (() => {
  // 8 teeth: valley (r 28) → tooth (r 37) → tooth → valley
  const p = (a, r) => `${(48 + Math.cos(a) * r).toFixed(1)} ${(48 + Math.sin(a) * r).toFixed(1)}`;
  let d = "";
  for (let i = 0; i < 8; i++) {
    const c = (i / 8) * Math.PI * 2;
    d += `${i === 0 ? "M" : "L"}${p(c - 0.24, 28)} L${p(c - 0.15, 37)} L${p(c + 0.15, 37)} L${p(c + 0.24, 28)} `;
  }
  return d + "Z";
})();
const star = (cx, cy, R, r, n, rot = -Math.PI / 2) => {
  let d = '';
  for (let i = 0; i < n * 2; i++) {
    const a = rot + (i / (n * 2)) * Math.PI * 2, rr = i % 2 === 0 ? R : r;
    d += `${i === 0 ? 'M' : 'L'}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)} `;
  }
  return d + 'Z';
};
const ICONS = {
  party: `<circle cx="40" cy="34" r="13" ${S}/><path d="M16 80 C16 58 64 58 64 80" ${S}/><path d="M60 22 A12 12 0 1 1 66 45" ${S}/><path d="M70 56 C78 58 84 66 84 78" ${S}/>`,
  bag: `<rect x="22" y="30" width="52" height="54" rx="11" ${S}/><path d="M37 30 V24 A11 11 0 0 1 59 24 V30" ${S}/><rect x="34" y="56" width="28" height="16" rx="4" ${S}/><path d="M22 48 H74" ${S}/>`,
  quests: `<path d="M28 12 H60 L72 24 V84 H28 Z" ${S}/><path d="M60 12 V24 H72" ${S}/><path d="M50 36 V58" ${S}/><circle cx="50" cy="70" r="3.6" fill="#fff"/>`,
  map: `<circle cx="48" cy="48" r="34" ${S}/><path d="M48 20 L57 48 L48 76 L39 48 Z" ${S}/><path d="M48 20 L57 48 L39 48 Z" fill="#fff"/><path d="M48 6 V12 M48 84 V90 M6 48 H12 M84 48 H90" ${S}/>`,
  system: `<path d="${gear}" ${S}/><circle cx="48" cy="48" r="11" ${S}/>`,
  close: `<path d="M22 22 L74 74 M74 22 L22 74" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="${star(48, 48, 14, 4, 4, 0)}" fill="#fff"/>`,
  back: `<path d="M58 22 L32 48 L58 74" ${S}/><path d="M34 48 H80" ${S}/>`,
  hp: `<path d="M48 80 C20 60 12 44 18 32 C24 20 40 20 48 33 C56 20 72 20 78 32 C84 44 76 60 48 80 Z" ${S}/><path d="M34 46 H44 L48 38 L53 56 L57 46 H64" ${S4}/>`,
  atk: `<path d="M24 72 L70 26 L74 22 L76 20 M30 78 L18 66 M20 80 L16 76" ${S}/><path d="M72 72 L26 26 L20 20 M66 78 L78 66 M76 80 L80 76" ${S}/>`,
  def: `<path d="M48 12 L78 22 V46 C78 64 66 76 48 84 C30 76 18 64 18 46 V22 Z" ${S}/><path d="M48 26 V70" ${S4}/>`,
  crit: `<path d="${star(48, 48, 36, 10, 4)}" ${S}/><circle cx="48" cy="48" r="4" fill="#fff"/>`,
  critdmg: `<path d="${star(48, 48, 36, 16, 8)}" ${S}/><path d="${star(48, 48, 14, 5, 4)}" fill="#fff"/>`,
  check: `<circle cx="48" cy="48" r="34" ${S}/><path d="M32 49 L44 61 L66 36" ${S}/>`,
  lock: `<rect x="24" y="42" width="48" height="40" rx="7" ${S}/><path d="M34 42 V32 A14 14 0 0 1 62 32 V42" ${S}/><circle cx="48" cy="61" r="4" fill="#fff"/>`,
  talent: `<path d="${star(48, 30, 16, 6, 4)}" ${S4}/><path d="M48 48 V84 M48 62 L30 72 M48 70 L66 78" ${S}/><circle cx="30" cy="72" r="4" fill="#fff"/><circle cx="66" cy="78" r="4" fill="#fff"/>`,
  settings: `<path d="M18 30 H78 M18 48 H78 M18 66 H78" ${S}/><circle cx="36" cy="30" r="7" ${S}/><circle cx="62" cy="48" r="7" ${S}/><circle cx="42" cy="66" r="7" ${S}/>`,
  shop: `<path d="M16 36 L24 18 H72 L80 36 Z" ${S}/><path d="M22 36 V80 H74 V36" ${S}/><path d="M40 80 V58 H56 V80" ${S}/>`,
  coin: `<circle cx="48" cy="48" r="34" fill="#e9edf3"/><circle cx="48" cy="48" r="34" fill="none" stroke="#8d97a8" stroke-width="3"/><circle cx="48" cy="48" r="24" fill="none" stroke="#9aa5b6" stroke-width="3"/><path d="M48 32 A10 10 0 1 1 38 46 A6 6 0 1 1 48 48" fill="none" stroke="#7d889a" stroke-width="3.5" stroke-linecap="round"/>`,
};
for (const [name, body] of Object.entries(ICONS)) await svg(`Icon_${name}`, 96, 96, body);

// ------------------------------------------------------------------------------------------------ party portraits

/** Horizontal nudge of the HUD head crop (pixels of the sprite: weapons stick out on one side). */
const HEAD_SHIFT = { vex: 0, aero: 0 };
const PORTRAITS = [
  ['aria', 'Aria', 'Aria_Idle_0'],
  ['rhea', 'Rhea', 'Rhea_0'],
  ['vex', 'Vex', 'Vex_0'],
  ['aero', 'Aero', 'Aero_Idle_0'],
];
for (const [id, folder, frame] of PORTRAITS) {
  const src = path.join(root, `Assets/Art/Characters/${folder}/${folder}.png`);
  const meta = JSON.parse(fs.readFileSync(src + '.meta', 'utf8').replace(/^﻿/, ''));
  const s = meta.importer.sprites.find((x) => x.name === frame);
  const info = await sharp(src).metadata();
  const crop = await sharp(src).extract({ left: s.x, top: info.height - s.y - s.height, width: s.width, height: s.height }).png().toBuffer();
  const trimmed = await sharp(crop).trim({ threshold: 0 }).png().toBuffer();
  const ti = await sharp(trimmed).metadata();
  const rel = `${OUT}/Portraits/${id}.png`;
  // 1 px transparent margin (point filtering at the edges), scaled ×4 so bilinear UI scaling stays crisp enough
  await sharp(trimmed)
    .extend({ top: 1, bottom: 1, left: 1, right: 1, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .resize((ti.width + 2) * 4, (ti.height + 2) * 4, { kernel: 'nearest' })
    .png()
    .toFile(path.join(root, rel));
  writeMeta(rel, { filter: 'Point' });

  // HUD head: the top of the sprite, square, on a night disc, cut to a circle (no UI Mask needed)
  const side = Math.min(ti.width, Math.round(ti.height * 0.56));
  const left = Math.max(0, Math.min(ti.width - side, Math.round((ti.width - side) / 2) + (HEAD_SHIFT[id] ?? 0)));
  const head = await sharp(trimmed).extract({ left, top: 0, width: side, height: side }).resize(104, 104, { kernel: 'nearest' }).png().toBuffer();
  const disc = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><radialGradient id="g" cx="0.5" cy="0.35" r="0.7"><stop offset="0" stop-color="#4a5a80"/><stop offset="1" stop-color="#141b2c"/></radialGradient></defs><circle cx="64" cy="64" r="63" fill="url(#g)"/></svg>`;
  const circle = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><circle cx="64" cy="64" r="63" fill="#fff"/></svg>`);
  const headRel = `${OUT}/Portraits/${id}_head.png`;
  const flat = await sharp(Buffer.from(disc)).composite([{ input: head, left: 12, top: 18 }]).png().toBuffer();
  await sharp(flat).composite([{ input: circle, blend: 'dest-in' }]).png().toFile(path.join(root, headRel));
  writeMeta(headRel);
}

console.log('UI art written to', OUT);
