import type { ContentDB } from '../../Sim/content/ContentDB';
import type { ItemDef, StatsDef } from '../../Sim/content/types';
import type { Profile } from '../../Sim/rpg/Profile';
import { tr } from '../i18n/Loc';

/** Text helpers shared by the HUD, the menu and the shop (presentation only: wording and colors live here). */

export const GOLD_COLOR = '#ffd98a';
export const DIM_COLOR = '#a89c8c';

/** Rarity colors, 1..5 stars. */
const RARITY = ['#b8b0a4', '#8fd18a', '#7ab4ff', '#c58cff', '#ffc65c'];

export function rarityColor(r: number): string {
  return RARITY[Math.max(0, Math.min(RARITY.length - 1, r - 1))];
}

export function stars(r: number): string {
  return '★'.repeat(Math.max(0, r));
}

/** The item's name in its rarity color. */
export function itemName(item: ItemDef): string {
  return `<color=${rarityColor(item.rarity)}>${item.name}</color>`;
}

/** The current objective of a quest with its progress ("Drive back the slimes  2 / 4"), '' when done / unknown. */
export function objectiveLine(content: ContentDB, profile: Profile, questId: string): string {
  const q = profile.quest(questId);
  const def = content.quests.get(questId);
  if (!q || !def || q.done) return '';
  const step = def.steps[q.step];
  if (!step) return '';
  const o = step.objective;
  const count = o.type === 'collect' ? profile.count(o.targets[0]) : q.count;
  return o.count > 1 ? `${step.text}  <color=${DIM_COLOR}>${Math.min(count, o.count)} / ${o.count}</color>` : step.text;
}

/** "Critical Rate", "+12.0%" etc. for a weapon substat. */
export function substatText(id: string, v: number): string {
  switch (id) {
    case 'critRate':
      return `${tr('Crit Rate')} +${pct(v)}`;
    case 'critDmg':
      return `${tr('Crit DMG')} +${pct(v)}`;
    case 'atkPct':
      return `ATK +${pct(v)}`;
    case 'hpPct':
      return `HP +${pct(v)}`;
    case 'defPct':
      return `DEF +${pct(v)}`;
    default:
      return '';
  }
}

export function pct(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

/** The stats block of the party screen. */
export function statLines(s: StatsDef): string {
  return [`HP  ${s.hp}`, `ATK  ${s.atk}`, `DEF  ${s.def}`, `${tr('Crit Rate')}  ${pct(s.critRate)}`, `${tr('Crit DMG')}  ${pct(s.critDmg)}`].join('\n');
}

/** Ticks → "1h 05m" / "12m". */
export function playTime(ticks: number, hz: number): string {
  const m = Math.floor(ticks / hz / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}
