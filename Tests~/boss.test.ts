// Phase 2 "done" check (Docs/GameDesign.md §9): the first boss fight uses every phase-2 mechanic. A bot plays the
// real arena with the start party against the Hollow Warden through the Sim only: it rotates the party, fires skills
// and ultimates, dashes through swings at the last moment and jumps the ground waves. The fight must end with the
// boss down, having gone through both phases, with switches, skills, ultimates, reactions, perfect dodges and a
// poise break all happening along the way.
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { BossBot, arenaWithStart } from './bots';
import { assert, done, loadContent, test } from './harness';

console.log('boss');

test('the Hollow Warden: a party fight that uses every phase-2 mechanic', () => {
  const content = loadContent([arenaWithStart()]);
  const s = new LocalSession(content, 11, [Profile.newGame(content)], 't.arena');
  const bot = new BossBot(s);
  const boss = bot.boss();
  assert(boss, 'the arena spawns the boss');
  assert(boss.aura === 'solar', `phase 1 aura solar, got '${boss.aura}'`);
  const seen = new Map<string, number>();
  const reactions = new Set<string>();
  let wipes = 0;
  let t = 0;
  const limit = 60 * 240;
  for (; t < limit && !s.world.completed; t++) {
    s.setInput(0, bot.input());
    s.step();
    const events: SimEvent[] = s.drainEvents();
    for (const e of events) {
      seen.set(e.type, (seen.get(e.type) ?? 0) + 1);
      if (e.type === 'reaction') reactions.add(e.text);
      if (e.type === 'death' && s.party(0)!.allDead) wipes++;
    }
  }
  const count = (k: string): number => seen.get(k) ?? 0;
  console.log(
    `    ${(t / 60).toFixed(1)} s, boss hp ${boss.hp}/${boss.maxHp} phase ${boss.phase}, wipes ${wipes}; switch ${count('switch')}, skill ${count('skill')}, ` +
      `ultimate ${count('ultimate')}, reactions ${count('reaction')} [${[...reactions].join(', ')}], perfect ${count('perfectDodge')}, ` +
      `breaks ${count('poiseBreak')}, phases ${count('phase')}`,
  );
  assert(boss.dead && s.world.completed, 'the boss is defeated and the region cleared');
  assert(wipes === 0, `the party was wiped ${wipes} time(s)`);
  assert(count('phase') === 1 && boss.phase === 1, 'went through the second phase');
  for (const k of ['switch', 'skill', 'ultimate', 'reaction', 'perfectDodge', 'poiseBreak']) assert(count(k) > 0, `no '${k}' during the fight`);
  assert(reactions.size >= 2, `at least two kinds of reactions (solar and tide phases), got ${[...reactions].join(', ')}`);
});

done();
