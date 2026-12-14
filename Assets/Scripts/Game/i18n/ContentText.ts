import type { ContentDB } from '../../Sim/content/ContentDB';
import { Loc } from './Loc';

/**
 * Puts the content's display texts (names, descriptions, dialogue lines, quest steps, hints...) in the current
 * language, in place. The Sim reads ids only, so translated tables play exactly like English ones; the English
 * originals are kept by key (`<kind>:<id>:<field>`) for the next switch. Tools~/locale.mjs extracts the same fields.
 */
export class ContentText {
  private static readonly _english = new Map<string, string>();
  private static _db: ContentDB | null = null;
  private static _applied = '';

  /** Translates `db` to the current language (again only when the language or the tables changed). */
  static apply(db: ContentDB): void {
    if (ContentText._db === db && ContentText._applied === Loc.id) return;
    if (ContentText._db !== db) ContentText._english.clear();
    ContentText._db = db;
    ContentText._applied = Loc.id;
    const T = ContentText.text;
    for (const c of db.characters.values()) {
      c.name = T(`char:${c.id}:name`, c.name);
      if (c.talents) {
        for (const t of c.talents) {
          t.name = T(`talent:${t.id}:name`, t.name);
          t.description = T(`talent:${t.id}:desc`, t.description);
        }
      }
    }
    for (const e of db.enemies.values()) e.name = T(`enemy:${e.id}:name`, e.name);
    for (const r of db.rooms.values()) {
      r.name = T(`room:${r.id}:name`, r.name);
      if (r.hints) for (const h of r.hints) h.text = T(`hint:${r.id}:${h.id}`, h.text);
    }
    for (const r of db.regions.values()) r.name = T(`region:${r.id}:name`, r.name);
    for (const w of db.waypoints.values()) w.name = T(`waypoint:${w.id}:name`, w.name);
    for (const it of db.items.values()) {
      it.name = T(`item:${it.id}:name`, it.name);
      it.description = T(`item:${it.id}:desc`, it.description);
    }
    for (const n of db.npcs.values()) n.name = T(`npc:${n.id}:name`, n.name);
    for (const s of db.shops.values()) s.name = T(`shop:${s.id}:name`, s.name);
    for (const q of db.quests.values()) {
      q.name = T(`quest:${q.id}:name`, q.name);
      q.description = T(`quest:${q.id}:desc`, q.description);
      for (let i = 0; i < q.steps.length; i++) q.steps[i].text = T(`quest:${q.id}:step${i}`, q.steps[i].text);
    }
    for (const d of db.dialogues.values()) {
      d.speaker = T(`dialogue:${d.id}:speaker`, d.speaker);
      for (const n of d.nodes) {
        const key = `dialogue:${d.id}:${n.id}`;
        if (n.speaker) n.speaker = T(`${key}:speaker`, n.speaker);
        if (n.text) n.text = T(`${key}:text`, n.text);
        if (n.choices) for (let i = 0; i < n.choices.length; i++) n.choices[i].text = T(`${key}:choice${i}`, n.choices[i].text);
      }
    }
    if (db.hasReactions) for (const r of db.reactions.reactions) r.name = T(`reaction:${r.id}:name`, r.name);
  }

  /** The text of `key` in the current language; `shown` = what the table holds now (English the first time). */
  private static text(key: string, shown: string): string {
    const en = ContentText._english;
    if (!en.has(key)) en.set(key, shown);
    return Loc.tr(en.get(key)!);
  }
}
