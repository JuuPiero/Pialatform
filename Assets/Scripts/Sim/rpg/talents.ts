import type { ContentDB } from '../content/ContentDB';
import type { ItemCountDef, ItemDef, MoveDef, TalentDef, WeaponUpgradeBandDef } from '../content/types';
import type { MemberProgress } from './Profile';

/** What a player move counts as for talents (PlayerActor.moveKind). */
export const MOVE_NORMAL = 0;
export const MOVE_SKILL = 1;
export const MOVE_ULTIMATE = 2;
export const MOVE_CHARGE = 3;
export const MOVE_FINISHER = 4;
/** Parry, intro and anything else no talent scales. */
export const MOVE_OTHER = 5;

/**
 * Effect names a TalentEffectDef may use. Stats add to the final stats (fractions of the level stats for the
 * *Pct ones, flat for crit / poise); *Dmg multiply the damage of that kind of move (+0.1 = ×1.1); parryWindow adds
 * ticks to every parry window; chargeSpeed / skillCooldown shorten the charge / the skill cooldown (fractions);
 * energyGain adds to the energy hits give; parryHeal heals that fraction of max HP on a parry.
 */
export const TALENT_STATS = [
  'hpPct',
  'atkPct',
  'defPct',
  'critRate',
  'critDmg',
  'poise',
  'normalDmg',
  'skillDmg',
  'ultimateDmg',
  'chargeDmg',
  'finisherDmg',
  'reactionDmg',
  'brokenDmg',
  'riposteDmg',
  'parryWindow',
  'chargeSpeed',
  'skillCooldown',
  'energyGain',
  'parryHeal',
];

/** The sum of a member's learned talents (one per PlayerActor, rebuilt by Party.refreshStats). */
export class TalentMods {
  hpPct = 0;
  atkPct = 0;
  defPct = 0;
  critRate = 0;
  critDmg = 0;
  poise = 0;
  normalDmg = 0;
  skillDmg = 0;
  ultimateDmg = 0;
  chargeDmg = 0;
  finisherDmg = 0;
  reactionDmg = 0;
  brokenDmg = 0;
  riposteDmg = 0;
  parryWindow = 0;
  chargeSpeed = 0;
  skillCooldown = 0;
  energyGain = 0;
  parryHeal = 0;

  reset(): void {
    this.hpPct = 0;
    this.atkPct = 0;
    this.defPct = 0;
    this.critRate = 0;
    this.critDmg = 0;
    this.poise = 0;
    this.normalDmg = 0;
    this.skillDmg = 0;
    this.ultimateDmg = 0;
    this.chargeDmg = 0;
    this.finisherDmg = 0;
    this.reactionDmg = 0;
    this.brokenDmg = 0;
    this.riposteDmg = 0;
    this.parryWindow = 0;
    this.chargeSpeed = 0;
    this.skillCooldown = 0;
    this.energyGain = 0;
    this.parryHeal = 0;
  }

  /** Adds one effect; false for an unknown stat name. */
  add(stat: string, v: number): boolean {
    switch (stat) {
      case 'hpPct':
        this.hpPct += v;
        return true;
      case 'atkPct':
        this.atkPct += v;
        return true;
      case 'defPct':
        this.defPct += v;
        return true;
      case 'critRate':
        this.critRate += v;
        return true;
      case 'critDmg':
        this.critDmg += v;
        return true;
      case 'poise':
        this.poise += v;
        return true;
      case 'normalDmg':
        this.normalDmg += v;
        return true;
      case 'skillDmg':
        this.skillDmg += v;
        return true;
      case 'ultimateDmg':
        this.ultimateDmg += v;
        return true;
      case 'chargeDmg':
        this.chargeDmg += v;
        return true;
      case 'finisherDmg':
        this.finisherDmg += v;
        return true;
      case 'reactionDmg':
        this.reactionDmg += v;
        return true;
      case 'brokenDmg':
        this.brokenDmg += v;
        return true;
      case 'riposteDmg':
        this.riposteDmg += v;
        return true;
      case 'parryWindow':
        this.parryWindow += v;
        return true;
      case 'chargeSpeed':
        this.chargeSpeed += v;
        return true;
      case 'skillCooldown':
        this.skillCooldown += v;
        return true;
      case 'energyGain':
        this.energyGain += v;
        return true;
      case 'parryHeal':
        this.parryHeal += v;
        return true;
    }
    return false;
  }

  /** Damage multiplier of a move kind (MOVE_*). */
  kindMult(kind: number): number {
    switch (kind) {
      case MOVE_NORMAL:
        return 1 + this.normalDmg;
      case MOVE_SKILL:
        return 1 + this.skillDmg;
      case MOVE_ULTIMATE:
        return 1 + this.ultimateDmg;
      case MOVE_CHARGE:
        return 1 + this.chargeDmg;
      case MOVE_FINISHER:
        return 1 + this.finisherDmg;
    }
    return 1;
  }
}

/** Defaults of the optional ProgressionDef talent keys. */
const TALENT_START = 1;
const TALENT_EVERY = 4;
const TALENT_PER_ASCENSION = 1;
const TALENT_RESET_GOLD = 500;

/** Points a member has earned (spent or not). */
export function talentPoints(content: ContentDB, m: MemberProgress): number {
  const pr = content.progression;
  const every = Math.max(1, pr.talentEvery ?? TALENT_EVERY);
  return (pr.talentStart ?? TALENT_START) + Math.floor(m.level / every) + m.ascension * (pr.talentPerAscension ?? TALENT_PER_ASCENSION);
}

export function talentResetGold(content: ContentDB): number {
  return content.progression.talentResetGold ?? TALENT_RESET_GOLD;
}

/** The tree of a character (empty when it has none). */
export function talentsOf(content: ContentDB, character: string): TalentDef[] {
  return content.character(character).talents ?? [];
}

export function findTalent(content: ContentDB, character: string, id: string): TalentDef | null {
  for (const t of talentsOf(content, character)) if (t.id === id) return t;
  return null;
}

/** Points spent on the learned talents. */
export function talentSpent(content: ContentDB, m: MemberProgress): number {
  let n = 0;
  for (const id of m.talents) {
    const t = findTalent(content, m.id, id);
    if (t) n += t.cost;
  }
  return n;
}

export function hasTalent(m: MemberProgress, id: string): boolean {
  return m.talents.indexOf(id) >= 0;
}

/** Why `id` can't be learned now ('' = it can). */
export function learnBlocker(content: ContentDB, m: MemberProgress, id: string): string {
  const t = findTalent(content, m.id, id);
  if (!t) return 'no such talent';
  if (hasTalent(m, id)) return 'already learned';
  for (const r of t.requires ?? []) if (!hasTalent(m, r)) return `needs ${findTalent(content, m.id, r)?.name ?? r}`;
  if (talentPoints(content, m) - talentSpent(content, m) < t.cost) return 'not enough talent points';
  return '';
}

/** The effects of every learned talent, written into `out`. */
export function computeTalentMods(content: ContentDB, m: MemberProgress, out: TalentMods): TalentMods {
  out.reset();
  for (const id of m.talents) {
    const t = findTalent(content, m.id, id);
    if (!t) continue;
    for (const e of t.effects) out.add(e.stat, e.value);
  }
  return out;
}

/** Highest level a weapon can be upgraded to (1 = never: no forge rules). */
export function weaponMaxLevel(content: ContentDB, item: ItemDef): number {
  const u = content.progression.weaponUpgrade;
  if (!u || u.maxLevel.length === 0) return 1;
  return u.maxLevel[Math.max(0, Math.min(u.maxLevel.length - 1, item.rarity - 1))];
}

/** Gold to go from `level` to level + 1. */
export function weaponUpgradeGold(content: ContentDB, level: number): number {
  const u = content.progression.weaponUpgrade;
  return u ? Math.round(u.goldBase * Math.pow(u.goldGrowth, level - 1)) : 0;
}

/** Materials to go from `level` to level + 1 (empty when no band covers it). */
export function weaponUpgradeItems(content: ContentDB, level: number): ItemCountDef[] {
  const u = content.progression.weaponUpgrade;
  if (!u) return NO_ITEMS;
  let band: WeaponUpgradeBandDef | null = null;
  for (const b of u.bands) {
    if (level < b.upTo) {
      band = b;
      break;
    }
  }
  return band ? band.items : NO_ITEMS;
}

const NO_ITEMS: ItemCountDef[] = [];

/** True for a move id that is one of a character's refs (helper of PlayerActor.moveKind). */
export function isMove(m: MoveDef | null, id: string | null | undefined): boolean {
  return m !== null && id !== undefined && id !== null && id !== '' && m.id === id;
}
