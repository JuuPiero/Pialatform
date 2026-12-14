// Combat depth: parry + riposte, unparryable attacks, guards, charged attacks, finishers, fighter AI (archers keep away).
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import { Projectile } from '../Assets/Scripts/Sim/actors/Projectile';
import { CombatRules } from '../Assets/Scripts/Sim/combat/tuning';
import type { RulesDef } from '../Assets/Scripts/Sim/content/types';
import { HIT_FINISH, HIT_GUARD_BREAK, HIT_RIPOSTE, type SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_ATTACK, BTN_DOWN, BTN_LEFT, BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { assert, done, loadContent, test } from './harness';

console.log('combat');

function room(id: string, rows: string[], spawns: Record<string, string>): unknown {
  return { kind: 'room', id, name: id, region: 'test', tileset: 'oakwood', rows, spawns, exits: {} };
}

const W = 40;
const pad = (s: string): string => (s + '.'.repeat(W)).slice(0, W - 1) + '#';
const sky = (n: number): string[] => Array.from({ length: n }, () => pad('#'));
const ground = (n: number): string[] => Array.from({ length: n }, () => '#'.repeat(W));
const flat = (id: string, row: string, spawns: Record<string, string>): unknown => room(id, ['#'.repeat(W), ...sky(8), pad(row), ...ground(3)], spawns);

const content = loadContent([
  flat('test.parry', '#..P.k', { k: 'enemy.skeleton' }),
  flat('test.reaver', '#..P...r', { r: 'enemy.reaver' }),
  flat('test.guard', '#..P.b', { b: 'enemy.bulwark' }),
  flat('test.archer', '#..P......a', { a: 'enemy.boneArcher' }),
  flat('test.archerNear', '#.........P.a', { a: 'enemy.boneArcher' }),
]);
const rules = content.rules;
const combat = new CombatRules(rules);

/** A session in `roomId`, a few ticks in (the player landed). */
function session(roomId: string, char = 'char.aria'): LocalSession {
  const s = new LocalSession(content, 1, [Profile.newGame(content, [char])], roomId);
  for (let i = 0; i < 3; i++) {
    s.setInput(0, 0);
    s.step();
  }
  s.drainEvents();
  return s;
}

function player(s: LocalSession): PlayerActor {
  return s.world.actor(s.playerId(0)) as PlayerActor;
}

function enemy(s: LocalSession): EnemyActor {
  return s.world.actors.find((a) => a instanceof EnemyActor) as EnemyActor;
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

/** Runs until `cond` (at most `max` ticks), returning the events. */
function until(s: LocalSession, cond: () => boolean, max: number): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < max && !cond(); i++) events.push(...run(s, 1));
  assert(cond(), 'condition reached');
  return events;
}

/** Walks toward `e` until within `d` tiles of it. */
function approach(s: LocalSession, e: EnemyActor, d: number): void {
  const p = player(s);
  for (let i = 0; i < 120 && Math.abs(e.x - p.x) > d; i++) run(s, 1, e.x > p.x ? BTN_RIGHT : BTN_LEFT);
  run(s, 1);
}

/** Down + Attack for one tick, then release: the parry stance. */
function parryNow(s: LocalSession): SimEvent[] {
  return [...run(s, 1, BTN_DOWN | BTN_ATTACK), ...run(s, 1)];
}

test('older content: missing combat rules fall back to the defaults', () => {
  const old = new CombatRules({ ...rules, parryStun: undefined, chargeTicks: undefined } as RulesDef);
  assert(old.parryStun === 55 && old.chargeTicks === 36, 'defaults');
  assert(combat.riposteTicks > 0 && combat.finisherBonus > 1, 'rules.json values');
});

test('parry: the skeleton swing is parried — no damage, the skeleton staggers, the next hit is a riposte', () => {
  const s = session('test.parry');
  const p = player(s), k = enemy(s);
  const flail = k.def.moves[0];
  until(s, () => k.state === 'attack' && k.moveFrame >= flail.hitboxes[0].from - 4, 200);
  const ev = [...parryNow(s), ...run(s, 20)];
  const parry = ev.find((e) => e.type === 'parry');
  assert(parry && parry.actor === p.id && parry.target === k.id, 'parry event');
  assert(p.hp === p.maxHp, `player unhurt (${p.hp}/${p.maxHp})`);
  assert(!ev.some((e) => e.type === 'hit' && e.target === p.id), 'no hit on the player');
  assert(k.state === 'hurt' || k.stun > 0 || k.broken > 0, `skeleton staggered (${k.state})`);
  assert(p.riposte > 0, 'riposte window open');
  const hp = k.hp;
  const hits = [...run(s, 1, BTN_ATTACK), ...run(s, 20)].filter((e) => e.type === 'hit' && e.target === k.id);
  assert(hits.length > 0 && (hits[0].flags & HIT_RIPOSTE) !== 0, 'riposte hit');
  assert(k.hp < hp, 'riposte damage');
  assert(p.riposte === 0, 'riposte consumed');
});

test('parry too early: the stance ends and the swing lands', () => {
  const s = session('test.parry');
  const p = player(s), k = enemy(s);
  until(s, () => k.state === 'attack', 200);
  // the flail lands ~20 ticks after its start: a stance raised now is long over by then
  const ev = [...parryNow(s), ...run(s, 60)];
  assert(!ev.some((e) => e.type === 'parry'), 'no parry');
  assert(ev.some((e) => e.type === 'hit' && e.target === p.id), 'player hit');
});

test('unparryable: the Reaver lunge goes through a parry stance', () => {
  const s = session('test.reaver');
  const p = player(s), r = enemy(s);
  r.attackCooldown = 0;
  run(s, 1);
  assert(r.state === 'attack' && r.move?.id === 'reaver.lunge', `lunge from afar (${r.move?.id})`);
  const lunge = r.move!;
  const x0 = r.x;
  until(s, () => r.moveFrame >= lunge.hitboxes[0].from - 3, 100);
  assert(Math.abs(r.x - x0) > 1, 'it dashed forward');
  const ev = [...parryNow(s), ...run(s, 20)];
  assert(!ev.some((e) => e.type === 'parry'), 'no parry');
  assert(ev.some((e) => e.type === 'hit' && e.target === p.id && e.text === 'reaver.lunge'), 'lunge hit');
});

test('guard: the Bulwark blocks slashes from the front (no damage, poise wears down)', () => {
  const s = session('test.guard');
  const b = enemy(s);
  b.attackCooldown = 9999;
  const hp = b.hp, poise = b.poise;
  const ev = [...run(s, 1, BTN_ATTACK), ...run(s, 30)];
  const block = ev.find((e) => e.type === 'block');
  assert(block && block.target === b.id, 'block event');
  assert(b.hp === hp, 'no damage');
  assert(b.poise < poise, 'poise worn');
});

test('charge: holding Attack charges; released when full = the charged move, which breaks the guard; then a finisher', () => {
  const s = session('test.guard');
  const p = player(s), b = enemy(s);
  b.attackCooldown = 9999;
  const ev: SimEvent[] = [];
  for (let i = 0; i < 80 && !ev.some((e) => e.type === 'charge' && e.flags === 1); i++) ev.push(...run(s, 1, BTN_ATTACK));
  assert(ev.some((e) => e.type === 'charge' && e.flags === 0), 'charge started');
  assert(ev.some((e) => e.type === 'charge' && e.flags === 1), 'full charge');
  assert(p.state === 'charge', `charging (${p.state})`);
  const hp = b.hp;
  const out = [...run(s, 1), ...run(s, 40)];
  assert(out.some((e) => e.type === 'attack' && e.text === 'aria.charged'), 'charged move');
  const hit = out.find((e) => e.type === 'hit' && e.target === b.id && e.text === 'aria.charged');
  assert(hit && (hit.flags & HIT_GUARD_BREAK) !== 0, 'guard break');
  assert(b.hp < hp && b.broken > 0 && !b.guarding, 'damaged and broken');
  // Attack next to the broken Bulwark: the finisher
  approach(s, b, 1.5);
  const fin = [...run(s, 1, BTN_ATTACK), ...run(s, 50)];
  assert(fin.some((e) => e.type === 'attack' && e.text === 'aria.finisher'), 'finisher started');
  const fh = fin.find((e) => e.type === 'hit' && e.target === b.id && e.text === 'aria.finisher');
  assert(fh && (fh.flags & HIT_FINISH) !== 0, 'finisher hit');
  assert(b.dead || b.broken === 0, 'the break is spent');
});

test('charge let go early: nothing happens', () => {
  const s = session('test.parry');
  enemy(s).attackCooldown = 9999;
  const p = player(s);
  const ev = [...run(s, combat.chargeStart + 6, BTN_ATTACK), ...run(s, 30)];
  assert(ev.some((e) => e.type === 'charge' && e.flags === 2), 'released early');
  assert(!ev.some((e) => e.type === 'attack' && e.text === 'aria.charged'), 'no charged move');
  assert(p.state !== 'charge', 'out of the stance');
});

test('every character has a parry, a charged move and a finisher', () => {
  for (const id of ['char.aria', 'char.rhea', 'char.vex']) {
    const s = session('test.guard', id);
    const b = enemy(s);
    b.attackCooldown = 9999;
    const ev = [...run(s, 90, BTN_ATTACK), ...run(s, 1), ...run(s, 50)];
    const charged = content.character(id).charge;
    assert(ev.some((e) => e.type === 'attack' && e.text === charged), `${id}: charged move`);
    assert(ev.some((e) => e.type === 'hit' && e.text === charged && (e.flags & HIT_GUARD_BREAK) !== 0), `${id}: guard break`);
    approach(s, b, 1.5);
    const fin = [...run(s, 1, BTN_ATTACK), ...run(s, 50)];
    assert(fin.some((e) => e.type === 'hit' && (e.flags & HIT_FINISH) !== 0), `${id}: finisher`);
  }
});

test('archer: shoots from afar; a parried bolt is deflected', () => {
  const s = session('test.archer');
  const p = player(s), a = enemy(s);
  a.attackCooldown = 0;
  let bolt: Projectile | undefined;
  until(
    s,
    () => {
      bolt = s.world.actors.find((x) => x instanceof Projectile && x.def.id === 'boneArcher.bolt' && Math.abs(x.x - p.x) < 2.2) as Projectile | undefined;
      return bolt !== undefined;
    },
    200,
  );
  const ev = [...parryNow(s), ...run(s, 20)];
  const parry = ev.find((e) => e.type === 'parry');
  assert(parry && parry.flags === 1, `deflected: ${ev.map((e) => e.type + ':' + e.text + ':' + e.flags).join(' ')} p=${p.state}`);
  assert(p.hp === p.maxHp, 'unhurt');
  assert(!s.world.actors.some((x) => x instanceof Projectile && x.def.id === 'boneArcher.bolt' && !x.removed), 'bolt gone');
});

test('archer: backs off to keep its distance', () => {
  const s = session('test.archerNear');
  const p = player(s), a = enemy(s);
  a.attackCooldown = 9999;
  const d0 = Math.abs(a.x - p.x);
  run(s, 90);
  const d1 = Math.abs(a.x - p.x);
  assert(d1 > d0 + 1.5, `kept away (${d0.toFixed(2)} → ${d1.toFixed(2)})`);
  assert(a.facing === Math.sign(p.x - a.x), 'still facing the player');
});

done();
