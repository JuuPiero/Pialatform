import type { ContentDB } from '../content/ContentDB';
import type { ItemDef, StatsDef } from '../content/types';
import type { MemberProgress, Profile, WeaponItem } from './Profile';
import { TalentMods, computeTalentMods } from './talents';

/**
 * A character's final stats (Docs/GameDesign.md §4.1): the level-1 stats of its CharacterDef scaled by level and
 * ascensions, plus its weapon (ATK + substat), plus its talents' stat effects, plus the Lumen Seeds found (`seeds` × rules.seedHpBonus of HP).
 * Written into `out` (no allocation).
 */
export function computeStats(content: ContentDB, m: MemberProgress, weapon: WeaponItem | null, out: StatsDef, seeds = 0, talents: TalentMods | null = null): StatsDef {
  const base = content.character(m.id).stats;
  const pr = content.progression;
  const scale = 1 + pr.statPerLevel * (m.level - 1) + pr.statPerAscension * m.ascension;
  out.level = m.level;
  out.hp = Math.round(base.hp * scale);
  out.atk = Math.round(base.atk * scale);
  out.def = Math.round(base.def * scale);
  out.critRate = base.critRate;
  out.critDmg = base.critDmg;
  out.poise = base.poise;
  const w = weapon ? content.items.get(weapon.item)?.weapon : undefined;
  if (weapon && w) {
    out.atk += weaponAtk(content.item(weapon.item), weapon.level);
    const v = w.substatValue;
    switch (w.substat) {
      case 'critRate':
        out.critRate += v;
        break;
      case 'critDmg':
        out.critDmg += v;
        break;
      case 'atkPct':
        out.atk += Math.round(base.atk * scale * v);
        break;
      case 'hpPct':
        out.hp += Math.round(base.hp * scale * v);
        break;
      case 'defPct':
        out.def += Math.round(base.def * scale * v);
        break;
    }
  }
  if (talents) {
    out.hp += Math.round(base.hp * scale * talents.hpPct);
    out.atk += Math.round(base.atk * scale * talents.atkPct);
    out.def += Math.round(base.def * scale * talents.defPct);
    out.critRate += talents.critRate;
    out.critDmg += talents.critDmg;
    out.poise += talents.poise;
  }
  if (seeds > 0) out.hp = Math.round(out.hp * (1 + seeds * content.rules.seedHpBonus));
  return out;
}

export function weaponAtk(item: ItemDef, level: number): number {
  const w = item.weapon!;
  return Math.round(w.atk + w.atkPerLevel * (level - 1));
}

/** Experience needed to go from `level` to level + 1. */
export function expToNext(content: ContentDB, level: number): number {
  const pr = content.progression;
  return Math.round(pr.expBase * Math.pow(pr.expGrowth, level - 1));
}

/** Highest level reachable before the next ascension (maxLevel once every ascension is done). */
export function levelCap(content: ContentDB, m: MemberProgress): number {
  const asc = content.progression.ascensions;
  return m.ascension < asc.length ? asc[m.ascension].level : content.progression.maxLevel;
}

/**
 * Adds experience, levelling up as far as the cap allows (experience beyond the cap is kept only up to one level's
 * worth, like the reference games: a capped character doesn't bank infinite exp). Returns levels gained.
 */
export function addExp(content: ContentDB, m: MemberProgress, amount: number): number {
  const before = m.level;
  const cap = levelCap(content, m);
  m.exp += Math.max(0, Math.floor(amount));
  while (m.level < cap) {
    const need = expToNext(content, m.level);
    if (m.exp < need) break;
    m.exp -= need;
    m.level++;
  }
  if (m.level >= cap) m.exp = Math.min(m.exp, m.level < content.progression.maxLevel ? expToNext(content, m.level) - 1 : 0);
  return m.level - before;
}

/** Stats of a roster member by id (for menus): a fresh object. */
export function memberStats(content: ContentDB, profile: Profile, id: string): StatsDef {
  const m = profile.member(id);
  if (!m) throw new Error(`memberStats: '${id}' isn't in the roster`);
  const mods = computeTalentMods(content, m, new TalentMods());
  return computeStats(content, m, profile.weapon(m.weapon), { level: 1, hp: 0, atk: 0, def: 0, critRate: 0, critDmg: 0, poise: 0 }, seedCount(content, profile), mods);
}

/** Lumen Seeds the profile holds (0 when the rules name no seed item). */
export function seedCount(content: ContentDB, profile: Profile): number {
  const id = content.rules.seedItem;
  return id ? profile.count(id) : 0;
}
