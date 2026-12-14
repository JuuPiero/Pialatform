// Behaviour tests of the Sim: controller feel, combat, AI contact, rooms, determinism. No engine involved.
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_ATTACK, BTN_DASH, BTN_JUMP, BTN_LEFT, BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { assert, done, loadContent, near, test } from './harness';

console.log('sim');

/** A test room from rows (bottom rows solid ground are up to the caller). */
function room(id: string, rows: string[], spawns: Record<string, string> = {}): unknown {
  return { kind: 'room', id, name: id, region: 'test', tileset: 'oakwood', rows, spawns, exits: {} };
}

const W = 40;
const pad = (s: string): string => (s + '.'.repeat(W)).slice(0, W - 1) + '#';
const sky = (n: number): string[] => Array.from({ length: n }, () => pad('#'));
const ground = (n: number): string[] => Array.from({ length: n }, () => '#'.repeat(W));

const ROOMS = [
  room('test.flat', ['#'.repeat(W), ...sky(10), pad('#..P'), ...ground(3)]),
  // a 5-tall wall at column 12: reachable only with a ledge grab (or the air jump)
  room('test.wall', ['#'.repeat(W), ...sky(6), pad('#...........####'), pad('#...........####'), pad('#...........####'), pad('#...........####'), pad('#..P........####'), ...ground(3)]),
  // a ledge to walk off (coyote time)
  room('test.ledge', ['#'.repeat(W), ...sky(8), pad('#..P....'), pad('#########'), pad('#########'), ...ground(2)]),
  room('test.skeleton', ['#'.repeat(W), ...sky(8), pad('#..P.k'), ...ground(3)], { k: 'enemy.skeleton' }),
  room('test.slime', ['#'.repeat(W), ...sky(8), pad('#..Ps'), ...ground(3)], { s: 'enemy.slime' }),
];
const content = loadContent(ROOMS);

function session(roomId: string, seed = 1): LocalSession {
  return new LocalSession(content, seed, [Profile.newGame(content, ['char.aria'])], roomId);
}

function player(s: LocalSession): PlayerActor {
  return s.world.actor(s.playerId(0)) as PlayerActor;
}

/** Runs `n` ticks holding `buttons`; returns the events. */
function run(s: LocalSession, n: number, buttons = 0): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    s.setInput(0, buttons);
    s.step();
    events.push(...s.drainEvents());
  }
  return events;
}

const move = content.character('char.aria').movement;

test('content: every file valid, test rooms accepted', () => {
  assert(content.rooms.size >= 4 + ROOMS.length, 'rooms loaded');
});

test('stands on the ground, runs at runSpeed', () => {
  const s = session('test.flat');
  run(s, 5);
  const p = player(s);
  assert(p.grounded && p.state === 'idle', `grounded idle, got ${p.state}`);
  const x0 = p.x;
  run(s, 60, BTN_RIGHT);
  near(p.vx, move.runSpeed, 1e-6, 'run speed');
  assert(p.x - x0 > move.runSpeed * 0.8, 'moved about one second of running');
  assert(p.state === 'run' && p.facing === 1, 'run state, facing right');
});

test('full jump reaches jumpHeight, a tap jumps lower', () => {
  const s = session('test.flat');
  run(s, 5);
  const p = player(s);
  const y0 = p.y;
  let top = y0;
  for (let i = 0; i < 60; i++) {
    run(s, 1, BTN_JUMP);
    top = Math.max(top, p.y);
  }
  near(top - y0, move.jumpHeight, 0.15, 'full jump height');
  run(s, 60);
  let top2 = p.y;
  run(s, 1, BTN_JUMP);
  for (let i = 0; i < 60; i++) {
    run(s, 1);
    top2 = Math.max(top2, p.y);
  }
  assert(top2 - y0 < (top - y0) * 0.6, `tap jump lower: ${top2 - y0} vs ${top - y0}`);
});

test('air jump once, then no more until landing', () => {
  const s = session('test.flat');
  run(s, 5);
  const p = player(s);
  const ev = [...run(s, 10, BTN_JUMP), ...run(s, 2), ...run(s, 5, BTN_JUMP), ...run(s, 2), ...run(s, 5, BTN_JUMP)];
  const jumps = ev.filter((e) => e.type === 'jump');
  assert(jumps.length === 2 && jumps[1].flags === 1, `ground jump + one air jump, got ${jumps.length}`);
  void p;
});

test('coyote time: jump shortly after walking off a ledge', () => {
  const s = session('test.ledge');
  run(s, 5);
  const p = player(s);
  let ticks = 0;
  while (p.grounded && ticks++ < 120) run(s, 1, BTN_RIGHT);
  assert(!p.grounded, 'walked off');
  const ev = run(s, 1, BTN_RIGHT | BTN_JUMP);
  assert(ev.some((e) => e.type === 'jump' && e.flags === 0), 'ground jump (not the air jump) right after leaving the ledge');
});

test('ledge grab and climb a wall taller than a jump', () => {
  const s = session('test.wall');
  run(s, 5);
  const p = player(s);
  const states = new Set<string>();
  let climbedTo = NaN;
  for (let i = 0; i < 120 && p.wallDir !== 1; i++) run(s, 1, BTN_RIGHT);
  assert(p.wallDir === 1, 'walked to the wall');
  for (let i = 0; i < 90; i++) {
    const before = p.state;
    run(s, 1, BTN_RIGHT | (i < 25 ? BTN_JUMP : 0));
    if (before === "ledgeClimb" && p.state !== "ledgeClimb") climbedTo = p.y;
    states.add(p.state);
  }
  assert(states.has('ledgeHang') && states.has('ledgeClimb'), `grabbed and climbed: ${[...states].join(',')}`);
  near(climbedTo, 5 + 3, 1e-6, 'standing on the wall top (ground at y = 3, wall 5 tall)');
});

test('dash: fast, invulnerable, then back to running', () => {
  const s = session('test.flat');
  run(s, 5);
  const p = player(s);
  const x0 = p.x;
  run(s, 1, BTN_DASH | BTN_RIGHT);
  assert(p.state === 'dash' && p.iframes > 0, 'dashing with i-frames');
  run(s, 12, BTN_RIGHT);
  assert(p.state !== 'dash', 'dash ended');
  assert(p.x - x0 > move.dashSpeed * move.dashTime * 0.8, 'covered the dash distance');
});

test('ground combo chains 3 slashes and hurts the skeleton', () => {
  const s = session('test.skeleton');
  run(s, 5);
  const sk = s.world.actors.find((a) => a instanceof EnemyActor) as EnemyActor;
  const hp0 = sk.hp;
  const ev: SimEvent[] = [];
  for (let i = 0; i < 100; i++) ev.push(...run(s, 1, i % 6 < 3 ? BTN_ATTACK : 0));
  const moves = ev.filter((e) => e.type === 'attack' && e.actor === s.playerId(0)).map((e) => e.text);
  assert(moves.slice(0, 3).join() === 'aria.slash1,aria.slash2,aria.slash3', `combo order: ${moves.join()}`);
  const hits = ev.filter((e) => e.type === 'hit' && e.target === sk.id);
  assert(hits.length >= 3, `3 hits landed, got ${hits.length}`);
  assert(sk.hp < hp0, 'skeleton lost HP');
});

test('skeleton winds up and hits a player standing in range', () => {
  const s = session('test.skeleton');
  const ev = run(s, 120);
  const p = player(s);
  const hit = ev.find((e) => e.type === 'hit' && e.target === p.id);
  assert(hit && hit.text === 'skeleton.flail', 'flail hit');
  assert(p.hp < p.maxHp, 'player hurt');
});

test('slime contact hurts, i-frames prevent a second hit right after', () => {
  const s = session('test.slime');
  const ev = run(s, 40);
  const p = player(s);
  const hits = ev.filter((e) => e.type === 'hit' && e.target === p.id);
  assert(hits.length === 1, `one contact hit in 40 ticks, got ${hits.length}`);
  assert(p.iframes > 0 || p.state !== 'hurt', 'i-frames after the hit');
});

test('death → respawn at the respawn point with full HP', () => {
  const s = session('test.flat');
  run(s, 5);
  const p = player(s);
  p.die(s.world);
  run(s, content.character('char.aria').respawnDelay + 5);
  assert(!p.dead && p.hp === p.maxHp, 'alive again');
  near(p.x, 3.5, 1e-6, 'at the start marker');
});

test('room exits: walk out of the gate into the hollow and back', () => {
  const s = session('oakwood.gate');
  const p = player(s);
  const exit = s.world.room.exit('1');
  assert(exit, 'gate has exit 1');
  p.x = exit.area.x - 2;
  p.y = exit.y;
  const ev: SimEvent[] = [];
  for (let i = 0; i < 60 && s.world.room.id === 'oakwood.gate'; i++) ev.push(...run(s, 1, BTN_RIGHT));
  assert(s.world.room.id === 'oakwood.hollow', `in the hollow, got ${s.world.room.id}`);
  assert(ev.some((e) => e.type === 'room'), 'room event');
  assert(p.x < 4, `arrived on the left side, x = ${p.x}`);
  for (let i = 0; i < 60 && s.world.room.id === 'oakwood.hollow'; i++) run(s, 1, BTN_LEFT);
  assert(s.world.room.id === 'oakwood.gate', 'back in the gate');
  assert(p.x > s.world.room.width - 3, `arrived on the right side, x = ${p.x}`);
});

test('determinism: same seed + inputs → same world', () => {
  const trace = (): string => {
    const s = session('oakwood.gate', 42);
    let x = 12345;
    const out: number[] = [];
    for (let i = 0; i < 1200; i++) {
      x = (Math.imul(x, 1103515245) + 12345) | 0;
      if (i % 7 === 0) s.setInput(0, (x >>> 8) & (BTN_LEFT | BTN_RIGHT | BTN_JUMP | BTN_ATTACK | BTN_DASH));
      s.step();
      s.drainEvents();
    }
    for (const a of s.world.actors) out.push(a.id, a.x, a.y, a.hp, a.stateTick);
    out.push(s.world.rng.state, s.world.tick);
    return out.join(',');
  };
  assert(trace() === trace(), 'two runs differ');
});

done();
