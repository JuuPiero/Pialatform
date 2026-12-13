import type { StatsDef } from '../content/types';
import type { Rng } from '../core/rng';

/** Result of one damage roll (reused: read it right away). */
export class DamageRoll {
  amount = 0;
  crit = false;
}

/**
 * The damage formula (Docs/GameDesign.md §3.4), one pure function for client and server:
 *   dmg = ATK × power × (1 + bonus) × crit × defense factor
 *   defense factor = (attacker level + 100) / (attacker level + 100 + target DEF)
 * Elements / resistances / reactions join in phase 2.
 */
export function rollDamage(attacker: StatsDef, power: number, bonus: number, target: StatsDef, rng: Rng, out: DamageRoll): DamageRoll {
  const crit = rng.chance(attacker.critRate);
  const defense = (attacker.level + 100) / (attacker.level + 100 + target.def);
  const raw = attacker.atk * power * (1 + bonus) * (crit ? 1 + attacker.critDmg : 1) * defense;
  out.amount = Math.max(1, Math.round(raw));
  out.crit = crit;
  return out;
}
