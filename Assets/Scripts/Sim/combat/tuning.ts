import type { RulesDef } from '../content/types';

/**
 * The combat-depth numbers of the rules (parry, riposte, charge, finishers, guards) with their defaults: content
 * written before them (an older backend content version) still plays. Built once per World.
 */
export class CombatRules {
  readonly parryHitstop: number;
  readonly parryStun: number;
  readonly parryPoise: number;
  readonly riposteTicks: number;
  readonly riposteBonus: number;
  readonly parryEnergy: number;
  readonly chargeStart: number;
  readonly chargeTicks: number;
  readonly chargeWalk: number;
  readonly finisherRange: number;
  readonly finisherBonus: number;
  readonly finisherEnergy: number;
  readonly guardPoise: number;
  readonly guardMinPoise: number;

  constructor(r: RulesDef) {
    this.parryHitstop = r.parryHitstop ?? 10;
    this.parryStun = r.parryStun ?? 55;
    this.parryPoise = r.parryPoise ?? 45;
    this.riposteTicks = r.riposteTicks ?? 80;
    this.riposteBonus = r.riposteBonus ?? 1;
    this.parryEnergy = r.parryEnergy ?? 8;
    this.chargeStart = r.chargeStart ?? 16;
    this.chargeTicks = r.chargeTicks ?? 36;
    this.chargeWalk = r.chargeWalk ?? 0.25;
    this.finisherRange = r.finisherRange ?? 1.8;
    this.finisherBonus = r.finisherBonus ?? 2.5;
    this.finisherEnergy = r.finisherEnergy ?? 25;
    this.guardPoise = r.guardPoise ?? 1.5;
    this.guardMinPoise = r.guardMinPoise ?? 8;
  }
}
