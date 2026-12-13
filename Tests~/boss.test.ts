// Phase 2 "done" check (Docs/GameDesign.md §9): the first boss fight uses every phase-2 mechanic. A bot plays the
// real arena with the start party against the Hollow Warden through the Sim only: it rotates the party, fires skills
// and ultimates, dashes through swings at the last moment and jumps the ground waves. The fight must end with the
// boss down, having gone through both phases, with switches, skills, ultimates, reactions, perfect dodges and a
// poise break all happening along the way.
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import { Projectile } from '../Assets/Scripts/Sim/actors/Projectile';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_ATTACK, BTN_DASH, BTN_JUMP, BTN_LEFT, BTN_RIGHT, BTN_SKILL, BTN_SWAP1, BTN_ULTIMATE } from '../Assets/Scripts/Sim/core/input';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { assert, done, loadContent, readData, test } from './harness';

console.log('boss');

/** The real arena with a start marker next to its entrance. */
function arenaWithStart(): unknown {
  const arena = readData('rooms/arena.json') as { rows: string[]; id: string };
  const rows = arena.rows.slice();
  rows[13] = rows[13].slice(0, 3) + 'P' + rows[13].slice(4);
  return { ...arena, id: 't.arena', rows };
}

class BossBot {
  private tick = 0;
  private prev = 0;
  private jumpHold = 0;
  private sinceSwitch = 0;

  constructor(private readonly s: LocalSession) {}

  private get p(): PlayerActor {
    return this.s.party(0)!.field;
  }

  boss(): EnemyActor | null {
    for (const a of this.s.world.actors) if (a instanceof EnemyActor && a.def.boss) return a;
    return null;
  }

  input(): number {
    this.tick++;
    this.sinceSwitch++;
    const p = this.p, b = this.boss(), party = this.s.party(0)!;
    if (!b || b.dead || p.dead) return 0;
    const dx = b.x - p.x;
    const dir = dx >= 0 ? 1 : -1;
    const dist = Math.abs(dx);
    let btn = 0;
    const press = (bit: number): void => {
      if (!(this.prev & bit)) btn |= bit;
    };

    // a swing about to land on us: dash through it at the last moment (perfect dodge)
    const m = b.move;
    if (m && m.hitboxes.length) {
      const h = m.hitboxes[0];
      const until = h.from - b.moveFrame;
      const reach = h.x + h.w * 0.5 + 0.6;
      if (until >= 0 && until <= 2 && dist <= reach) {
        press(BTN_DASH);
        btn |= dir > 0 ? BTN_RIGHT : BTN_LEFT;
      }
    }
    // ground waves coming at us: jump them
    for (const a of this.s.world.actors) {
      if (!(a instanceof Projectile) || a.team === p.team || a.def.id !== 'warden.wave') continue;
      const toward = (p.x - a.x) * Math.sign(a.vx);
      if (toward > 0 && toward < 2.2 && p.grounded && this.jumpHold === 0) this.jumpHold = 14;
    }
    if (this.jumpHold > 0) {
      this.jumpHold--;
      if (this.jumpHold > 0) btn |= BTN_JUMP;
    }

    // rotate the party: low health, or another member's skill is ready while ours cools down
    if (this.sinceSwitch > 150 && party.switchCooldown === 0) {
      const hurt = p.hp < p.maxHp * 0.35;
      for (let k = 1; k < party.members.length; k++) {
        const i = (party.active + k) % party.members.length;
        const o = party.members[i];
        if (o.dead) continue;
        if (hurt || (p.skillCooldown > 0 && o.skillCooldown === 0) || this.sinceSwitch > 420) {
          btn |= BTN_SWAP1 << i;
          this.sinceSwitch = 0;
          break;
        }
      }
    }

    // ranged members keep their distance, melee members stay close
    const ranged = p.def.id === 'char.rhea';
    const want = ranged ? 5 : 1.3;
    const attacking = b.state === 'attack';
    if (dist > want + 0.4) btn |= dir > 0 ? BTN_RIGHT : BTN_LEFT;
    else if (dist < want - 1 && !attacking) btn |= dir > 0 ? BTN_LEFT : BTN_RIGHT;
    else if (!(btn & (BTN_LEFT | BTN_RIGHT)) && p.facing !== dir && this.tick % 6 === 0) btn |= dir > 0 ? BTN_RIGHT : BTN_LEFT;

    if (p.ultimateReady) press(BTN_ULTIMATE);
    else if (p.skillCooldown === 0 && dist < (ranged ? 9 : 2.5)) press(BTN_SKILL);
    else if (dist < (ranged ? 9 : 2.2) && this.tick % 8 < 4) btn |= BTN_ATTACK;

    this.prev = btn;
    return btn;
  }
}

test('the Hollow Warden: a party fight that uses every phase-2 mechanic', () => {
  const content = loadContent([arenaWithStart()]);
  const s = new LocalSession(content, 11, [content.rules.startParty], 't.arena');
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
