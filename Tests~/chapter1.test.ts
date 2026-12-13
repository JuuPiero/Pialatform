// Phase 4 "done" check: chapter 1's second half played through the Sim on the real content — the east gate of
// Warden's Hollow, the Drowned Jungle (water, two-crate sluice puzzle pushed by input, the roots lever, the vine),
// the Mire Matriarch, the Sunken Heart's shard, fast travel home from a waypoint, Maren. The opening chain up to the
// Warden is rpg.test.ts; this test starts where it ends (prologueDone + quest.drowned started).
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_INTERACT, BTN_JUMP, BTN_RIGHT, BTN_UP } from '../Assets/Scripts/Sim/core/input';
import { Command } from '../Assets/Scripts/Sim/rpg/Command';
import type { PartyRpg } from '../Assets/Scripts/Sim/rpg/PartyRpg';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { seedCount } from '../Assets/Scripts/Sim/rpg/stats';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { CELL_GATE, CELL_EMPTY } from '../Assets/Scripts/Sim/world/TileGrid';
import { assert, done, loadContent, test } from './harness';

console.log('chapter1');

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
function gateCells(s: LocalSession): number[] {
  const g = s.world.room.gates[0];
  const out: number[] = [];
  for (let i = 0; i < g.cells.length; i += 2) out.push(s.world.room.grid.get(g.cells[i], g.cells[i + 1]));
  return out;
}
/** Holds a direction until `until` holds (or `max` ticks). */
function hold(s: LocalSession, buttons: number, until: () => boolean, max: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < max && !until(); i++) out.push(...run(s, 1, buttons));
  return out;
}

test('chapter 1: the Drowned Jungle, its puzzles, the Matriarch, the shard, home by waypoint', () => {
  const profile = Profile.newGame(content);
  const s = new LocalSession(content, 5, [profile], 'oakwood.gate');
  const w = s.world;
  const r = rpg(s);
  const events: SimEvent[] = [];

  // the Forest Gate waypoint: walking onto it attunes it
  const stone = w.objects.find((o) => o.defId === 'waypoint.gate')!;
  place(s, stone.x, stone.y);
  events.push(...run(s, 3));
  assert(r.isAttuned('waypoint.gate'), 'Forest Gate attuned');

  // the east gate of Warden's Hollow stays shut before the prologue ends
  w.enterRoom('oakwood.arena', '1');
  run(s, 2);
  assert(gateCells(s).every((c) => c === CELL_GATE), 'east gate closed before prologueDone');
  r.profile.setFlag('prologueDone');
  r.startQuest(w, 'quest.drowned');
  run(s, 2);
  assert(gateCells(s).every((c) => c === CELL_EMPTY), 'east gate open after prologueDone');
  // walk through it: the exit leads to the jungle
  place(s, 42, 3);
  events.push(...hold(s, BTN_RIGHT, () => w.room.id !== 'oakwood.arena', 240));
  assert(w.room.id === 'drowned.landing', `walked east into the jungle (room ${w.room.id})`);
  events.push(...run(s, 2));
  assert(questStep(s, 'quest.drowned') === 1, 'entered the Drowned Jungle');
  assert(events.some((e) => e.type === 'discover' && e.text === 'drowned.landing'), 'room discovered');

  // swim across the first pool (water slows the walk but carries the party)
  place(s, 9, 5);
  // strokes (Jump taps) lift the swimmer over the pool's far edge
  const swim: SimEvent[] = [];
  for (let i = 0; i < 900 && field(s).x <= 25; i++) swim.push(...run(s, 1, BTN_RIGHT | (i % 16 < 3 ? BTN_JUMP : 0)));
  assert(swim.some((e) => e.type === 'splash' && e.flags === 1) && field(s).x > 25, `swam the pool (x ${field(s).x.toFixed(1)})`);
  // the vine at column 30 up to the Lumen Seed's ledge
  place(s, 30.5, 5);
  const climbed = hold(s, BTN_UP, () => field(s).y >= 12.9 && field(s).grounded, 600);
  assert(climbed.some((e) => e.type === 'climb'), 'grabbed the vine');
  hold(s, BTN_RIGHT, () => !w.objects.some((o) => o.defId === 'pickup.lumenSeed' && r.objectVisible(o, content)), 240);
  assert(seedCount(content, r.profile) === 1, `Lumen Seed collected (${seedCount(content, r.profile)})`);

  // the sluice: crate A fills the trench, crate B goes over it onto the plate, the gate opens
  w.enterRoom('drowned.sluice', '1');
  run(s, 2);
  for (const a of w.actors) if (a instanceof EnemyActor) a.die(w);
  run(s, 60);
  const [b, a] = [...w.crates].sort((x, y) => x.cx - y.cx);
  place(s, a.cx - 0.6, 3);
  hold(s, BTN_RIGHT, () => a.cy === 2, 900);
  assert(a.cx === 16 && a.cy === 2, `crate A dropped into the trench (${a.cx}, ${a.cy})`);
  place(s, b.cx - 0.6, 3);
  hold(s, BTN_RIGHT, () => b.cx >= 27, 1800);
  run(s, 2);
  assert(b.cx === 27 && w.platesDown[0], `crate B on the plate (${b.cx}, ${b.cy})`);
  assert(w.room.gates[0].open, 'sluice gate open');
  // hop over crate B (pushing it would lift the plate) and walk through
  place(s, 24.5, 3);
  run(s, 8, BTN_RIGHT | BTN_JUMP);
  hold(s, BTN_RIGHT, () => field(s).x > 38, 600);
  assert(b.cx === 27 && w.room.gates[0].open, 'crate still on the plate');
  assert(field(s).x > 38, `walked through the sluice gate (x ${field(s).x.toFixed(1)})`);
  run(s, 20);
  events.push(...interact(s, 'chest.sluiceCache'));

  // the roots: the lever (once) opens the way to the Sunken Heart
  w.enterRoom('drowned.roots', '1');
  run(s, 2);
  const roots = w.objects.find((o) => o.defId === 'waypoint.roots')!;
  place(s, roots.x, roots.y);
  run(s, 3);
  assert(r.isAttuned('waypoint.roots'), 'Hanging Roots attuned');
  assert(!w.room.gates[0].open, 'roots gate closed');
  interact(s, 'lever.roots');
  run(s, 2);
  assert(w.room.gates[0].open && r.profile.vars.get('drowned.rootsLever') === 1, 'lever pulled, gate open');
  interact(s, 'lever.roots');
  run(s, 2);
  assert(w.room.gates[0].open, 'a once-lever stays pulled');

  // the Sunken Heart: the Matriarch, then the shard
  w.enterRoom('drowned.heart', '1');
  run(s, 2);
  const boss = w.actors.find((x): x is EnemyActor => x instanceof EnemyActor && x.def.id === 'enemy.mireMatriarch' && !x.dead);
  assert(boss && boss.def.boss, 'the Mire Matriarch waits');
  boss.die(w);
  run(s, 3);
  assert(questStep(s, 'quest.drowned') === 2, `Matriarch down (step ${questStep(s, 'quest.drowned')})`);
  interact(s, 'chest.sunkenShard');
  run(s, 2);
  assert(r.profile.count('item.heartShard') === 1 && questStep(s, 'quest.drowned') === 3, 'second shard found');

  // home in a breath: travel to the Forest Gate, hand the shard to Maren
  s.command(0, new Command('travel', '', 'waypoint.gate'));
  run(s, 2);
  assert(w.room.id === 'oakwood.gate', `travelled home (room ${w.room.id})`);
  interact(s, 'npc.maren');
  const lines = talkThrough(s);
  assert(lines[0].startsWith('Two shards'), `Maren: ${lines[0]}`);
  assert(questStep(s, 'quest.drowned') === 99 && r.profile.hasFlag('chapter1Done'), 'chapter 1 complete');
  assert(r.profile.count('item.heartShard') === 0 && seedCount(content, r.profile) === 2, 'shard handed in, a second seed rewarded');
  assert(r.profile.visited.includes('drowned.heart'), 'the Sunken Heart is on the map');
  console.log(`    rooms visited ${r.profile.visited.length}, seeds ${seedCount(content, r.profile)}, gold ${r.profile.gold}`);
});

done();
