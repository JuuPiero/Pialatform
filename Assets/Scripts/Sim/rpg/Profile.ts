import type { ContentDB } from '../content/ContentDB';
import { talentPoints } from './talents';

/** Save format version: bump it with a migration in `Profile.fromJSON` when the JSON layout changes. */
export const SAVE_VERSION = 1;

/** One owned character's progress. */
export class MemberProgress {
  level = 1;
  exp = 0;
  /** Ascensions done (each lifts the level cap to the next ProgressionDef.ascensions entry). */
  ascension = 0;
  /** Equipped weapon (WeaponItem.uid, 0 = none). */
  weapon = 0;
  /** Learned talent ids, in the order learned (Sim/rpg/talents.ts). */
  readonly talents: string[] = [];

  constructor(readonly id: string) {}
}

/** An owned weapon (weapons don't stack: each has its own level). */
export class WeaponItem {
  constructor(
    readonly uid: number,
    readonly item: string,
    public level = 1,
  ) {}
}

/** A started quest. */
export class QuestProgress {
  /** Current step index (= steps.length once done). */
  step = 0;
  /** Progress of the current step's objective (kills, talks...). */
  count = 0;
  done = false;

  constructor(readonly id: string) {}
}

/**
 * Everything a player keeps between sessions: roster and party, inventory, gold, quests, variables / flags of
 * dialogues, where they rest. Pure data — the rules that change it are in inventory.ts / quests.ts / actions.ts.
 * Final stats are never stored (stats.ts computes them from level + weapon).
 */
export class Profile {
  /** Every character the player has, by id. */
  readonly members: MemberProgress[] = [];
  /** Character ids of the active party (order = switch keys). */
  party: string[] = [];
  /** Stackable items: id → count. */
  readonly items = new Map<string, number>();
  readonly weapons: WeaponItem[] = [];
  gold = 0;
  readonly quests: QuestProgress[] = [];
  /** Quest shown by the HUD tracker ('' = none). */
  tracked = '';
  readonly vars = new Map<string, number>();
  readonly flags: string[] = [];
  /** Respawn point (the last rest shrine). */
  room = '';
  x = 0;
  y = 0;
  /** Ticks played. */
  playTicks = 0;
  /** Rooms entered at least once (the map shows them), in order of discovery. */
  readonly visited: string[] = [];
  /** Collected pickups by placement (WorldObject.place) → playTicks when picked. */
  readonly picked = new Map<string, number>();
  private _nextUid = 1;

  /** A fresh game: the start party with their start weapons, the start items and gold. */
  static newGame(content: ContentDB, party: string[] = content.rules.startParty): Profile {
    const p = new Profile();
    const r = content.rules;
    for (const id of party) p.addMember(content, id);
    p.party = party.slice();
    for (const c of r.startItems) p.items.set(c.item, (p.items.get(c.item) ?? 0) + c.count);
    p.gold = r.startGold;
    p.room = r.startRoom;
    return p;
  }

  member(id: string): MemberProgress | null {
    for (const m of this.members) if (m.id === id) return m;
    return null;
  }

  /** Adds a character to the roster with its start weapon equipped. */
  addMember(content: ContentDB, id: string): MemberProgress {
    let m = this.member(id);
    if (m) return m;
    m = new MemberProgress(id);
    const def = content.character(id);
    m.weapon = this.addWeapon(def.startWeapon).uid;
    this.members.push(m);
    return m;
  }

  addWeapon(item: string): WeaponItem {
    const w = new WeaponItem(this._nextUid++, item);
    this.weapons.push(w);
    return w;
  }

  weapon(uid: number): WeaponItem | null {
    for (const w of this.weapons) if (w.uid === uid) return w;
    return null;
  }

  /** The member holding weapon `uid`, or null. */
  holderOf(uid: number): MemberProgress | null {
    for (const m of this.members) if (m.weapon === uid) return m;
    return null;
  }

  count(item: string): number {
    return this.items.get(item) ?? 0;
  }

  quest(id: string): QuestProgress | null {
    for (const q of this.quests) if (q.id === id) return q;
    return null;
  }

  hasFlag(id: string): boolean {
    return this.flags.indexOf(id) >= 0;
  }

  setFlag(id: string): void {
    if (!this.hasFlag(id)) this.flags.push(id);
  }

  /** Records a room as discovered (true the first time). */
  visit(room: string): boolean {
    if (this.visited.indexOf(room) >= 0) return false;
    this.visited.push(room);
    return true;
  }

  /** Becomes a copy of `p` (keeps this object: screens hold on to it). Used by clients receiving the server's copy. */
  assign(p: Profile): void {
    this.members.length = 0;
    for (const m of p.members) {
      const c = new MemberProgress(m.id);
      c.level = m.level;
      c.exp = m.exp;
      c.ascension = m.ascension;
      c.weapon = m.weapon;
      for (const t of m.talents) c.talents.push(t);
      this.members.push(c);
    }
    this.party = p.party.slice();
    this.items.clear();
    for (const [k, v] of p.items) this.items.set(k, v);
    this.weapons.length = 0;
    for (const w of p.weapons) this.weapons.push(new WeaponItem(w.uid, w.item, w.level));
    this.gold = p.gold;
    this.quests.length = 0;
    for (const q of p.quests) {
      const c = new QuestProgress(q.id);
      c.step = q.step;
      c.count = q.count;
      c.done = q.done;
      this.quests.push(c);
    }
    this.tracked = p.tracked;
    this.vars.clear();
    for (const [k, v] of p.vars) this.vars.set(k, v);
    this.flags.length = 0;
    for (const x of p.flags) this.flags.push(x);
    this.room = p.room;
    this.x = p.x;
    this.y = p.y;
    this.playTicks = p.playTicks;
    this.visited.length = 0;
    for (const r of p.visited) this.visited.push(r);
    this.picked.clear();
    for (const [k, v] of p.picked) this.picked.set(k, v);
    this._nextUid = p._nextUid;
  }

  /** Plain JSON (sorted keys for maps, so the same profile always gives the same text). */
  toJSON(): SaveData {
    return {
      version: SAVE_VERSION,
      members: this.members.map(saveMember),
      party: this.party.slice(),
      items: sortedEntries(this.items),
      weapons: this.weapons.map((w) => ({ uid: w.uid, item: w.item, level: w.level })),
      gold: this.gold,
      quests: this.quests.map((q) => ({ id: q.id, step: q.step, count: q.count, done: q.done })),
      tracked: this.tracked,
      vars: sortedEntries(this.vars),
      flags: this.flags.slice(),
      room: this.room,
      x: this.x,
      y: this.y,
      playTicks: this.playTicks,
      nextUid: this._nextUid,
      visited: this.visited.slice(),
      picked: sortedEntries(this.picked),
    };
  }

  /**
   * Reads a save, dropping what the current content no longer knows (removed items, quests, characters) instead of
   * failing: an old save must always load. Throws only for a save from a newer game version.
   */
  static fromJSON(json: SaveData, content: ContentDB): Profile {
    if (typeof json !== 'object' || json === null) throw new Error('save: not an object');
    if (json.version > SAVE_VERSION) throw new Error(`save: version ${json.version} is newer than the game (${SAVE_VERSION})`);
    const p = new Profile();
    p._nextUid = num(json.nextUid, 1);
    for (const w of arr(json.weapons)) {
      if (content.items.get(w.item)?.weapon) p.weapons.push(new WeaponItem(num(w.uid, 0), w.item, Math.max(1, num(w.level, 1))));
      p._nextUid = Math.max(p._nextUid, num(w.uid, 0) + 1);
    }
    for (const m of arr(json.members)) {
      if (!content.characters.has(m.id)) continue;
      const mp = new MemberProgress(m.id);
      mp.level = Math.max(1, num(m.level, 1));
      mp.exp = Math.max(0, num(m.exp, 0));
      mp.ascension = Math.max(0, num(m.ascension, 0));
      mp.weapon = p.weapon(num(m.weapon, 0)) ? num(m.weapon, 0) : 0;
      // talents the content still has, each once, as long as the points earned cover them (content may change)
      const tree = content.character(m.id).talents ?? [];
      let left = talentPoints(content, mp);
      for (const id of arr(m.talents)) {
        const t = tree.find((x) => x.id === id);
        if (!t || mp.talents.indexOf(id) >= 0 || t.cost > left) continue;
        mp.talents.push(id);
        left -= t.cost;
      }
      p.members.push(mp);
    }
    // a member without a valid weapon gets its start weapon back
    for (const m of p.members) if (m.weapon === 0) m.weapon = p.addWeapon(content.character(m.id).startWeapon).uid;
    p.party = arr(json.party).filter((id): id is string => typeof id === 'string' && p.member(id) !== null);
    if (p.party.length === 0) {
      for (const id of content.rules.startParty) p.addMember(content, id);
      p.party = content.rules.startParty.slice();
    }
    for (const e of arr(json.items)) {
      const id = e[0];
      if (typeof id === 'string' && content.items.has(id) && num(e[1], 0) > 0) p.items.set(id, num(e[1], 0));
    }
    p.gold = Math.max(0, num(json.gold, 0));
    for (const q of arr(json.quests)) {
      if (!content.quests.has(q.id)) continue;
      const qp = new QuestProgress(q.id);
      qp.step = Math.max(0, num(q.step, 0));
      qp.count = Math.max(0, num(q.count, 0));
      qp.done = q.done === true;
      p.quests.push(qp);
    }
    p.tracked = typeof json.tracked === 'string' && p.quest(json.tracked) ? json.tracked : '';
    for (const e of arr(json.vars)) {
      const k = e[0];
      if (typeof k === 'string') p.vars.set(k, num(e[1], 0));
    }
    for (const f of arr(json.flags)) if (typeof f === 'string') p.flags.push(f);
    p.room = typeof json.room === 'string' && content.rooms.has(json.room) ? json.room : content.rules.startRoom;
    p.x = num(json.x, 0);
    p.y = num(json.y, 0);
    p.playTicks = num(json.playTicks, 0);
    for (const r of arr(json.visited)) if (typeof r === 'string' && content.rooms.has(r)) p.visit(r);
    for (const e of arr(json.picked)) {
      const k = e[0];
      if (typeof k === 'string') p.picked.set(k, num(e[1], 0));
    }
    return p;
  }
}

export interface SaveMember {
  id: string;
  level: number;
  exp: number;
  ascension: number;
  weapon: number;
  /** Since the talent trees (absent in older saves). */
  talents?: string[];
}

/** A save's map entry: [id, value] (one JSON array; a mixed tuple has no native type on 3DS). */
export type SaveEntry = (string | number)[];

/** The JSON of a save (what `Profile.toJSON` writes). */
export interface SaveData {
  version: number;
  members: SaveMember[];
  party: string[];
  items: SaveEntry[];
  weapons: { uid: number; item: string; level: number }[];
  gold: number;
  quests: { id: string; step: number; count: number; done: boolean }[];
  tracked: string;
  vars: SaveEntry[];
  flags: string[];
  room: string;
  x: number;
  y: number;
  playTicks: number;
  nextUid: number;
  /** Since phase 4 (absent in older saves). */
  visited?: string[];
  picked?: SaveEntry[];
}

function saveMember(m: MemberProgress): SaveMember {
  return { id: m.id, level: m.level, exp: m.exp, ascension: m.ascension, weapon: m.weapon, talents: m.talents.slice() };
}

function sortedEntries(m: Map<string, number>): SaveEntry[] {
  const keys = Array.from(m.keys()).sort();
  return keys.map((k) => [k, m.get(k)!]);
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function arr<T>(v: T[] | undefined): T[] {
  return Array.isArray(v) ? v : [];
}
