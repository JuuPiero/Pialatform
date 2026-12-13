// Makes GameRoot.content of every scene that has a GameRoot list exactly the files of Assets/Data (by GUID, sorted by
// path), so new content files reach the game without the editor's Lumera ▸ Content window. Writes .meta files for data
// files that have none (GUID = md5 of 'lumera:' + project path, like the other tools).
//   node Tools~/sync-content.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const strip = (t) => t.replace(/^﻿/, '');

function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.json')) out.push(p);
  }
  return out;
}

const files = walk(path.join(ROOT, 'Assets/Data'), []).sort();
const guids = files.map((f) => {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  const meta = `${f}.meta`;
  if (!fs.existsSync(meta)) {
    const guid = crypto.createHash('md5').update(`lumera:${rel}`).digest('hex');
    fs.writeFileSync(meta, `${JSON.stringify({ guid, importer: {} }, null, 2)}\n`);
    console.log(`meta written: ${rel}`);
  }
  return JSON.parse(strip(fs.readFileSync(meta, 'utf8'))).guid;
});

for (const name of fs.readdirSync(path.join(ROOT, 'Assets/Scenes'))) {
  if (!name.endsWith('.scene.json')) continue;
  const file = path.join(ROOT, 'Assets/Scenes', name);
  const text = strip(fs.readFileSync(file, 'utf8'));
  // the content array of the GameRoot component: replace its body textually (keeps the rest of the file untouched)
  const at = text.indexOf('"type": "GameRoot"');
  if (at < 0) continue;
  const start = text.indexOf('"content": [', at);
  const end = text.indexOf(']', start);
  const indent = text.slice(text.lastIndexOf('\n', start) + 1, start);
  const body = guids.map((g) => `${indent}  "${g}"`).join(',\n');
  const next = `${text.slice(0, start)}"content": [\n${body}\n${indent}${text.slice(end)}`;
  if (next !== text) {
    fs.writeFileSync(file, next);
    console.log(`${name}: ${guids.length} content files`);
  } else console.log(`${name}: up to date (${guids.length})`);
}
