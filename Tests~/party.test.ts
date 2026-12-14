// Phase 2 Sim tests: party switching, projectiles, skills / ultimates / energy, elements + reactions, perfect dodge,
// poise breaks, Resonance intro / outro. No engine involved.
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import { Projectile } from '../Assets/Scripts/Sim/actors/Projectile';
import { SWITCH_DEATH, SWITCH_RESONANCE, type SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_ATTACK, BTN_DASH, BTN_LEFT, BTN_RIGHT, BTN_SKILL, BTN_SWAP1, BTN_SWAP2, BTN_SWAP3, BTN_ULTIMATE } from '../Assets/Scripts/Sim/core/input';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { assert, done, loadContent, test } from './harness';

console.log('party');

function room(id: string, rows: string[], spawns: Record<string, string> = {}): unknown {
  return { kind: 'room', id, name: id, region: 'test', tileset: 'oakwood', rows, spawns, exits: {} };
}
const W = 40;
const pad = (s: string): string => (s + '.'.repeat(W)).slice(0, W - 1) + '#';
const sky = (n: number): string[] => Array.from({ length: n }, () => pad('#'));
const ground = (n: number): string[] => Array.from({ length: n }, () => '#'.repeat(W));
const ROOMS = [
  room('t.flat', ['#'.repeat(W), ...sky(10), pad('#..P'), ...ground(3)]),
  room('t.far', ['#'.repeat(W), ...sky(8), pad('#..P..........k'), ...ground(3)], { k: 'enemy.skeleton' }),
  room('t.near', ['#'.repeat(W), ...sky(8), pad('#..P.k'), ...ground(3)], { k: 'enemy.skeleton' }),
  room('t.ember', ['#'.repeat(W), ...sky(8), pad('#..P.e'), ...ground(3)], { e: 'enemy.emberSlime' }),
  room('t.mire', ['#'.repeat(W), ...sky(8), pad('#..P..m.s'), ...ground(3)], { m: 'enemy.mireSlime', s: 'enemy.slime' }),
];
const content = loadContent(ROOMS);
const PARTY = ['char.aria', 'char.rhea', 'char.vex'];

function session(roomId: string, party = PARTY, seed = 1): LocalSession {
  return new LocalSession(content, seed, [Profile.newGame(content, party)], roomId);
}
function field(s: LocalSession): PlayerActor {
  return s.party(0)!.field;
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
/** Presses then releases a button (one press edge). */
function tap(s: LocalSession, buttons: number, hold = 2, after = 2): SimEvent[] {
  return [...run(s, hold, buttons), ...run(s, after)];
}
function enemies(s: LocalSession): EnemyActor[] {
  return s.world.actors.filter((a): a is EnemyActor => a instanceof EnemyActor);
}

test('only the field character is in the world; a switch keeps position and motion', () => {
  const s = session('t.flat');
  run(s, 10);
  const party = s.party(0)!;
  assert(party.members.length === 3, 'three members');
  const players = s.world.actors.filter((a) => party.members.includes(a as PlayerActor));
  assert(players.length === 1 && players[0] === party.field, 'one character on the field');
  run(s, 20, BTN_RIGHT);
  const aria = field(s);
  const x = aria.x;
  const ev = tap(s, BTN_RIGHT | BTN_SWAP2, 1, 0);
  const rhea = field(s);
  assert(rhea.def.id === 'char.rhea', `Rhea on the field, got ${rhea.def.id}`);
  assert(Math.abs(rhea.x - x) < 0.5 && rhea.vx > 0, 'took over position and running speed');
  assert(!s.world.actors.includes(aria), 'Aria left the world');
  assert(ev.some((e) => e.type === 'switch' && e.actor === rhea.id && e.target === aria.id), 'switch event');
  tap(s, BTN_SWAP1);
  assert(field(s) === rhea, 'switch cooldown blocks an immediate switch back');
  run(s, content.rules.switchCooldown);
  tap(s, BTN_SWAP1);
  assert(field(s) === aria, 'after the cooldown the switch back works');
});

test('the field character falls → the next one comes in; everyone down → respawn together', () => {
  const s = session('t.flat');
  run(s, 5);
  const party = s.party(0)!;
  field(s).die(s.world);
  const ev = run(s, content.rules.deathSwitchDelay + 2);
  const sw = ev.find((e) => e.type === 'switch');
  assert(sw && (sw.flags & SWITCH_DEATH) !== 0, 'switch on death');
  assert(field(s).def.id === 'char.rhea' && !field(s).dead, 'Rhea came in');
  field(s).die(s.world);
  run(s, content.rules.deathSwitchDelay + 2);
  assert(field(s).def.id === 'char.vex', 'then Vex');
  field(s).die(s.world);
  run(s, 200);
  assert(party.members.every((m) => !m.dead && m.hp === m.maxHp), 'whole party back with full health');
});

test("Rhea's arrows fly, hit a far skeleton and disappear", () => {
  const s = session('t.far', ['char.rhea']);
  run(s, 5);
  const sk = enemies(s)[0];
  const hp0 = sk.hp;
  const ev = run(s, 60, BTN_RIGHT | BTN_ATTACK);
  assert(ev.some((e) => e.type === 'spawn' && s.world.actor(e.actor) instanceof Projectile) || ev.some((e) => e.type === 'hit' && e.text === 'rhea.arrow'), 'an arrow was released');
  run(s, 60);
  assert(sk.hp < hp0, `skeleton 10 tiles away hit (${hp0} → ${sk.hp})`);
  assert(!s.world.actors.some((a) => a instanceof Projectile), 'arrows gone');
});

test('skill: cooldown; hits fill energy; the ultimate needs full energy', () => {
  const s = session('t.near', ['char.aria']);
  run(s, 5);
  const p = field(s);
  let ev = tap(s, BTN_SKILL, 2, 40);
  assert(ev.some((e) => e.type === 'skill' && e.text === 'aria.shieldBash'), 'shield bash used');
  assert(p.skillCooldown > 0, 'skill on cooldown');
  ev = tap(s, BTN_SKILL, 2, 10);
  assert(!ev.some((e) => e.type === 'skill'), 'no second skill during the cooldown');
  assert(p.energy > 0, `energy from the hit: ${p.energy}`);
  ev = tap(s, BTN_ULTIMATE, 2, 10);
  assert(!ev.some((e) => e.type === 'ultimate'), 'ultimate refused without full energy');
  p.energy = p.maxEnergy;
  ev = tap(s, BTN_ULTIMATE, 2, 70);
  assert(ev.some((e) => e.type === 'ultimate'), 'ultimate with full energy');
  assert(p.energy < p.maxEnergy, 'energy spent');
});

test('Aero: crystal combo, Volt Step blink, Thunderfall storm on the skeleton', () => {
  const s = session('t.near', ['char.aero']);
  run(s, 5);
  const p = field(s);
  const sk = enemies(s)[0];
  const hp0 = sk.hp;
  const x0 = p.x;
  let ev = tap(s, BTN_SKILL, 2, 30);
  assert(ev.some((e) => e.type === 'skill' && e.text === 'aero.voltStep'), 'volt step used');
  assert(Math.abs(p.x - x0) > 1, `blinked forward (${x0} → ${p.x})`);
  p.x = p.prevX = x0;
  run(s, 20);
  const moves = new Set<string>();
  for (let i = 0; i < 40; i++) {
    run(s, 1, i % 8 < 2 ? BTN_ATTACK : 0);
    if (p.move) moves.add(p.move.id);
  }
  for (const m of ['aero.slash1', 'aero.slash2', 'aero.slash3']) assert(moves.has(m), `combo reaches ${m}: ${[...moves].join()}`);
  assert(sk.hp < hp0, `combo hits (${hp0} → ${sk.hp})`);
  p.energy = p.maxEnergy;
  const hp1 = sk.hp;
  ev = tap(s, BTN_ULTIMATE, 2, 90);
  assert(ev.some((e) => e.type === 'ultimate'), 'thunderfall');
  assert(ev.some((e) => e.type === 'hit' && e.text === 'aero.storm') || sk.hp < hp1 || sk.dead, 'the storm hits');
});

test('Umbra on an Ember Slime → Eclipse (defense shred); the innate aura stays', () => {
  const s = session('t.ember', ['char.vex']);
  run(s, 3);
  const slime = enemies(s)[0];
  assert(slime.aura === 'solar' && slime.auraTicks === -1, 'innate solar aura');
  let ev: SimEvent[] = [];
  for (let i = 0; i < 90 && !ev.some((e) => e.type === 'reaction'); i++) ev.push(...run(s, 1, i % 6 < 3 ? BTN_ATTACK : 0));
  const r = ev.find((e) => e.type === 'reaction');
  assert(r && r.text === 'eclipse', `eclipse, got ${r?.text}`);
  assert(slime.dead || (slime.shred > 0 && slime.aura === 'solar'), 'defense shred, aura kept');
});

test("Rhea's gale blade on a Mire Slime → Swirl spreads Tide to the slime next to it", () => {
  const s = session('t.mire', ['char.rhea']);
  run(s, 3);
  const [mire, green] = enemies(s);
  assert(green.aura === '', 'green slime starts unmarked');
  mire.x = 6.5;
  green.x = 7.8;
  // the skill's wind blade flies through both
  const ev = tap(s, BTN_SKILL, 2, 60);
  const r = ev.find((e) => e.type === 'reaction');
  assert(r && r.text === 'swirl', `swirl, got ${r?.text}`);
  assert(green.aura === 'tide' || ev.some((e) => e.type === 'aura' && e.target === green.id && e.text === 'tide'), 'tide spread to the neighbour');
});

test('perfect dodge: dashing through a swing at the last moment → Focus, no damage', () => {
  const s = session('t.near', ['char.vex']);
  const p = field(s);
  const sk = enemies(s)[0];
  // wait for the skeleton's swing to come close to its active frames, then dash through it
  let dodged = false;
  let hurt = false;
  for (let i = 0; i < 300 && !dodged; i++) {
    const m = sk.move;
    const hb = m?.hitboxes[0];
    const soon = !!(m && hb && sk.moveFrame === hb.from - 2);
    const ev = run(s, 1, soon ? BTN_DASH | BTN_RIGHT : 0);
    dodged = ev.some((e) => e.type === 'perfectDodge');
    hurt ||= ev.some((e) => e.type === 'hit' && e.target === p.id);
  }
  assert(dodged, 'perfect dodge happened');
  assert(p.focus > 0, 'Focus active');
  assert(!hurt, 'no damage taken');
});

test('poise break: a heavy hit staggers the skeleton and it takes more damage', () => {
  const s = session('t.near', ['char.aria']);
  run(s, 3);
  const sk = enemies(s)[0];
  const ev = tap(s, BTN_SKILL, 2, 30);
  assert(ev.some((e) => e.type === 'poiseBreak' && e.target === sk.id), 'shield bash broke its poise');
  assert(sk.broken > 0 && sk.state === 'hurt', 'staggered');
});

test('full Resonance: switching plays the outro and the intro', () => {
  const s = session('t.flat');
  run(s, 5);
  const party = s.party(0)!;
  party.resonance = party.resonanceMax;
  const ev = tap(s, BTN_SWAP3, 1, 1);
  const sw = ev.find((e) => e.type === 'switch');
  assert(sw && (sw.flags & SWITCH_RESONANCE) !== 0, 'resonance switch');
  assert(field(s).move?.id === 'vex.intro', `intro playing, got ${field(s).move?.id}`);
  assert(s.world.actors.some((a) => a instanceof Projectile && a.def.id === 'aria.outro'), "Aria's outro left behind");
  assert(party.resonance === 0, 'resonance spent');
});

test('determinism with switches, skills and projectiles', () => {
  const script = (s: LocalSession): string => {
    const seq = [BTN_RIGHT, BTN_ATTACK, BTN_SWAP2, BTN_ATTACK | BTN_RIGHT, BTN_SKILL, BTN_SWAP3, BTN_ATTACK, BTN_DASH | BTN_LEFT, BTN_SKILL, 0];
    for (let i = 0; i < 600; i++) {
      s.setInput(0, seq[Math.floor(i / 7) % seq.length]);
      s.step();
      s.drainEvents();
    }
    return JSON.stringify(s.world.actors.map((a) => [a.id, a.x.toFixed(6), a.y.toFixed(6), a.hp, a.state]));
  };
  assert(script(session('t.near', PARTY, 9)) === script(session('t.near', PARTY, 9)), 'same result');
});

done();
