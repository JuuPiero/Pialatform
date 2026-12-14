// Character upgrades: talent points, learning / requirements / reset, stat + combat effects, weapon upgrades, saves.
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import { Command } from '../Assets/Scripts/Sim/rpg/Command';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { memberStats, weaponAtk } from '../Assets/Scripts/Sim/rpg/stats';
import {
  MOVE_CHARGE,
  MOVE_NORMAL,
  MOVE_SKILL,
  MOVE_ULTIMATE,
  talentPoints,
  talentSpent,
  talentsOf,
  weaponMaxLevel,
  weaponUpgradeGold,
  weaponUpgradeItems,
} from '../Assets/Scripts/Sim/rpg/talents';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_ATTACK, BTN_RIGHT, BTN_SKILL } from '../Assets/Scripts/Sim/core/input';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { assert, done, loadContent, near, test } from './harness';

console.log('talents');

const W = 40;
const row = (s: string): string => (s + '.'.repeat(W)).slice(0, W - 1) + '#';
const content = loadContent([
  {
    kind: 'room', id: 'test.dummy', name: 'dummy', region: 'test', tileset: 'oakwood', exits: {}, spawns: { k: 'enemy.skeleton' },
    rows: ['#'.repeat(W), ...Array.from({ length: 8 }, () => row('#')), row('#..P..k'), ...Array.from({ length: 3 }, () => '#'.repeat(W))],
  },
]);

function session(profile: Profile): LocalSession {
  const s = new LocalSession(content, 1, [profile], content.rules.startRoom);
  s.setInput(0, 0);
  s.step();
  s.drainEvents();
  return s;
}

function send(s: LocalSession, c: Command): SimEvent[] {
  s.command(0, c);
  s.setInput(0, 0);
  s.step();
  return s.drainEvents();
}

function denied(events: SimEvent[]): string {
  const d = events.find((e) => e.type === 'denied');
  return d ? d.text : '';
}

function aria(s: LocalSession): PlayerActor {
  return s.world.party(0)!.memberById('char.aria')!;
}

test('every character has a valid tree; points grow with level and ascension', () => {
  for (const id of ['char.aria', 'char.rhea', 'char.vex']) {
    const tree = talentsOf(content, id);
    assert(tree.length >= 8, `${id}: a tree`);
    let total = 0;
    for (const t of tree) total += t.cost;
    const m = Profile.newGame(content, [id]).member(id)!;
    m.level = content.progression.maxLevel;
    m.ascension = content.progression.ascensions.length;
    // the tree can't be completed: choices matter
    assert(talentPoints(content, m) < total, `${id}: ${talentPoints(content, m)} points < tree cost ${total}`);
  }
  const p = Profile.newGame(content);
  const m = p.member('char.aria')!;
  const start = talentPoints(content, m);
  assert(start >= 1, 'a point to start with');
  m.level = 8;
  m.ascension = 1;
  assert(talentPoints(content, m) === start + 2 + 1, `level 8 + 1 ascension: ${talentPoints(content, m)}`);
});

test('learn: needs points and the required node; stats follow; reset refunds for gold', () => {
  const p = Profile.newGame(content);
  p.gold = 10000;
  const m = p.member('char.aria')!;
  m.level = 20;
  m.ascension = 1;
  const s = session(p);
  const before = memberStats(content, p, 'char.aria');
  assert(denied(send(s, new Command('learnTalent', 'char.aria', 'aria.t.mountainHeart'))).startsWith('needs'), 'requires Stoneskin first');
  let ev = send(s, new Command('learnTalent', 'char.aria', 'aria.t.stoneskin'));
  assert(ev.some((e) => e.type === 'talent' && e.text === 'aria.t.stoneskin'), 'learned event');
  ev = send(s, new Command('learnTalent', 'char.aria', 'aria.t.mountainHeart'));
  assert(!denied(ev), `learned Mountain Heart (${denied(ev)})`);
  assert(denied(send(s, new Command('learnTalent', 'char.aria', 'aria.t.stoneskin'))) === 'already learned', 'once');
  const after = memberStats(content, p, 'char.aria');
  assert(after.def > before.def && after.hp > before.hp && after.poise === before.poise + 10, `stats ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  // the live actor got them too (its health keeps its ratio)
  assert(aria(s).stats.hp === after.hp && aria(s).talents.poise === 10, 'actor stats refreshed');
  // spend everything left, then the next one is refused
  const tree = talentsOf(content, 'char.aria');
  for (let guard = 0; guard < 20; guard++) {
    const left = talentPoints(content, m) - talentSpent(content, m);
    const next = tree.find((t) => m.talents.indexOf(t.id) < 0 && t.cost <= left && (t.requires ?? []).every((r) => m.talents.indexOf(r) >= 0));
    if (!next) break;
    assert(!denied(send(s, new Command('learnTalent', 'char.aria', next.id))), `learn ${next.id}`);
  }
  assert(talentSpent(content, m) <= talentPoints(content, m), 'never overspent');
  const blocked = tree.find((t) => m.talents.indexOf(t.id) < 0 && (t.requires ?? []).every((r) => m.talents.indexOf(r) >= 0));
  if (blocked) assert(denied(send(s, new Command('learnTalent', 'char.aria', blocked.id))) === 'not enough talent points', 'out of points');
  const gold = p.gold;
  send(s, new Command('resetTalents', 'char.aria'));
  assert(m.talents.length === 0 && p.gold === gold - content.progression.talentResetGold!, 'reset costs gold');
  const reset = memberStats(content, p, 'char.aria');
  assert(reset.def === before.def && reset.hp === before.hp, 'stats back');
});

test('combat effects: damage by move kind, skill cooldown, charge time, parry window', () => {
  const p = Profile.newGame(content);
  const m = p.member('char.aria')!;
  m.level = 40;
  m.ascension = 3;
  const s = session(p);
  const a = aria(s);
  const def = a.def;
  assert(a.moveKind(a.def.moves.find((x) => x.id === def.groundCombo)!) === MOVE_NORMAL, 'combo = normal');
  assert(a.moveKind(a.def.moves.find((x) => x.id === def.skill)!) === MOVE_SKILL, 'skill');
  assert(a.moveKind(a.def.moves.find((x) => x.id === def.ultimate)!) === MOVE_ULTIMATE, 'ultimate');
  assert(a.moveKind(a.def.moves.find((x) => x.id === def.charge)!) === MOVE_CHARGE, 'charge');
  const charge0 = a.chargeTicks(s.world);
  for (const id of ['aria.t.honedEdge', 'aria.t.stoneskin', 'aria.t.mountainHeart', 'aria.t.quarryStrength', 'aria.t.bashMastery', 'aria.t.steadyWard']) {
    const ev = send(s, new Command('learnTalent', 'char.aria', id));
    assert(!denied(ev), `${id}: ${denied(ev)}`);
  }
  near(a.talents.kindMult(MOVE_NORMAL), 1.12, 1e-9, 'combo ×1.12');
  near(a.talents.kindMult(MOVE_CHARGE), 1.3, 1e-9, 'charge ×1.3');
  assert(a.chargeTicks(s.world) === Math.round(charge0 * 0.75), `charge ticks ${charge0} → ${a.chargeTicks(s.world)}`);
  assert(a.talents.parryWindow === 4, 'parry window');
  // the skill cooldown is shortened when used
  a.skillCooldown = 0;
  for (let i = 0; i < 30; i++) {
    s.setInput(0, 0);
    s.step();
  }
  s.setInput(0, BTN_SKILL);
  s.step();
  s.setInput(0, 0);
  s.step();
  const cd = Math.round(def.skillCooldown * 0.85);
  assert(a.skillCooldown > 0 && a.skillCooldown <= cd && cd < def.skillCooldown, `cooldown ${a.skillCooldown} (base ${def.skillCooldown})`);
});

test('a talent raises the damage of real hits', () => {
  // the same seed and inputs with / without Honed Edge: the first combo hit (same roll) is 12 % stronger
  const firstHit = (learn: boolean): number => {
    const p = Profile.newGame(content);
    const s = new LocalSession(content, 7, [p], 'test.dummy');
    if (learn) s.command(0, new Command('learnTalent', 'char.aria', 'aria.t.honedEdge'));
    for (let i = 0; i < 300; i++) {
      // walk right, attacking every 12 ticks
      s.setInput(0, BTN_RIGHT | (i % 12 < 2 ? BTN_ATTACK : 0));
      s.step();
      for (const e of s.drainEvents()) if (e.type === 'hit' && e.actor === s.playerId(0)) return e.amount;
    }
    return 0;
  };
  const base = firstHit(false);
  const boosted = firstHit(true);
  assert(base > 0, 'a hit landed');
  near(boosted / base, 1.12, 0.02, `talent damage: ${base} → ${boosted}`);
});

test('weapon upgrade: gold + materials per band, capped by rarity, ATK grows', () => {
  const p = Profile.newGame(content);
  const s = session(p);
  const m = p.member('char.aria')!;
  const wp = p.weapon(m.weapon)!;
  const item = content.item(wp.item);
  const cap = weaponMaxLevel(content, item);
  assert(cap > 1, `cap ${cap}`);
  p.gold = 0;
  assert(denied(send(s, new Command('upgradeWeapon', '', '', wp.uid))) === 'not enough gold', 'no gold');
  p.gold = 1000000;
  assert(denied(send(s, new Command('upgradeWeapon', '', '', wp.uid))) === 'missing materials', 'no ore');
  for (const b of content.progression.weaponUpgrade!.bands) for (const it of b.items) p.items.set(it.item, 999);
  const atk0 = memberStats(content, p, 'char.aria').atk;
  const gold0 = p.gold;
  const ore0 = p.count('item.starOre');
  let expectGold = 0;
  let expectOre = 0;
  for (let l = 1; l < cap; l++) {
    expectGold += weaponUpgradeGold(content, l);
    for (const it of weaponUpgradeItems(content, l)) if (it.item === 'item.starOre') expectOre += it.count;
    const ev = send(s, new Command('upgradeWeapon', '', '', wp.uid));
    assert(ev.some((e) => e.type === 'upgrade' && e.amount === l + 1), `upgrade to ${l + 1}: ${denied(ev)}`);
  }
  assert(wp.level === cap, 'at cap');
  assert(denied(send(s, new Command('upgradeWeapon', '', '', wp.uid))) === 'weapon at its highest level', 'capped');
  assert(p.gold === gold0 - expectGold && p.count('item.starOre') === ore0 - expectOre, 'paid');
  const atk1 = memberStats(content, p, 'char.aria').atk;
  assert(atk1 - atk0 === weaponAtk(item, cap) - weaponAtk(item, 1), `ATK ${atk0} → ${atk1}`);
  assert(aria(s).stats.atk === atk1, 'actor refreshed');
});

test('saves keep talents; unknown / unaffordable ones are dropped', () => {
  const p = Profile.newGame(content);
  const m = p.member('char.aria')!;
  m.level = 12;
  m.talents.push('aria.t.stoneskin', 'aria.t.mountainHeart');
  const json = JSON.parse(JSON.stringify(p.toJSON()));
  const back = Profile.fromJSON(json, content);
  assert(back.member('char.aria')!.talents.join() === 'aria.t.stoneskin,aria.t.mountainHeart', 'round trip');
  json.members[0].talents = ['nope', 'aria.t.stoneskin', 'aria.t.stoneskin', 'aria.t.earthshaker'];
  json.members[0].level = 1;
  const b2 = Profile.fromJSON(json, content);
  // 1 point at level 1: Stoneskin (cost 1) fits, the duplicate and the unknown are dropped, Earthshaker doesn't fit
  assert(b2.member('char.aria')!.talents.join() === 'aria.t.stoneskin', `cleaned: ${b2.member('char.aria')!.talents.join()}`);
  delete json.members[0].talents;
  assert(Profile.fromJSON(json, content).member('char.aria')!.talents.length === 0, 'old saves: none');
  // a copy (co-op clients) keeps them
  const c = new Profile();
  c.assign(back);
  assert(c.member('char.aria')!.talents.length === 2, 'assign copies talents');
});

done();
