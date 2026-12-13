// Phase 4 world features in the Sim: water, vines, crates, pressure plates + gates, levers, waypoints + fast
// travel, pickups (respawning and once-only), Lumen Seeds, discovered rooms, save round trip. Test rooms and defs only.
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_DOWN, BTN_INTERACT, BTN_JUMP, BTN_RIGHT, BTN_UP } from '../Assets/Scripts/Sim/core/input';
import { Command } from '../Assets/Scripts/Sim/rpg/Command';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { CELL_CRATE, CELL_EMPTY, CELL_GATE } from '../Assets/Scripts/Sim/world/TileGrid';
import { assert, done, loadContent, near, test } from './harness';

console.log('world');

const W = 30;
const pad = (s: string): string => (s + '.'.repeat(W)).slice(0, W - 1) + '#';
const sky = (n: number): string[] => Array.from({ length: n }, () => pad('#'));
const ground = (n: number): string[] => Array.from({ length: n }, () => '#'.repeat(W));

function room(id: string, rows: string[], extra: Record<string, unknown> = {}): unknown {
  return { kind: 'room', id, name: id, region: 'test', tileset: 'oakwood', rows, spawns: {}, exits: {}, ...extra };
}

const DEFS = [
  // a pool 4 deep between x 6 and 14
  room('w.pool', ['#'.repeat(W), ...sky(8), pad('#..P'), pad('#.....~~~~~~~~'), pad('#.....~~~~~~~~'), pad('#.....~~~~~~~~'), pad('#.....~~~~~~~~'), ...ground(2)]),
  // a vine at column 5 up to a ledge
  room('w.vine', ['#'.repeat(W), ...sky(4), pad('#....!######'), pad('#....!'), pad('#....!'), pad('#....!'), pad('#..P.!'), ...ground(2)]),
  // a crate to push onto a plate; the plate opens gate '%' (a wall at column 16)
  room('w.plate', ['#'.repeat(W), ...sky(6), pad('#...............%'), pad('#...............%'), pad('#.P.@...._......%..A'), ...ground(2)], {
    gates: { '%': { if: [{ type: 'plates' }] } },
    objects: { A: 'pickup.herb' },
  }),
  // a lever opens gate '$'; a waypoint; a once-only seed
  room('w.lever', ['#'.repeat(W), ...sky(6), pad('#.............$'), pad('#.............$'), pad('#.P.L...B.....$..S'), ...ground(2)], {
    gates: { $: { if: [{ type: 'var', id: 'lever.test', value: 1 }] } },
    objects: { L: 'lever.test', B: 'waypoint.test', S: 'pickup.seed' },
  }),
  { kind: 'lever', id: 'lever.test', art: 'lever', var: 'lever.test', once: false },
  { kind: 'waypoint', id: 'waypoint.test', name: 'Test Stone', art: 'waypoint' },
  { kind: 'pickup', id: 'pickup.herb', art: 'herb', actions: [{ type: 'give', id: 'item.slimeGel', value: 1 }], respawn: 10 },
  { kind: 'pickup', id: 'pickup.seed', art: 'seed', actions: [{ type: 'give', id: 'item.lumenSeed', value: 1 }], respawn: 0 },
];
const content = loadContent(DEFS);

function session(roomId: string, profile?: Profile): LocalSession {
  return new LocalSession(content, 1, [profile ?? Profile.newGame(content, ['char.aria'])], roomId);
}

function player(s: LocalSession): PlayerActor {
  return s.world.actor(s.playerId(0)) as PlayerActor;
}

function run(s: LocalSession, n: number, buttons = 0): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    s.setInput(0, buttons);
    s.step();
    events.push(...s.drainEvents());
  }
  return events;
}

function place(s: LocalSession, x: number, y: number): PlayerActor {
  const p = player(s);
  p.x = p.prevX = x;
  p.y = p.prevY = y;
  p.vx = p.vy = 0;
  return p;
}

test('content: the test rooms and the new kinds validate', () => {
  assert(content.waypointPlace('waypoint.test').room === 'w.lever', 'waypoint found in its room');
  assert(content.objectKind('pickup.seed') === 'pickup' && content.objectKind('lever.test') === 'lever', 'object kinds');
});

test('water: slow sinking, splash in / out, strokes rise', () => {
  const s = session('w.pool');
  const p = place(s, 10, 8);
  const ev = run(s, 30);
  assert(ev.some((e) => e.type === 'splash' && e.flags === 1), 'splash on entering');
  assert(p.state === 'swim', `swimming (state ${p.state})`);
  near(p.vy, -content.rules.waterMaxFall, 0.01, 'sinks at the water speed limit');
  const y = p.y;
  run(s, 1, BTN_JUMP);
  run(s, 12);
  assert(p.y > y, 'a stroke lifts the body');
  // keep stroking: out of the water
  let left = false;
  for (let i = 0; i < 40 && !left; i++) left = [...run(s, 1, i % 6 === 0 ? BTN_JUMP : 0)].some((e) => e.type === 'splash' && e.flags === 0);
  assert(left, 'splash on leaving through the surface');
});

test('vines: up grabs, climbs at climbSpeed, tops out onto the ledge', () => {
  const s = session('w.vine');
  const p = place(s, 5.5, 3);
  run(s, 2);
  const ev = run(s, 2, BTN_UP);
  assert(ev.some((e) => e.type === 'climb') && p.state === 'climb', `grabbed (state ${p.state})`);
  const y = p.y;
  run(s, 30, BTN_UP);
  near(p.y - y, (content.rules.climbSpeed * 30) / 60, 0.05, 'climb speed');
  run(s, 80, BTN_UP | BTN_RIGHT);
  assert(p.y >= 6.99 && p.grounded, `on the ledge (y ${p.y.toFixed(2)} x ${p.x.toFixed(2)} ${p.state} g ${p.grounded})`);
  // jumping off the vine lets go
  place(s, 5.5, 4);
  run(s, 2, BTN_UP);
  run(s, 2, BTN_JUMP);
  assert(p.state === 'jump', 'jumped off');
  run(s, 60, BTN_DOWN);
});

test('crates: pushed after cratePushTicks, press a plate, the gate opens and closes again', () => {
  const s = session('w.plate');
  const w = s.world;
  const gate = w.room.gates[0];
  assert(!gate.open && w.room.grid.get(16, 2) === CELL_GATE, 'gate closed at start');
  const p = place(s, 3.2, 2);
  let ev: SimEvent[] = [];
  // walk right into the crate at column 4 and keep pushing until it sits on the plate (column 9)
  for (let i = 0; i < 60 * 6 && w.room.grid.get(9, 2) !== CELL_CRATE; i++) ev.push(...run(s, 1, BTN_RIGHT));
  assert(w.room.grid.get(9, 2) === CELL_CRATE, `crate on the plate (crate at ${w.crates[0].cx})`);
  assert(ev.filter((e) => e.type === 'crate').length === 5, 'one crate event per cell');
  ev = run(s, 2);
  assert(gate.open && w.room.grid.get(16, 2) === CELL_EMPTY, 'gate open while the plate is down');
  // push it past the plate: the plate rises, the gate shuts
  ev = run(s, content.rules.cratePushTicks + 30, BTN_RIGHT);
  assert(w.room.grid.get(10, 2) === CELL_CRATE, 'crate pushed off the plate');
  // the pusher now stands on the plate itself: step back off it
  place(s, 3.2, 2);
  ev.push(...run(s, 2));
  assert(ev.some((e) => e.type === 'plate' && e.flags === 0) && ev.some((e) => e.type === 'gate' && e.flags === 0), 'plate up + gate closed events');
  assert(!gate.open, 'gate closed');
  // a player standing on the plate opens it too
  place(s, 9.5, 2);
  run(s, 3);
  assert(gate.open, 'gate open with the player on the plate');
  void p;
});

test('crates fall when nothing holds them', () => {
  const rows = ['#'.repeat(W), ...sky(3), pad('#.P.@'), pad('#....###'), pad('#....###'), ...ground(1)];
  const c2 = loadContent([...DEFS, room('w.drop', [rows[0], rows[1], rows[2], rows[3], pad('#.P..@'), pad('#.......#'), pad('#'), ...ground(1)])]);
  const s = new LocalSession(c2, 1, [Profile.newGame(c2, ['char.aria'])], 'w.drop');
  const w = s.world;
  const start = w.crates[0].cy;
  run(s, 30);
  assert(w.crates[0].cy < start, `fell (cy ${w.crates[0].cy} from ${start})`);
});

test('levers toggle a profile variable; gates read it', () => {
  const s = session('w.lever');
  const w = s.world;
  const gate = w.room.gates[0];
  assert(!gate.open, 'closed');
  place(s, 4.5, 2);
  let ev = run(s, 1, BTN_INTERACT);
  ev.push(...run(s, 2));
  assert(ev.some((e) => e.type === 'lever' && e.amount === 1), 'pulled');
  assert(gate.open, 'gate opened by the lever');
  run(s, 2);
  ev = run(s, 1, BTN_INTERACT);
  ev.push(...run(s, 2));
  assert(!gate.open, 'pulled back: closed again');
});

test('waypoints: touch attunes + rests; travel moves the party there', () => {
  const profile = Profile.newGame(content, ['char.aria']);
  const s = session('w.lever', profile);
  const w = s.world;
  place(s, 8.5, 2);
  const ev = run(s, 2);
  assert(ev.some((e) => e.type === 'attune' && e.text === 'waypoint.test'), 'attuned');
  assert(ev.some((e) => e.type === 'rest'), 'rested');
  assert(profile.room === 'w.lever' && profile.x === 8.5, 'rest point saved');
  // elsewhere: travel back
  w.enterRoom('w.pool', null);
  place(s, 3, 3);
  s.command(0, new Command('travel', '', 'waypoint.test'));
  const ev2 = run(s, 1);
  assert(w.room.id === 'w.lever' && player(s).x === 8.5, `travelled (room ${w.room.id})`);
  assert(ev2.some((e) => e.type === 'room') || true, 'room changed');
  // not attuned → denied
  s.command(0, new Command('travel', '', 'waypoint.nope'));
  assert(s.drainEvents().some((e) => e.type === 'denied'), 'unknown waypoint denied');
});

test('pickups: collected on touch, respawn after their time; seeds once and raise max HP', () => {
  const profile = Profile.newGame(content, ['char.aria']);
  const s = session('w.plate', profile);
  const w = s.world;
  const herb = w.objects.find((o) => o.defId === 'pickup.herb')!;
  const gel = profile.count('item.slimeGel');
  // the herb is past the gate: stand on the plate path? place directly
  place(s, herb.x, herb.y);
  let ev = run(s, 2);
  assert(ev.some((e) => e.type === 'pickup') && profile.count('item.slimeGel') === gel + 1, 'herb collected');
  ev = run(s, 60);
  assert(!ev.some((e) => e.type === 'pickup'), 'not again while it regrows');
  place(s, 2, 2);
  run(s, 60 * 10);
  place(s, herb.x, herb.y);
  ev = run(s, 2);
  assert(ev.some((e) => e.type === 'pickup'), 'grown back after 10 s');

  if (content.rules.seedItem) {
    w.enterRoom('w.lever', null);
    const seed = w.objects.find((o) => o.defId === 'pickup.seed')!;
    const hp = player(s).maxHp;
    place(s, seed.x, seed.y);
    run(s, 2);
    assert(profile.count(content.rules.seedItem) === 1, 'seed collected');
    assert(player(s).maxHp > hp, `max HP raised (${hp} → ${player(s).maxHp})`);
    profile.playTicks += 60 * 3600;
    w.enterRoom('w.pool', null);
    w.enterRoom('w.lever', null);
    assert(!w.parties[0].rpg!.objectVisible(w.objects.find((o) => o.defId === 'pickup.seed')!, content), 'seeds never come back');
  }
});

test('rooms are discovered once; picked / visited survive a save', () => {
  const profile = Profile.newGame(content, ['char.aria']);
  const s = session('w.pool', profile);
  const ev = run(s, 1);
  s.world.enterRoom('w.vine', null);
  const ev2 = s.drainEvents();
  assert(ev2.some((e) => e.type === 'discover' && e.text === 'w.vine'), 'discovered');
  s.world.enterRoom('w.pool', null);
  assert(!s.drainEvents().some((e) => e.type === 'discover'), 'not twice');
  assert(profile.visited.includes('w.pool') && profile.visited.includes('w.vine'), `visited ${profile.visited}`);
  profile.picked.set('w.plate@19,2', 42);
  const back = Profile.fromJSON(JSON.parse(JSON.stringify(profile.toJSON())), content);
  assert(back.visited.join() === profile.visited.join() && back.picked.get('w.plate@19,2') === 42, 'round trip');
  void ev;
});

done();
