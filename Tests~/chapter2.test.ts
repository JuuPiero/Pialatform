// Region 3 check: the Veil Bastion chain played through the Sim on the real content — Maren opens the mist east of
// the Sunken Heart, the Mistgate waypoint, the Oubliette's lever gate, the ramparts up to the Throne of Veils, the
// Veil Sentinel fought by the boss bot (both phases, crescents jumped, blink-cuts dodged), the third shard, Maren.
// Starts where chapter1.test.ts ends (quest.drowned done), with a party levelled for the region.
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import { Projectile } from '../Assets/Scripts/Sim/actors/Projectile';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_INTERACT, BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { Command } from '../Assets/Scripts/Sim/rpg/Command';
import type { PartyRpg } from '../Assets/Scripts/Sim/rpg/PartyRpg';
import { Profile, QuestProgress } from '../Assets/Scripts/Sim/rpg/Profile';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { Room } from '../Assets/Scripts/Sim/world/Room';
import { CELL_CRATE, CELL_EMPTY, CELL_GATE, CELL_HAZARD, CELL_PLATFORM, CELL_SOLID } from '../Assets/Scripts/Sim/world/TileGrid';
import { BossBot } from './bots';
import { assert, done, loadContent, test } from './harness';

console.log('chapter2');

const content = loadContent();

function run(s: LocalSession, n: number, buttons = 0): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    s.setInput(0, buttons);
    s.step();
    out.push(...s.drainEvents());
  }
  return out;
}
const rpg = (s: LocalSession): PartyRpg => s.party(0)!.rpg!;
const field = (s: LocalSession): PlayerActor => s.party(0)!.field;
function place(s: LocalSession, x: number, y: number): void {
  const p = field(s);
  p.x = p.prevX = x;
  p.y = p.prevY = y;
  p.vx = p.vy = 0;
}
function interact(s: LocalSession, defId: string): SimEvent[] {
  const o = s.world.objects.find((x) => x.defId === defId);
  assert(o, `no object '${defId}' in ${s.world.room.id}`);
  place(s, o.x, o.y);
  run(s, 2);
  return [...run(s, 1, BTN_INTERACT), ...run(s, 1)];
}
function talkThrough(s: LocalSession): string[] {
  const lines: string[] = [];
  const r = rpg(s);
  for (let guard = 0; r.dialogue && guard < 50; guard++) {
    lines.push(r.dialogue.node.text);
    s.command(0, r.dialogue.choices.length ? new Command('choose', '', '', 0) : new Command('advance'));
    s.drainEvents();
  }
  return lines;
}
function questStep(s: LocalSession, id: string): number {
  const q = rpg(s).profile.quest(id);
  return q ? (q.done ? 99 : q.step) : -1;
}
function hold(s: LocalSession, buttons: number, until: () => boolean, max: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < max && !until(); i++) out.push(...run(s, 1, buttons));
  return out;
}
function clearEnemies(s: LocalSession): void {
  for (const a of s.world.actors) if (a instanceof EnemyActor && !a.dead) a.die(s.world);
  run(s, 30);
}

test('chapter 2: the Veil Bastion, its lever gate, the Veil Sentinel, the third shard', () => {
  const profile = Profile.newGame(content);
  profile.setFlag('prologueDone');
  profile.setFlag('chapter1Done');
  const drowned = new QuestProgress('quest.drowned');
  drowned.done = true;
  drowned.step = content.quests.get('quest.drowned')!.steps.length;
  profile.quests.push(drowned);
  for (const m of profile.members) {
    m.level = 40;
    m.ascension = 3;
  }
  const s = new LocalSession(content, 21, [profile], 'oakwood.gate');
  const w = s.world;
  const r = rpg(s);
  const events: SimEvent[] = [];
  const home = w.objects.find((o) => o.defId === 'waypoint.gate')!;
  place(s, home.x, home.y);
  run(s, 3);

  // the mist east of the Sunken Heart holds until Maren speaks of the Bastion
  w.enterRoom('drowned.heart', '1');
  run(s, 2);
  clearEnemies(s);
  place(s, 46, 4);
  const blocked = hold(s, BTN_RIGHT, () => w.room.id !== 'drowned.heart', 120);
  assert(w.room.id === 'drowned.heart' && blocked.some((e) => e.type === 'blocked'), 'the mist door is shut');

  w.enterRoom('oakwood.gate', '1');
  run(s, 2);
  interact(s, 'npc.maren');
  const lines = talkThrough(s);
  assert(lines[0].includes('Veil Bastion'), `Maren: ${lines[0]}`);
  assert(r.profile.hasFlag('bastionOpen') && questStep(s, 'quest.bastion') === 0, 'quest.bastion started, the mist parts');

  // through the mist into the Mistgate
  w.enterRoom('drowned.heart', '1');
  run(s, 2);
  clearEnemies(s);
  place(s, 46, 4);
  events.push(...hold(s, BTN_RIGHT, () => w.room.id !== 'drowned.heart', 240));
  assert(w.room.id === 'bastion.gate', `walked east into the Bastion (room ${w.room.id})`);
  run(s, 2);
  assert(questStep(s, 'quest.bastion') === 1, 'entered the Bastion');
  const stone = w.objects.find((o) => o.defId === 'waypoint.mistgate')!;
  place(s, stone.x, stone.y);
  run(s, 3);
  assert(r.isAttuned('waypoint.mistgate'), 'Mistgate attuned');

  // the Hall of Banners leads to the Oubliette
  w.enterRoom('bastion.hall', '1');
  run(s, 2);
  const veils = w.actors.filter((a) => a instanceof EnemyActor && a.def.id.startsWith('enemy.veil')).length;
  assert(veils === 3, `three Veil soldiers guard the hall (${veils})`);
  clearEnemies(s);
  place(s, 44, 2);
  hold(s, BTN_RIGHT, () => w.room.id !== 'bastion.hall', 240);
  assert(w.room.id === 'bastion.cells', `the hall leads to the Oubliette (room ${w.room.id})`);
  run(s, 2);
  clearEnemies(s);

  // the Oubliette: the gate to the ramparts opens with the lever up on the left
  const gate = w.room.gates[0];
  const cells = (): number[] => {
    const out: number[] = [];
    for (let i = 0; i < gate.cells.length; i += 2) out.push(w.room.grid.get(gate.cells[i], gate.cells[i + 1]));
    return out;
  };
  assert(cells().every((c) => c === CELL_GATE), 'cell gate closed');
  events.push(...interact(s, 'chest.oublietteCache'));
  interact(s, 'lever.oubliette');
  run(s, 2);
  assert(cells().every((c) => c === CELL_EMPTY) && r.profile.vars.get('bastion.cellLever') === 1, 'lever pulled, gate open');
  place(s, 40, 2);
  hold(s, BTN_RIGHT, () => w.room.id !== 'bastion.cells', 300);
  assert(w.room.id === 'bastion.ramparts', `through the cell gate onto the ramparts (room ${w.room.id})`);
  run(s, 2);
  clearEnemies(s);

  // the throne door at the top of the ramparts
  place(s, 35, 20);
  hold(s, BTN_RIGHT, () => w.room.id !== 'bastion.ramparts', 240);
  assert(w.room.id === 'bastion.throne', `up the ramparts to the throne (room ${w.room.id})`);
  run(s, 2);

  // the Veil Sentinel
  const bot = new BossBot(s);
  const boss = bot.boss();
  assert(boss && boss.def.id === 'enemy.sentinel', 'the Sentinel guards its throne');
  assert(boss.aura === 'umbra', `phase 1 aura umbra, got '${boss.aura}'`);
  const seen = new Map<string, number>();
  const moves = new Set<string>();
  const crescents = new Set<Projectile>();
  let wipes = 0;
  let t = 0;
  for (; t < 60 * 300 && !boss.dead; t++) {
    s.setInput(0, bot.input());
    s.step();
    if (boss.move) moves.add(boss.move.id);
    for (const a of w.actors) if (a instanceof Projectile && a.def.id === 'sentinel.crescent') crescents.add(a);
    for (const e of s.drainEvents()) {
      seen.set(e.type, (seen.get(e.type) ?? 0) + 1);
      if (e.type === 'death' && s.party(0)!.allDead) wipes++;
    }
  }
  const count = (k: string): number => seen.get(k) ?? 0;
  console.log(
    `    ${(t / 60).toFixed(1)} s, boss hp ${boss.hp}/${boss.maxHp} phase ${boss.phase}, wipes ${wipes}; moves [${[...moves].join(', ')}], ` +
      `crescents ${crescents.size}, perfect ${count('perfectDodge')}, parries ${count('parry')}, switch ${count('switch')}`,
  );
  assert(boss.dead, 'the Veil Sentinel falls');
  assert(wipes === 0, `the party was wiped ${wipes} time(s)`);
  assert(count('phase') === 1 && boss.phase === 1, 'went through the second phase');
  for (const m of ['sentinel.cut', 'sentinel.iaido', 'sentinel.crescent', 'sentinel.roar']) assert(moves.has(m), `the Sentinel never used ${m}`);
  assert(crescents.size > 0, 'crescents flew');
  // the Matriarch already cleared the Sunken Heart this session: the Bastion's clear is still announced
  run(s, 2);
  assert(count('levelComplete') + run(s, 1).filter((e) => e.type === 'levelComplete').length === 1, 'the Bastion clear is announced');
  run(s, 3);
  assert(questStep(s, 'quest.bastion') === 2, `Sentinel down (step ${questStep(s, 'quest.bastion')})`);

  // the third shard, then home to Maren
  interact(s, 'chest.veilShard');
  run(s, 2);
  assert(r.profile.count('item.heartShard') === 1 && questStep(s, 'quest.bastion') === 3, 'third shard found');
  s.command(0, new Command('travel', '', 'waypoint.gate'));
  run(s, 2);
  assert(w.room.id === 'oakwood.gate', `travelled home (room ${w.room.id})`);
  interact(s, 'npc.maren');
  const end = talkThrough(s);
  assert(end[0].startsWith('Three shards'), `Maren: ${end[0]}`);
  assert(questStep(s, 'quest.bastion') === 99 && r.profile.hasFlag('chapter2Done'), 'chapter 2 complete');
  assert(r.profile.count('item.heartShard') === 0, 'shard handed in');
  for (const room of ['bastion.gate', 'bastion.hall', 'bastion.cells', 'bastion.ramparts', 'bastion.throne']) {
    assert(r.profile.visited.includes(room), `${room} is on the map`);
  }
  console.log(`    rooms visited ${r.profile.visited.length}, gold ${r.profile.gold}, events ${events.length}`);
});

/**
 * Cells a player can stand on that are reachable from `from` with a coarse jump model: walks, falls (reach grows with
 * the drop), jumps up to UP cells and ACROSS cells sideways (jump + air jump), along an L-shaped clear path (rise then
 * move, or move then drop). Open gates are passable, hazards are never stood on. Head room: 2 cells.
 */
function reachable(room: Room, from: [number, number]): Set<number> {
  const UP = 5, ACROSS = 5;
  const g = room.grid, W = g.width, H = g.height;
  const free = (x: number, y: number): boolean => {
    if (x < 0 || x >= W || y < 0) return false;
    if (y >= H) return true;
    const c = g.get(x, y);
    return c !== CELL_SOLID && c !== CELL_CRATE;
  };
  const support = (x: number, y: number): boolean => {
    const c = g.get(x, y);
    return c === CELL_SOLID || c === CELL_PLATFORM || c === CELL_CRATE;
  };
  const stand = (x: number, y: number): boolean => free(x, y) && free(x, y + 1) && g.get(x, y) !== CELL_HAZARD && y > 0 && support(x, y - 1);
  const rowClear = (y: number, x0: number, x1: number): boolean => {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) if (!free(x, y) || !free(x, y + 1)) return false;
    return true;
  };
  const colClear = (x: number, y0: number, y1: number): boolean => {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) if (!free(x, y) || !free(x, y + 1)) return false;
    return true;
  };
  const seen = new Set<number>([from[1] * 4096 + from[0]]);
  const queue = [from];
  while (queue.length) {
    const [x, y] = queue.shift()!;
    for (let dy = -H; dy <= UP; dy++) {
      const reach = dy >= 0 ? ACROSS : ACROSS + Math.ceil(-dy / 2);
      for (let dx = -reach; dx <= reach; dx++) {
        const nx = x + dx, ny = y + dy, k = ny * 4096 + nx;
        if (seen.has(k) || !stand(nx, ny)) continue;
        const ok = dy >= 0
          ? (colClear(x, y, ny) && rowClear(ny, x, nx)) || (rowClear(y, x, nx) && colClear(nx, y, ny))
          : rowClear(y, x, nx) && colClear(nx, ny, y);
        if (!ok) continue;
        seen.add(k);
        queue.push([nx, ny]);
      }
    }
  }
  return seen;
}

test('Aero: freed by the Oubliette lever, joins the roster; formation only at a rest point', () => {
  const profile = Profile.newGame(content);
  for (const f of ['prologueDone', 'chapter1Done', 'bastionOpen']) profile.setFlag(f);
  profile.members[1].level = 33;
  profile.members[1].ascension = 2;
  const s = new LocalSession(content, 5, [profile], 'bastion.cells');
  const w = s.world;
  const r = rpg(s);
  run(s, 2);
  clearEnemies(s);
  interact(s, 'npc.aero');
  const cagedLines = talkThrough(s);
  assert(cagedLines.length > 0 && !r.profile.member('char.aero'), 'caged: Aero talks but cannot leave');
  interact(s, 'lever.oubliette');
  run(s, 2);
  assert(r.profile.vars.get('bastion.cellLever') === 1, 'lever pulled');

  const before = r.profile.party.slice();
  interact(s, 'npc.aero');
  const freed = talkThrough(s);
  assert(freed.length > 1, 'Aero talks');
  assert(r.profile.member('char.aero') !== null && r.profile.hasFlag('aeroJoined'), 'Aero in the roster');
  const aero = r.profile.member('char.aero')!;
  assert(aero.level === 33 && aero.ascension === 2, `Aero joins at the roster's best level (${aero.level} / ${aero.ascension})`);
  assert(r.profile.party.join() === before.join(), `party unchanged (full): ${r.profile.party.join()}`);
  // formation: refused away from a rest point, accepted at the Mistgate waypoint
  s.command(0, new Command('setParty', '', '', 0, ['char.aero', before[1], before[2]]));
  const refused = s.drainEvents();
  assert(refused.some((e) => e.type === 'denied' && e.text.includes('rest')), 'setParty refused in the cells');
  w.enterRoom('bastion.gate', '1');
  run(s, 2);
  clearEnemies(s);
  const mist = w.objects.find((o) => o.defId === 'waypoint.mistgate')!;
  place(s, mist.x, mist.y);
  run(s, 3);
  s.command(0, new Command('setParty', '', '', 0, ['char.aero', before[1], before[2]]));
  const formed = s.drainEvents();
  assert(formed.some((e) => e.type === 'formation'), 'formation changed at the waypoint');
  assert(s.party(0)!.members.map((m) => m.def.id).join() === ['char.aero', before[1], before[2]].join(), `Aero leads the party: ${s.party(0)!.members.map((m) => m.def.id).join()}`);
  assert(field(s).def.id === 'char.aero' && field(s).hp === field(s).maxHp, 'Aero is the field character, at full health');
  s.command(0, new Command('setParty', '', '', 0, before));
  s.drainEvents();
  assert(s.party(0)!.members.map((m) => m.def.id).join() === before.join(), 'party restored');
  w.enterRoom('bastion.cells', '1');
  run(s, 2);
  clearEnemies(s);
  assert(!w.objects.some((o) => o.defId === 'npc.aero' && r.objectVisible(o, content)), 'the freed Aero has left the cell');
});

test('Bastion rooms: every exit, object and the shrine can be reached from each entrance', () => {
  for (const def of content.rooms.values()) {
    if (def.region !== 'bastion') continue;
    const room = new Room(def);
    for (const gate of room.gates) for (let i = 0; i < gate.cells.length; i += 2) room.grid.set(gate.cells[i], gate.cells[i + 1], CELL_EMPTY);
    const targets: [string, number, number][] = [];
    for (const e of room.exits) targets.push([`exit ${e.key}`, Math.floor(e.x), Math.floor(e.y)]);
    for (const o of room.objects) targets.push([o.key, Math.floor(o.x), Math.floor(o.y)]);
    if (room.shrine) targets.push(['shrine', Math.floor(room.shrine.x), Math.floor(room.shrine.y)]);
    for (const e of room.exits) {
      const seen = reachable(room, [Math.floor(e.x), Math.floor(e.y)]);
      for (const [name, tx, ty] of targets) {
        let hit = false;
        for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) hit = seen.has((ty + dy) * 4096 + tx + dx);
        assert(hit, `${def.id}: ${name} (${tx}, ${ty}) can't be reached from exit ${e.key}`);
      }
    }
  }
});

done();
