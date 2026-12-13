// Writes the prefabs of the phase-4 world objects (Assets/Prefabs/Waypoint|Lever|Herb|LumenSeed.prefab.json):
// a SpriteRenderer of Assets/Art/Props/World/World.png + an ObjectView (+ the interact prompt for levers, copied from
// the chest's). Ids / GUIDs of existing files are kept, so re-running only refreshes the data.
//   node "Tools~/make-world-prefabs.mjs"
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PREFABS = join(ROOT, 'Assets/Prefabs');
const ART = 'Assets/Art/Props/World/World.png';
const LIT = 'dd23bfb69b658f1bc6d34fe25608aa4d'; // Sprite-Lit-Default

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, ''));
const newId = () => 'lr' + randomBytes(6).toString('hex');

/** The chest's prompt objects (Prompt + Back), re-parented and re-identified. */
function promptObjects(parentId, ids) {
  const chest = readJson(join(PREFABS, 'Chest.prefab.json'));
  const prompt = structuredClone(chest.objects.find((o) => o.name === 'Prompt'));
  const back = structuredClone(chest.objects.find((o) => o.name === 'Back'));
  prompt.id = ids.prompt ?? newId();
  back.id = ids.back ?? newId();
  prompt.parent = parentId;
  back.parent = prompt.id;
  prompt.components[0].data.position = [0, 1.5, 0];
  prompt.components[0].data.scale = [1, 1, 1];
  return [prompt, back];
}

function prefab({ name, sprite, onSprite = '', order = 3, prompt = false, bob = 0, scale = 1 }) {
  const file = join(PREFABS, `${name}.prefab.json`);
  const old = existsSync(file) ? readJson(file) : null;
  const ids = {
    root: old?.objects[0]?.id,
    prompt: old?.objects.find((o) => o.name === 'Prompt')?.id,
    back: old?.objects.find((o) => o.name === 'Back')?.id,
  };
  const rootId = ids.root ?? newId();
  const extra = prompt ? promptObjects(rootId, ids) : [];
  const view = {
    idleClip: '',
    openClip: '',
    holdTime: 0.6,
    fadeTime: 0.5,
    facePlayer: false,
    artFacesRight: true,
    bobHeight: bob,
    bobSpeed: 0.6,
    objectId: 0,
    onSprite: onSprite ? `${ART}#${onSprite}` : '',
    prompt: prompt ? extra[0].id : null,
    promptText: prompt ? { go: extra[0].id, type: 'TextMeshPro', index: 0 } : null,
  };
  const data = {
    version: 2,
    name,
    objects: [
      {
        id: rootId,
        name,
        active: true,
        tag: 'Untagged',
        layer: 0,
        parent: null,
        components: [
          { type: 'Transform', data: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [scale, scale, 1] } },
          {
            type: 'SpriteRenderer',
            enabled: true,
            data: {
              sprite: `${ART}#${sprite}`,
              color: [1, 1, 1, 1],
              flipX: false,
              flipY: false,
              drawMode: 'Simple',
              size: [1, 1],
              maskInteraction: 'None',
              sharedMaterials: [LIT],
              sortingLayerID: 0,
              sortingOrder: order,
              pixelsPerUnit: 100,
            },
          },
          { type: 'ObjectView', enabled: true, data: view },
        ],
      },
      ...extra,
    ],
  };
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  if (!existsSync(file + '.meta')) writeFileSync(file + '.meta', JSON.stringify({ guid: randomBytes(16).toString('hex') }, null, 2) + '\n');
  console.log('wrote', name);
}

prefab({ name: 'Waypoint', sprite: 'World_Waypoint', onSprite: 'World_WaypointLit', order: 2, scale: 1.25 });
prefab({ name: 'Lever', sprite: 'World_LeverOff', onSprite: 'World_LeverOn', order: 3, prompt: true });
prefab({ name: 'Herb', sprite: 'World_Herb', order: 3 });
prefab({ name: 'LumenSeed', sprite: 'World_Seed', order: 3, bob: 0.1 });
