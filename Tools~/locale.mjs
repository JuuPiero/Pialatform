// Collects every English string the game shows and writes the translation tables (Assets/Locale/<lang>.json), keeping
// the translations already there. Sources: content display fields (the ones Game/i18n/ContentText.ts translates),
// static labels of scenes / prefabs, code strings passed to tr / trf / trMessage, and the few code tables shown
// through tr (settings, menu tabs, prompts, Fx labels, Sim deny reasons, title statuses).
// Also writes the .meta of each table and lists the tables in GameRoot.locales of World.scene.json.
//   node Tools~/locale.mjs            update the tables
//   node Tools~/locale.mjs --check    exit 1 when a string has no translation (content.test.ts runs it)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const LANGS = [{ id: 'vi', name: 'Tiếng Việt' }];
const strip = (t) => t.replace(/^﻿/, '');
const readJson = (f) => JSON.parse(strip(fs.readFileSync(f, 'utf8')));
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');

function walk(dir, ext, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, out);
    else if (e.name.endsWith(ext)) out.push(p);
  }
  return out.sort();
}

/** English strings in first-seen order, each with where it came from (for translators). */
const strings = new Map();
function add(s, where) {
  if (typeof s !== 'string' || !/[A-Za-z]/.test(s)) return;
  if (!strings.has(s)) strings.set(s, where);
}

// ---------------------------------------------------------------- content
for (const f of walk(path.join(ROOT, 'Assets/Data'), '.json')) {
  const j = readJson(f);
  const at = rel(f);
  switch (j.kind) {
    case 'character':
      add(j.name, at);
      add(j.element, `${at} element`);
      add(j.weaponType, `${at} weaponType`);
      for (const t of j.talents ?? []) {
        add(t.name, at);
        add(t.description, at);
      }
      break;
    case 'enemy':
    case 'region':
    case 'waypoint':
    case 'npc':
    case 'shop':
      add(j.name, at);
      break;
    case 'room':
      add(j.name, at);
      for (const h of j.hints ?? []) add(h.text, at);
      for (const k of Object.keys(j.exits ?? {})) add(j.exits[k].blocked, `${at} exit ${k}`);
      break;
    case 'item':
      add(j.name, at);
      add(j.description, at);
      add(j.category, `${at} category`);
      break;
    case 'quest':
      add(j.name, at);
      add(j.description, at);
      for (const s of j.steps) add(s.text, at);
      break;
    case 'dialogue':
      add(j.speaker, at);
      for (const n of j.nodes) {
        add(n.speaker, at);
        add(n.text, `${at} ${n.id}`);
        for (const c of n.choices ?? []) add(c.text, `${at} ${n.id}`);
      }
      break;
    case 'reactions':
      for (const r of j.reactions) add(r.name, at);
      break;
  }
}

// ---------------------------------------------------------------- static labels of scenes and prefabs
for (const f of [...walk(path.join(ROOT, 'Assets/Scenes'), '.scene.json'), ...walk(path.join(ROOT, 'Assets/Prefabs'), '.prefab.json')]) {
  for (const o of readJson(f).objects ?? []) {
    for (const c of o.components ?? []) if (c.type === 'TextMeshProUGUI' && c.data?.text) add(c.data.text, `${rel(f)} ${o.name}`);
  }
}

// ---------------------------------------------------------------- code
const LITERAL = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
const unescape = (s) => s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
/** Arguments text of every call of `name(` (balanced parentheses), from `src`. */
function callArgs(src, name) {
  const out = [];
  const re = new RegExp(`(?<![\\w.])${name.replace('.', '\\.')}\\(`, 'g');
  for (let m; (m = re.exec(src)); ) {
    let depth = 1;
    let i = m.index + m[0].length;
    const start = i;
    let quote = '';
    for (; i < src.length && depth > 0; i++) {
      const ch = src[i];
      if (quote) {
        if (ch === '\\') i++;
        else if (ch === quote) quote = '';
      } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    out.push(src.slice(start, i - 1));
  }
  return out;
}
/** The first argument (top-level comma). */
function firstArg(args) {
  let depth = 0;
  let quote = '';
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if (ch === ')' || ch === ']' || ch === '}') depth--;
    else if (ch === ',' && depth === 0) return args.slice(0, i);
  }
  return args;
}
function literals(text, where, filter = () => true) {
  for (const m of text.matchAll(LITERAL)) {
    // a value compared with (`kind === 'chest' ? …`) is not shown
    if (/[!=]==\s*$/.test(text.slice(0, m.index))) continue;
    const s = unescape(m[1] ?? m[2]);
    if (filter(s)) add(s, where);
  }
}
const prose = (s) => /^[A-Z‹(]/.test(s) || s.includes(' ');
const LAYOUT = new Set(['Left', 'Center', 'Right', 'Middle', 'Top', 'Bottom', 'NoWrap', 'Normal', 'None', 'Sliced', 'Simple', 'Point', 'Scale With Screen Size', 'Idle', 'Talk']);

for (const f of walk(path.join(ROOT, 'Assets/Scripts'), '.ts')) {
  const src = fs.readFileSync(f, 'utf8');
  const at = rel(f);
  for (const name of ['tr', 'trMessage', 'Loc.tr']) for (const a of callArgs(src, name)) literals(a, at);
  for (const a of callArgs(src, 'trf')) literals(firstArg(a), at);
  // strings shown through tr further down the line
  for (const name of ['setStatus', 'this.showAccount', 'this.showCoop', 'this.label', 'this.button', 'this.text', 'this.ctaButton', 'text'])
    for (const a of callArgs(src, name)) literals(a, at, (s) => prose(s) && !LAYOUT.has(s));
  if (at.endsWith('Sim/rpg/PartyRpg.ts') || at.endsWith('Sim/rpg/talents.ts')) {
    for (const a of callArgs(src, 'this.deny')) literals(a, at, (s) => !s.includes('${') && !s.startsWith('unknown'));
    for (const m of src.matchAll(/return '([a-z][^']*)';/g)) add(m[1], at);
  }
  if (at.endsWith('save/GameSettings.ts')) for (const line of src.split('\n')) if (line.includes('new SettingDef(') || line.includes('_NAMES =')) literals(line, at, prose);
  if (at.endsWith('menu/GameMenu.ts')) for (const m of src.matchAll(/const names = \[([^\]]*)\]/g)) literals(m[1], at);
  if (at.endsWith('view/ObjectView.ts')) for (const m of src.matchAll(/(?:talk|open|pull)Text = '([^']+)'/g)) add(m[1], at);
  if (at.endsWith('ui/Hud.ts')) for (const m of src.matchAll(/completeTitle = '([^']+)'/g)) add(m[1], at);
  if (at.endsWith('fx/FxDirector.ts')) add('Enraged', at);
}

// ---------------------------------------------------------------- tables
const check = process.argv.includes('--check');
let missing = 0;
const tableGuids = [];
for (const lang of LANGS) {
  const file = path.join(ROOT, 'Assets/Locale', `${lang.id}.json`);
  const old = fs.existsSync(file) ? readJson(file) : null;
  const known = new Map((old?.entries ?? []).map((e) => [e.en, e.text]));
  const entries = [...strings.keys()].map((en) => ({ en, text: known.get(en) ?? '' }));
  const empty = entries.filter((e) => !e.text);
  missing += empty.length;
  const dropped = [...known.keys()].filter((k) => !strings.has(k));
  if (check) {
    for (const e of empty) console.log(`${lang.id}: untranslated: ${JSON.stringify(e.en)}  (${strings.get(e.en)})`);
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ kind: 'locale', id: lang.id, name: lang.name, entries }, null, 2)}\n`);
    console.log(`${rel(file)}: ${entries.length} strings, ${empty.length} untranslated, ${dropped.length} dropped`);
    for (const d of dropped) console.log(`  dropped: ${JSON.stringify(d)}`);
  }
  const meta = `${file}.meta`;
  if (!fs.existsSync(meta) && !check) fs.writeFileSync(meta, `${JSON.stringify({ guid: crypto.createHash('md5').update(`lumera:${rel(file)}`).digest('hex'), importer: {} }, null, 2)}\n`);
  if (fs.existsSync(meta)) tableGuids.push(readJson(meta).guid);
}

if (!check) {
  // GameRoot.locales of World.scene.json (after its content array)
  const scene = path.join(ROOT, 'Assets/Scenes/World.scene.json');
  let text = strip(fs.readFileSync(scene, 'utf8'));
  const at = text.indexOf('"type": "GameRoot"');
  const body = tableGuids.map((g) => `              "${g}"`).join(',\n');
  const list = `"locales": [\n${body}\n            ]`;
  const parsed = JSON.parse(text);
  const root = parsed.objects.flatMap((o) => o.components).find((c) => c.type === 'GameRoot');
  const has = text.indexOf('"locales": [', at);
  if (root?.data && 'locales' in root.data) {
    const end = text.indexOf(']', has) + 1;
    text = text.slice(0, has) + list + text.slice(end);
  } else {
    const c = text.indexOf('"content": [', at);
    const end = text.indexOf(']', c) + 1;
    text = `${text.slice(0, end)},\n            ${list}${text.slice(end)}`;
  }
  fs.writeFileSync(scene, text);
}
if (check && missing > 0) process.exit(1);
