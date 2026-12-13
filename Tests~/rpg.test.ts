// Phase 3 Sim tests: profile + save, stats, inventory, shop, NPC dialogue, chests, quests, locked exits — and the
// "done" check: the opening quest chain played through the Sim (talks, kills, chest, boss, rewards).
import type { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import { EnemyActor as Enemy } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_INTERACT, BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { Command } from '../Assets/Scripts/Sim/rpg/Command';
import type { PartyRpg } from '../Assets/Scripts/Sim/rpg/PartyRpg';
import { Profile, SAVE_VERSION } from '../Assets/Scripts/Sim/rpg/Profile';
import { expToNext, memberStats } from '../Assets/Scripts/Sim/rpg/stats';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { assert, done, loadContent, test } from './harness';

console.log('rpg');

const content = loadContent();

function session(profile = Profile.newGame(content), room = ''): LocalSession {
  return new LocalSession(content, 3, [profile], room);
}
function rpg(s: LocalSession): PartyRpg {
  return s.party(0)!.rpg!;
}
function field(s: LocalSession): PlayerActor {
  return s.party(0)!.field;
}
function run(s: LocalSession, n: number, buttons = 0): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) {
    s.setInput(0, buttons);
    s.step();
    out.push(...s.drainEvents());
  }
  return out;
}
function cmd(s: LocalSession, c: Command): SimEvent[] {
  s.command(0, c);
  return s.drainEvents();
}
/** Walks the field character to an object of the room and presses Interact. */
function interact(s: LocalSession, defId: string): SimEvent[] {
  const o = s.world.objects.find((x) => x.defId === defId);
  assert(o, `no object '${defId}' in ${s.world.room.id}`);
  const p = field(s);
  p.x = o.x;
  p.y = o.y;
  p.vx = 0;
  run(s, 2);
  return [...run(s, 1, BTN_INTERACT), ...run(s, 1)];
}
/** Advances / picks through the open dialogue: `picks` = choice index for each line that has choices. */
function talkThrough(s: LocalSession, picks: number[] = []): string[] {
  const lines: string[] = [];
  const r = rpg(s);
  for (let guard = 0; r.dialogue && guard < 50; guard++) {
    const d = r.dialogue;
    lines.push(d.node.text);
    if (d.choices.length) cmd(s, new Command('choose', '', '', picks.shift() ?? 0));
    else cmd(s, new Command('advance'));
  }
  assert(!r.dialogue, 'dialogue ended');
  return lines;
}
function enemies(s: LocalSession, id?: string): EnemyActor[] {
  return s.world.actors.filter((a): a is EnemyActor => a instanceof Enemy && !a.dead && (!id || a.def.id === id));
}
function questStep(s: LocalSession, id: string): number {
  const q = rpg(s).profile.quest(id);
  return q ? (q.done ? 99 : q.step) : -1;
}

test('new game: roster with start weapons, items, gold, the first quest tracked', () => {
  const p = Profile.newGame(content);
  assert(p.party.join() === 'char.aria,char.rhea,char.vex', 'start party');
  for (const id of p.party) assert(p.weapon(p.member(id)!.weapon) !== null, `${id} holds a weapon`);
  assert(p.count('item.draught') === 2 && p.gold === 100, 'start items and gold');
  const s = session(p);
  assert(questStep(s, 'quest.wake') === 0 && p.tracked === 'quest.wake', 'quest.wake started and tracked');
  const aria = field(s);
  assert(aria.stats.atk === 60 + 10 && aria.hp === aria.maxHp, `Aria ATK = base + Training Sword (${aria.stats.atk})`);
});

test('save: JSON round trip, unknown content dropped, newer versions refused', () => {
  const s = session();
  const p = rpg(s).profile;
  p.vars.set('met', 2);
  p.setFlag('x');
  const text = JSON.stringify(p.toJSON());
  const back = Profile.fromJSON(JSON.parse(text), content);
  assert(JSON.stringify(back.toJSON()) === text, 'same JSON after a round trip');
  const json = JSON.parse(text);
  json.items.push(['item.removed', 3]);
  json.quests.push({ id: 'quest.removed', step: 0, count: 0, done: false });
  json.party = ['char.nobody', 'char.vex'];
  const odd = Profile.fromJSON(json, content);
  assert(odd.count('item.removed') === 0 && !odd.quest('quest.removed') && odd.party.join() === 'char.vex', 'unknown ids dropped');
  let threw = false;
  try {
    Profile.fromJSON({ ...json, version: SAVE_VERSION + 1 }, content);
  } catch {
    threw = true;
  }
  assert(threw, 'a save from a newer version is refused');
});

test("Maren's intro: choices, a loop back, the quest advances, draughts given", () => {
  const s = session();
  const ev = interact(s, 'npc.maren');
  assert(ev.some((e) => e.type === 'dialogue' && e.flags === 1), 'dialogue opened');
  assert(rpg(s).busy, 'busy while talking');
  // ask "Who are you?" first, then "I'll handle it."
  const lines = talkThrough(s, [1, 0]);
  assert(lines.some((l) => l.startsWith('Maren.')) && lines[lines.length - 1] === 'Go with the light.', `the dialogue went through its branch: ${lines.join(' | ')}`);
  assert(questStep(s, 'quest.wake') === 1, 'talk objective done');
  assert(rpg(s).profile.count('item.draught') === 5, 'three draughts given by the step');
  // while talking, input is ignored
  interact(s, 'npc.maren');
  const x = field(s).x;
  run(s, 20, BTN_RIGHT);
  assert(field(s).x === x, 'no movement during a dialogue');
  talkThrough(s);
});

test('kills: quest progress, experience, level up, loot', () => {
  const s = session();
  interact(s, 'npc.maren');
  talkThrough(s);
  const before = rpg(s).profile.member('char.aria')!;
  const atk = field(s).stats.atk;
  let gained = 0;
  for (let i = 0; i < 4; i++) {
    const e = s.world.spawnEnemy('enemy.slime', field(s).x + 3, field(s).y);
    e.die(s.world);
    gained += run(s, 1).filter((ev) => ev.type === 'loot' || ev.type === 'gold').length;
  }
  assert(questStep(s, 'quest.wake') === 2, `4 slimes → step 2 (got ${questStep(s, 'quest.wake')})`);
  assert(gained > 0, 'slimes drop gold / gel');
  assert(before.exp === 120 || before.level > 1, `exp credited (${before.exp})`);
  // a big book levels up and raises stats
  rpg(s).give(s.world, 'item.notes', 2);
  const ev = cmd(s, new Command('levelUp', 'char.aria', 'item.notes', 2));
  assert(ev.some((e) => e.type === 'levelUp' && e.text === 'char.aria'), 'level up event');
  assert(before.level >= 3 && field(s).stats.atk > atk, `Aria level ${before.level}, ATK ${atk} → ${field(s).stats.atk}`);
});

test('inventory: use, equip, ascension gate', () => {
  const s = session();
  const r = rpg(s);
  const aria = field(s);
  aria.hp = 50;
  const ev = cmd(s, new Command('use', 'char.aria', 'item.draught'));
  assert(aria.hp > 50 && r.profile.count('item.draught') === 1, 'draught healed and was used');
  assert(ev.some((e) => e.type === 'heal'), 'heal event');
  aria.hp = aria.maxHp;
  assert(cmd(s, new Command('use', 'char.aria', 'item.draught')).some((e) => e.type === 'denied'), 'no draught at full health');
  r.give(s.world, 'item.sword.oakheart', 1);
  const oak = r.profile.weapons.find((w) => w.item === 'item.sword.oakheart')!;
  assert(cmd(s, new Command('equip', 'char.rhea', '', oak.uid)).some((e) => e.type === 'denied'), 'Rhea cannot hold a sword');
  const atk = aria.stats.atk;
  cmd(s, new Command('equip', 'char.aria', '', oak.uid));
  assert(aria.stats.atk === atk + 12 && aria.stats.def > content.character('char.aria').stats.def, 'Oakheart: +12 ATK, DEF substat');
  // level cap 10 → ascension needs gold + materials
  const m = r.profile.member('char.aria')!;
  r.give(s.world, 'item.journal', 20);
  cmd(s, new Command('levelUp', 'char.aria', 'item.journal', 20));
  assert(m.level === 10 && m.exp === expToNext(content, 10) - 1, `capped at 10 (level ${m.level}, exp ${m.exp})`);
  assert(cmd(s, new Command('ascend', 'char.aria')).some((e) => e.type === 'denied'), 'ascension refused without materials');
  r.addGold(s.world, 5000);
  r.give(s.world, 'item.slimeGel', 6);
  r.give(s.world, 'item.boneShard', 3);
  cmd(s, new Command('ascend', 'char.aria'));
  assert(m.ascension === 1 && r.profile.count('item.slimeGel') === 0, 'ascended, materials used');
  assert(memberStats(content, r.profile, 'char.aria').hp === aria.maxHp, 'menu stats = field stats');
});

test("Pip: shop through a dialogue choice, buy / sell; the side quest", () => {
  const s = session();
  const r = rpg(s);
  interact(s, 'npc.pip');
  talkThrough(s, [0]);
  assert(r.shop === 'shop.pip' && r.busy, 'shop open');
  r.give(s.world, 'item.slimeGel', 2);
  cmd(s, new Command('buy', '', 'item.draught', 2));
  assert(r.profile.gold === 40 && r.profile.count('item.draught') === 4, `bought 2 draughts (gold ${r.profile.gold})`);
  assert(cmd(s, new Command('buy', '', 'item.journal', 1)).some((e) => e.type === 'denied'), 'not enough gold');
  cmd(s, new Command('sell', '', 'item.slimeGel', 5));
  assert(r.profile.gold === 46 && r.profile.count('item.slimeGel') === 0, 'sold what was owned');
  cmd(s, new Command('closeShop'));
  assert(!r.busy, 'shop closed');
  interact(s, 'npc.pip');
  talkThrough(s, [1, 0]);
  assert(questStep(s, 'quest.gel') === 0, 'side quest accepted');
  r.give(s.world, 'item.slimeGel', 5);
  assert(questStep(s, 'quest.gel') === 1, 'collect objective met by owning 5 gel');
  interact(s, 'npc.pip');
  talkThrough(s, [1]);
  assert(questStep(s, 'quest.gel') === 99 && r.profile.count('item.slimeGel') === 0 && r.profile.count('item.tonic') === 1, 'gel handed in, rewards');
});

test('locked exit: Thornridge → arena needs the main quest', () => {
  const s = session(Profile.newGame(content), 'oakwood.ridge');
  const exit = s.world.room.exits.find((e) => e.key === '2')!;
  const p = field(s);
  p.x = exit.x - 1.2;
  p.y = exit.y;
  const ev = run(s, 60, BTN_RIGHT);
  assert(s.world.room.id === 'oakwood.ridge', 'still in Thornridge');
  assert(ev.some((e) => e.type === 'blocked' && e.text.includes('brambles')), 'told why');
  rpg(s).profile.setFlag('wardenPath');
  run(s, 60, BTN_RIGHT);
  assert(s.world.room.id === 'oakwood.arena', 'open with the flag');
});

test('the opening quest chain, start to finish (phase 3 done check)', () => {
  const s = session();
  const r = rpg(s);
  const w = s.world;
  const log: string[] = [];
  const watch = (ev: SimEvent[]): void => {
    for (const e of ev) if (e.type === 'quest') log.push(`${e.text}:${e.flags}:${e.amount}`);
  };
  // 1. Maren
  watch(interact(s, 'npc.maren'));
  talkThrough(s);
  // 2. slimes: two at the gate, the rest in the Hollow
  for (let guard = 0; questStep(s, 'quest.wake') === 1 && guard < 4; guard++) {
    for (const e of enemies(s).filter((x) => x.def.id.includes('lime'))) e.die(w);
    watch(run(s, 2));
    if (questStep(s, 'quest.wake') === 1) {
      w.enterRoom('oakwood.hollow', '1');
      watch(run(s, 2));
    }
  }
  assert(questStep(s, 'quest.wake') === 2, 'slimes cleared');
  w.enterRoom('oakwood.gate', '1');
  watch(interact(s, 'npc.maren'));
  talkThrough(s);
  assert(questStep(s, 'quest.wake') === 99 && questStep(s, 'quest.shard') === 0, 'quest.wake done → quest.shard');
  // 3. the canopy cache only shows during quest.shard
  w.enterRoom('oakwood.canopy', '3');
  watch(interact(s, 'chest.canopyShard'));
  assert(r.profile.count('item.heartShard') === 1 && questStep(s, 'quest.shard') === 1, 'shard found');
  assert(!r.objectVisible(w.objects.find((o) => o.defId === 'chest.canopyShard')!, content), 'opened chests stay gone');
  w.enterRoom('oakwood.gate', '1');
  watch(interact(s, 'npc.maren'));
  talkThrough(s);
  assert(questStep(s, 'quest.shard') === 99 && r.profile.count('item.heartShard') === 0, 'shard handed in');
  assert(r.profile.weapons.some((x) => x.item === 'item.sword.oakheart') && r.profile.hasFlag('wardenPath'), 'Oakheart + the path opened');
  // 4. the Warden (the fight itself: boss.test.ts)
  w.enterRoom('oakwood.ridge', '1');
  w.enterRoom('oakwood.arena', '1');
  const boss = enemies(s, 'enemy.warden')[0];
  assert(boss, 'the Warden waits');
  boss.die(w);
  watch(run(s, 2));
  assert(questStep(s, 'quest.warden') === 1 && r.profile.count('item.wardenHeart') === 1, 'Warden down, heartwood dropped');
  w.enterRoom('oakwood.ridge', '2');
  w.enterRoom('oakwood.hollow', '2');
  w.enterRoom('oakwood.gate', '1');
  watch(interact(s, 'npc.maren'));
  const last = talkThrough(s);
  assert(last[0].includes('mist is thinning'), 'Maren thanks the Wayfarer');
  assert(questStep(s, 'quest.warden') === 99 && r.profile.hasFlag('prologueDone'), 'prologue complete');
  assert(r.profile.weapons.some((x) => x.item === 'item.dagger.duskfang'), 'Duskfang rewarded');
  assert(questStep(s, 'quest.drowned') === 0, 'chapter 1 goes on: quest.drowned started (chapter1.test.ts)');
  console.log(`    quests ${log.join(' ')}; levels ${r.profile.members.map((m) => m.level).join('/')}, gold ${r.profile.gold}`);
  // the whole state survives a save
  const back = Profile.fromJSON(JSON.parse(JSON.stringify(r.profile.toJSON())), content);
  assert(back.hasFlag('prologueDone') && back.quest('quest.warden')!.done, 'saved progress reloads');
});

done();
