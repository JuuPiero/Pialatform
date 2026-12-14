import type {
  ActionDef,
  CharacterDef,
  ChestDef,
  ConditionDef,
  DialogueDef,
  EnemyDef,
  ItemDef,
  LeverDef,
  LootDef,
  MoveDef,
  NpcDef,
  PickupDef,
  ProgressionDef,
  ProjectileDef,
  QuestDef,
  ReactionDef,
  ReactionsDef,
  RegionDef,
  RoomDef,
  RulesDef,
  ShopDef,
  WaypointDef,
} from './types';
import { HINT_ACTIONS } from './types';
import { TALENT_STATS } from '../rpg/talents';
import { SHAPES, checkShape } from './validate';

/** Character fields naming a move (checked by `finish`, in this order). */
const MOVE_REF_KEYS = ['airAttack', 'skill', 'ultimate', 'intro', 'parry', 'charge', 'finisher'];

/** Thrown when content fails validation: lists every problem found. */
export class ContentError extends Error {
  constructor(public problems: string[]) {
    super(`Invalid content:\n  ${problems.join('\n  ')}`);
  }
}

/**
 * Every content definition by kind and id. Filled once at start (from JSON files in the game, from disk on the
 * server), validated, then read-only.
 */
export class ContentDB {
  readonly characters = new Map<string, CharacterDef>();
  readonly enemies = new Map<string, EnemyDef>();
  readonly rooms = new Map<string, RoomDef>();
  readonly projectiles = new Map<string, ProjectileDef>();
  readonly items = new Map<string, ItemDef>();
  readonly loots = new Map<string, LootDef>();
  readonly npcs = new Map<string, NpcDef>();
  readonly chests = new Map<string, ChestDef>();
  readonly dialogues = new Map<string, DialogueDef>();
  readonly quests = new Map<string, QuestDef>();
  readonly shops = new Map<string, ShopDef>();
  readonly regions = new Map<string, RegionDef>();
  readonly waypoints = new Map<string, WaypointDef>();
  readonly levers = new Map<string, LeverDef>();
  readonly pickups = new Map<string, PickupDef>();
  /** Where each waypoint is placed (found in the rooms by `finish`). */
  readonly waypointPlaces = new Map<string, WaypointPlace>();
  private _rules: RulesDef | null = null;
  /** Hint ids seen while validating the rooms (unique across rooms). */
  readonly _hintIds: string[] = [];
  private _progression: ProgressionDef | null = null;
  private _reactions: ReactionsDef | null = null;
  private _problems: string[] = [];

  /** Adds one parsed JSON file (`source` names it in error messages). Problems are collected for `finish`. */
  add(json: unknown, source: string): void {
    const kind = (json as { kind?: unknown } | null)?.kind;
    const shape = typeof kind === 'string' ? SHAPES[kind] : undefined;
    if (!shape) {
      this._problems.push(`${source}: unknown kind '${String(kind)}'`);
      return;
    }
    const before = this._problems.length;
    checkShape(json, shape, source, this._problems);
    if (this._problems.length > before) return;
    const id = (json as { id: string }).id;
    // one typed table per kind (the JSON is read as that definition: on 3DS a class built from the JSON)
    switch (kind) {
      case 'character':
        return this.put(this.characters, id, json as CharacterDef, kind, source);
      case 'enemy':
        return this.put(this.enemies, id, json as EnemyDef, kind, source);
      case 'room':
        return this.put(this.rooms, id, json as RoomDef, kind, source);
      case 'projectile':
        return this.put(this.projectiles, id, json as ProjectileDef, kind, source);
      case 'item':
        return this.put(this.items, id, json as ItemDef, kind, source);
      case 'loot':
        return this.put(this.loots, id, json as LootDef, kind, source);
      case 'npc':
        return this.put(this.npcs, id, json as NpcDef, kind, source);
      case 'chest':
        return this.put(this.chests, id, json as ChestDef, kind, source);
      case 'dialogue':
        return this.put(this.dialogues, id, json as DialogueDef, kind, source);
      case 'quest':
        return this.put(this.quests, id, json as QuestDef, kind, source);
      case 'shop':
        return this.put(this.shops, id, json as ShopDef, kind, source);
      case 'region':
        return this.put(this.regions, id, json as RegionDef, kind, source);
      case 'waypoint':
        return this.put(this.waypoints, id, json as WaypointDef, kind, source);
      case 'lever':
        return this.put(this.levers, id, json as LeverDef, kind, source);
      case 'pickup':
        return this.put(this.pickups, id, json as PickupDef, kind, source);
      case 'rules':
        this._rules = json as RulesDef;
        return;
      case 'reactions':
        this._reactions = json as ReactionsDef;
        return;
      case 'progression':
        this._progression = json as ProgressionDef;
        return;
    }
  }

  private put<T>(table: Map<string, T>, id: string, def: T, kind: string, source: string): void {
    if (table.has(id)) this._problems.push(`${source}: duplicate ${kind} id '${id}'`);
    table.set(id, def);
  }

  /** What a room `objects` id is: 'npc' / 'chest' / 'waypoint' / 'lever' / 'pickup' ('' = unknown). */
  objectKind(id: string): string {
    if (this.npcs.has(id)) return 'npc';
    if (this.chests.has(id)) return 'chest';
    if (this.waypoints.has(id)) return 'waypoint';
    if (this.levers.has(id)) return 'lever';
    if (this.pickups.has(id)) return 'pickup';
    return '';
  }

  /** Cross-checks references between files; throws a ContentError listing every problem. */
  finish(): this {
    const p = this._problems;
    if (!this._rules) p.push('rules: no file of kind "rules"');
    if (!this._reactions) p.push('reactions: no file of kind "reactions"');
    if (!this._progression) p.push('progression: no file of kind "progression"');
    for (const c of this.characters.values()) {
      const owner = `character ${c.id}`;
      checkMoveRefs(c.moves, owner, p, this);
      if (!findMove(c.moves, c.groundCombo)) p.push(`${owner}: groundCombo '${c.groundCombo}' is not a move`);
      const refs = [c.airAttack, c.skill, c.ultimate, c.intro, c.parry ?? '', c.charge ?? '', c.finisher ?? ''];
      for (let i = 0; i < refs.length; i++) {
        if (refs[i] && !findMove(c.moves, refs[i])) p.push(`${owner}: ${MOVE_REF_KEYS[i]} '${refs[i]}' is not a move`);
      }
      const parry = c.parry ? findMove(c.moves, c.parry) : undefined;
      if (parry && !((parry.parry ?? 0) > 0)) p.push(`${owner}: parry move '${c.parry}' needs parry > 0`);
      const fin = c.finisher ? findMove(c.moves, c.finisher) : undefined;
      if (fin && fin.finisher !== true) p.push(`${owner}: finisher move '${c.finisher}' needs finisher: true`);
      checkTalents(c, owner, p);
      if (c.outro && !this.projectiles.has(c.outro)) p.push(`${owner}: outro '${c.outro}' is not a projectile`);
      if (c.ultimate && c.energyCost <= 0) p.push(`${owner}: energyCost must be > 0`);
      const w = this.items.get(c.startWeapon)?.weapon;
      if (!w) p.push(`${owner}: startWeapon '${c.startWeapon}' is not a weapon item`);
      else if (w.type !== c.weaponType) p.push(`${owner}: startWeapon is a ${w.type}, the character holds ${c.weaponType}`);
    }
    checkRpg(this, p);
    for (const pr of this.projectiles.values()) {
      if (pr.lifetime <= 0) p.push(`projectile ${pr.id}: lifetime must be > 0`);
      checkElement(pr.hit.element, `projectile ${pr.id}`, p, this);
    }
    const rx = this._reactions;
    if (rx) {
      for (const r of rx.reactions) {
        if (r.a !== '*' && !rx.auraElements.includes(r.a) && r.a !== 'gale') p.push(`reactions: ${r.id}.a '${r.a}' is not an element`);
        if (r.b !== '*' && !rx.auraElements.includes(r.b) && r.b !== 'gale') p.push(`reactions: ${r.id}.b '${r.b}' is not an element`);
      }
    }
    for (const e of this.enemies.values()) {
      checkMoveRefs(e.moves, `enemy ${e.id}`, p, this);
      if (e.aura) checkElement(e.aura, `enemy ${e.id}`, p, this);
      if (e.ai.attackMove && !findMove(e.moves, e.ai.attackMove)) p.push(`enemy ${e.id}: ai.attackMove '${e.ai.attackMove}' is not a move`);
      if (e.loot && !this.loots.has(e.loot)) p.push(`enemy ${e.id}: unknown loot '${e.loot}'`);
      if (e.ai.type === 'boss' && !e.phases?.length) p.push(`enemy ${e.id}: ai 'boss' needs phases`);
      if (e.ai.type === 'fighter' && !e.ai.attacks?.length) p.push(`enemy ${e.id}: ai 'fighter' needs attacks`);
      for (const a of e.ai.attacks ?? []) if (!findMove(e.moves, a.move)) p.push(`enemy ${e.id}: ai attack '${a.move}' is not a move`);
      let last = 2;
      for (const ph of e.phases ?? []) {
        const where = `enemy ${e.id} phase ${ph.hpBelow}`;
        if (!(ph.hpBelow > 0 && ph.hpBelow < last)) p.push(`${where}: hpBelow must be in (0, 1] and decreasing`);
        last = ph.hpBelow;
        if (ph.aura) checkElement(ph.aura, where, p, this);
        if (ph.enterMove && !findMove(e.moves, ph.enterMove)) p.push(`${where}: enterMove '${ph.enterMove}' is not a move`);
        if (!ph.attacks.length) p.push(`${where}: no attacks`);
        for (const a of ph.attacks) if (!findMove(e.moves, a.move)) p.push(`${where}: attack '${a.move}' is not a move`);
      }
    }
    for (const r of this.rooms.values()) checkRoom(r, this, p);
    findWaypoints(this, p);
    const rules = this._rules;
    if (rules) {
      if (!this.rooms.has(rules.startRoom)) p.push(`rules: startRoom '${rules.startRoom}' doesn't exist`);
      else if (!this.rooms.get(rules.startRoom)!.rows.some((row) => row.includes('P'))) p.push(`rules: startRoom has no 'P'`);
      if (rules.startParty.length === 0) p.push('rules: startParty is empty');
      for (const id of rules.startParty) if (!this.characters.has(id)) p.push(`rules: startParty '${id}' doesn't exist`);
      for (const c of rules.startItems) checkItem(c.item, 'rules: startItems', p, this);
      if (rules.startQuest && !this.quests.has(rules.startQuest)) p.push(`rules: startQuest '${rules.startQuest}' doesn't exist`);
    }
    if (p.length) throw new ContentError(p);
    return this;
  }

  get rules(): RulesDef {
    if (!this._rules) throw new Error('ContentDB: rules not loaded');
    return this._rules;
  }

  get hasReactions(): boolean {
    return this._reactions !== null;
  }

  get reactions(): ReactionsDef {
    if (!this._reactions) throw new Error('ContentDB: reactions not loaded');
    return this._reactions;
  }

  /** The reaction of element `incoming` hitting a target marked by `aura`, or null. */
  reaction(aura: string, incoming: string): ReactionDef | null {
    for (const r of this.reactions.reactions) {
      if ((matches(r.a, aura) && matches(r.b, incoming)) || (matches(r.a, incoming) && matches(r.b, aura))) return r;
    }
    return null;
  }

  /** True if hits of `element` leave an aura (and so can react later). */
  isAuraElement(element: string): boolean {
    return element !== '' && this.reactions.auraElements.indexOf(element) >= 0;
  }

  projectile(id: string): ProjectileDef {
    return required(this.projectiles.get(id), 'projectile', id);
  }

  character(id: string): CharacterDef {
    return required(this.characters.get(id), 'character', id);
  }

  enemy(id: string): EnemyDef {
    return required(this.enemies.get(id), 'enemy', id);
  }

  room(id: string): RoomDef {
    return required(this.rooms.get(id), 'room', id);
  }
  get hasProgression(): boolean {
    return this._progression !== null;
  }

  get progression(): ProgressionDef {
    if (!this._progression) throw new Error('ContentDB: progression not loaded');
    return this._progression;
  }

  item(id: string): ItemDef {
    return required(this.items.get(id), 'item', id);
  }

  npc(id: string): NpcDef {
    return required(this.npcs.get(id), 'npc', id);
  }

  chest(id: string): ChestDef {
    return required(this.chests.get(id), 'chest', id);
  }

  dialogue(id: string): DialogueDef {
    return required(this.dialogues.get(id), 'dialogue', id);
  }

  quest(id: string): QuestDef {
    return required(this.quests.get(id), 'quest', id);
  }

  shop(id: string): ShopDef {
    return required(this.shops.get(id), 'shop', id);
  }

  loot(id: string): LootDef {
    return required(this.loots.get(id), 'loot', id);
  }

  region(id: string): RegionDef {
    return required(this.regions.get(id), 'region', id);
  }

  waypoint(id: string): WaypointDef {
    return required(this.waypoints.get(id), 'waypoint', id);
  }

  lever(id: string): LeverDef {
    return required(this.levers.get(id), 'lever', id);
  }

  pickup(id: string): PickupDef {
    return required(this.pickups.get(id), 'pickup', id);
  }

  /** Where waypoint `id` stands. */
  waypointPlace(id: string): WaypointPlace {
    return required(this.waypointPlaces.get(id), 'waypoint place', id);
  }
}


/** A waypoint's room and feet position. */
export class WaypointPlace {
  constructor(
    readonly room: string,
    readonly x: number,
    readonly y: number,
  ) {}
}

/** Every waypoint is placed exactly once; fills `waypointPlaces`. */
function findWaypoints(db: ContentDB, p: string[]): void {
  for (const r of db.rooms.values()) {
    const h = r.rows.length;
    for (const letter of Object.keys(r.objects ?? {})) {
      const id = r.objects![letter];
      if (!db.waypoints.has(id)) continue;
      for (let row = 0; row < h; row++) {
        const col = r.rows[row].indexOf(letter);
        if (col < 0) continue;
        if (db.waypointPlaces.has(id)) p.push(`waypoint ${id}: placed more than once`);
        else db.waypointPlaces.set(id, new WaypointPlace(r.id, col + 0.5, h - 1 - row));
      }
    }
  }
  for (const id of db.waypoints.keys()) if (!db.waypointPlaces.has(id)) p.push(`waypoint ${id}: not placed in any room`);
}

export function findMove(moves: MoveDef[], id: string): MoveDef | null {
  for (const m of moves) if (m.id === id) return m;
  return null;
}

/** '*' matches any reactive element (never physical / gale itself). */
function matches(pattern: string, element: string): boolean {
  return pattern === '*' ? element !== '' && element !== 'gale' && element !== 'stone' : pattern === element;
}

/** Talent trees: unique ids, known effect stats, requirements inside the tree and above the node (no cycles). */
function checkTalents(c: CharacterDef, owner: string, p: string[]): void {
  const tree = c.talents ?? [];
  for (let i = 0; i < tree.length; i++) {
    const t = tree[i];
    const where = `${owner}: talent '${t.id}'`;
    for (let k = 0; k < i; k++) if (tree[k].id === t.id) p.push(`${where} is defined twice`);
    if (!(t.cost > 0)) p.push(`${where}: cost must be > 0`);
    if (t.effects.length === 0) p.push(`${where}: no effects`);
    for (const e of t.effects) if (TALENT_STATS.indexOf(e.stat) < 0) p.push(`${where}: unknown stat '${e.stat}'`);
    for (const r of t.requires ?? []) {
      const req = tree.find((x) => x.id === r);
      if (!req) p.push(`${where}: requires unknown talent '${r}'`);
      else if (req.row >= t.row) p.push(`${where}: requires '${r}', which must sit on an earlier row`);
    }
  }
}

function checkElement(el: string | null | undefined, owner: string, p: string[], db: ContentDB): void {
  if (!el || el === 'stone' || el === 'gale') return;
  if (db.hasReactions && !db.isAuraElement(el)) p.push(`${owner}: unknown element '${el}'`);
}

function checkMoveRefs(moves: MoveDef[], owner: string, p: string[], db: ContentDB): void {
  for (const m of moves) {
    checkElement(m.element, `${owner}: move ${m.id}`, p, db);
    for (const s of m.spawns ?? []) {
      if (!db.projectiles.has(s.projectile)) p.push(`${owner}: move ${m.id} spawns unknown projectile '${s.projectile}'`);
      if (s.frame < 0 || s.frame >= m.frames) p.push(`${owner}: move ${m.id} spawn frame ${s.frame} outside 0..${m.frames - 1}`);
    }
    if (m.blink && (m.blink.frame < 0 || m.blink.frame >= m.frames)) p.push(`${owner}: move ${m.id} blink frame outside the move`);
    if (m.next && !findMove(moves, m.next)) p.push(`${owner}: move ${m.id}.next '${m.next}' is not a move`);
    if (m.cancelFrom > m.frames) p.push(`${owner}: move ${m.id}.cancelFrom > frames`);
    for (const h of m.hitboxes) if (h.from > h.to || h.to >= m.frames) p.push(`${owner}: move ${m.id} hitbox ticks ${h.from}..${h.to} outside 0..${m.frames - 1}`);
  }
}

function required<T>(v: T | undefined, kind: string, id: string): T {
  if (v === undefined) throw new Error(`ContentDB: no ${kind} '${id}'`);
  return v;
}

/** Spawns map to enemies; every exit digit in the rows has a target whose room has the same digit. */
function checkRoom(r: RoomDef, db: ContentDB, p: string[]): void {
  const where = `room ${r.id}`;
  for (const letter of Object.keys(r.spawns)) {
    if (letter < 'a' || letter > 'z') p.push(`${where}: spawn key '${letter}' must be a lowercase letter`);
    if (!db.enemies.has(r.spawns[letter])) p.push(`${where}: spawn '${letter}' → unknown enemy '${r.spawns[letter]}'`);
  }
  const text = r.rows.join('\n');
  if (db.regions.size > 0 && !db.regions.has(r.region)) p.push(`${where}: unknown region '${r.region}'`);
  if (r.map && r.map.length !== 2) p.push(`${where}: map must be [x, y]`);
  for (const key of Object.keys(r.gates ?? {})) {
    if (key.length !== 1 || /[A-Za-z0-9#=^~!_@.PRG ]/.test(key)) p.push(`${where}: gate key '${key}' must be one punctuation character not used by the grammar`);
    if (!text.includes(key)) p.push(`${where}: gate '${key}' isn't placed in the rows`);
    checkConditions(r.gates![key].if, `${where} gate ${key}`, p, db, true);
    if (r.gates![key].if.some((c) => c.type === 'plates') && !text.includes('_')) p.push(`${where}: gate '${key}' needs plates but the room has none`);
  }
  for (let d = 1; d <= 9; d++) {
    const digit = String(d);
    const used = text.includes(digit);
    const exit = r.exits[digit];
    if (used && !exit) p.push(`${where}: exit '${digit}' has no entry in exits`);
    if (!exit) continue;
    if (!used) p.push(`${where}: exits.${digit} isn't placed in the rows`);
    const target = db.rooms.get(exit.room);
    if (!target) p.push(`${where}: exit ${digit} → unknown room '${exit.room}'`);
    else if (!target.rows.join('\n').includes(exit.exit)) p.push(`${where}: exit ${digit} → room ${exit.room} has no exit '${exit.exit}'`);
  }
  for (const prop of r.props ?? []) {
    if (!prop.key) p.push(`${where}: a prop has no key`);
    const line = r.rows[prop.row];
    if (line === undefined || prop.col < 0 || prop.col >= line.length) p.push(`${where}: prop '${prop.key}' at (${prop.col}, ${prop.row}) is outside the rows`);
  }
  const width = r.rows.length > 0 ? r.rows[0].length : 0;
  for (const h of r.hints ?? []) {
    if (!h.id || !h.text) p.push(`${where}: a hint needs an id and a text`);
    if (db._hintIds.indexOf(h.id) >= 0) p.push(`${where}: hint id '${h.id}' is used twice`);
    db._hintIds.push(h.id);
    if (h.x.length !== 2 || h.x[0] < 0 || h.x[1] < h.x[0] || h.x[1] >= width) p.push(`${where}: hint '${h.id}' needs x = [from, to] columns inside the room`);
    for (let i = h.text.indexOf('{'); i >= 0; i = h.text.indexOf('{', i + 1)) {
      const end = h.text.indexOf('}', i);
      const name = end > i ? h.text.substring(i + 1, end) : '';
      if (HINT_ACTIONS.indexOf(name) < 0) p.push(`${where}: hint '${h.id}' names an unknown input '{${name}}'`);
    }
  }
}

const CONDITIONS = ['questActive', 'questDone', 'questStep', 'item', 'var', 'flag', 'gold', 'level'];
const ACTIONS = ['give', 'take', 'gold', 'exp', 'setVar', 'addVar', 'setFlag', 'startQuest', 'shop', 'heal', 'recruit'];
const OBJECTIVES = ['talk', 'kill', 'collect', 'enter', 'interact'];
const CATEGORIES = ['weapon', 'material', 'consumable', 'quest'];

function checkItem(id: string | null | undefined, where: string, p: string[], db: ContentDB): void {
  if (!id || !db.items.has(id)) p.push(`${where}: unknown item '${id ?? ''}'`);
}

function checkConditions(list: ConditionDef[] | undefined, where: string, p: string[], db: ContentDB, gate = false): void {
  for (const c of list ?? []) {
    if (gate && c.type === 'plates') continue;
    if (!CONDITIONS.includes(c.type)) p.push(`${where}: unknown condition '${c.type}'`);
    else if (c.type === 'questActive' || c.type === 'questDone' || c.type === 'questStep') {
      if (!c.id || !db.quests.has(c.id)) p.push(`${where}: condition ${c.type} → unknown quest '${c.id ?? ''}'`);
    } else if (c.type === 'item') checkItem(c.id, `${where}: condition item`, p, db);
    else if ((c.type === 'var' || c.type === 'flag') && !c.id) p.push(`${where}: condition ${c.type} needs an id`);
  }
}

function checkActions(list: ActionDef[] | undefined, where: string, p: string[], db: ContentDB): void {
  for (const a of list ?? []) {
    if (!ACTIONS.includes(a.type)) p.push(`${where}: unknown action '${a.type}'`);
    else if (a.type === 'give' || a.type === 'take') checkItem(a.id, `${where}: action ${a.type}`, p, db);
    else if (a.type === 'startQuest' && (!a.id || !db.quests.has(a.id))) p.push(`${where}: startQuest → unknown quest '${a.id ?? ''}'`);
    else if (a.type === 'recruit' && (!a.id || !db.characters.has(a.id))) p.push(`${where}: recruit → unknown character '${a.id ?? ''}'`);
    else if (a.type === 'shop' && (!a.id || !db.shops.has(a.id))) p.push(`${where}: shop → unknown shop '${a.id ?? ''}'`);
    else if ((a.type === 'setVar' || a.type === 'addVar' || a.type === 'setFlag') && !a.id) p.push(`${where}: ${a.type} needs an id`);
  }
}

/** Items, loot, progression, NPCs, chests, dialogues, quests, shops and the RPG parts of rooms. */
function checkRpg(db: ContentDB, p: string[]): void {
  for (const it of db.items.values()) {
    const where = `item ${it.id}`;
    if (!CATEGORIES.includes(it.category)) p.push(`${where}: unknown category '${it.category}'`);
    if ((it.category === 'weapon') !== (it.weapon !== undefined)) p.push(`${where}: weapons (and only them) have a 'weapon' block`);
    if (it.category === 'consumable' && !it.consumable) p.push(`${where}: a consumable needs a 'consumable' block`);
  }
  for (const l of db.loots.values()) {
    if (l.gold.length !== 2 || l.gold[0] > l.gold[1]) p.push(`loot ${l.id}: gold must be [min, max]`);
    for (const r of l.rolls) checkItem(r.item, `loot ${l.id}`, p, db);
  }
  const pr = db.hasProgression ? db.progression : null;
  if (pr) {
    let last = 0;
    for (const a of pr.ascensions) {
      if (a.level <= last || a.level >= pr.maxLevel) p.push(`progression: ascension levels must increase and stay below maxLevel`);
      last = a.level;
      for (const c of a.items) checkItem(c.item, `progression: ascension ${a.level}`, p, db);
    }
    const u = pr.weaponUpgrade;
    if (u) {
      if (u.maxLevel.length === 0) p.push('progression: weaponUpgrade.maxLevel is empty');
      let top = 0;
      for (const b of u.bands) {
        if (b.upTo <= top) p.push('progression: weaponUpgrade bands must have increasing upTo');
        top = b.upTo;
        for (const c of b.items) checkItem(c.item, `progression: weaponUpgrade band ${b.upTo}`, p, db);
      }
      for (const m of u.maxLevel) if (m > top) p.push(`progression: weapon level ${m} has no upgrade band (bands end at ${top})`);
    }
  }
  for (const n of db.npcs.values()) {
    if (n.dialogues.length === 0) p.push(`npc ${n.id}: no dialogue`);
    for (const d of n.dialogues) {
      if (!db.dialogues.has(d.dialogue)) p.push(`npc ${n.id}: unknown dialogue '${d.dialogue}'`);
      checkConditions(d.if, `npc ${n.id}`, p, db);
    }
  }
  for (const c of db.chests.values()) {
    checkConditions(c.if, `chest ${c.id}`, p, db);
    checkActions(c.actions, `chest ${c.id}`, p, db);
  }
  for (const d of db.dialogues.values()) {
    const where = `dialogue ${d.id}`;
    const ids = new Set(d.nodes.map((n) => n.id));
    if (ids.size !== d.nodes.length) p.push(`${where}: duplicate node ids`);
    if (d.nodes.length === 0) p.push(`${where}: no nodes`);
    const ref = (next: string, from: string): void => {
      if (next && !ids.has(next)) p.push(`${where}: ${from} → unknown node '${next}'`);
    };
    for (const n of d.nodes) {
      ref(n.next, n.id);
      for (const c of n.choices ?? []) {
        ref(c.next, `${n.id} choice`);
        checkConditions(c.if, `${where} ${n.id}`, p, db);
      }
      for (const b of n.branches ?? []) {
        ref(b.next, `${n.id} branch`);
        checkConditions(b.if, `${where} ${n.id}`, p, db);
      }
      checkActions(n.actions, `${where} ${n.id}`, p, db);
      if (!n.text && n.choices?.length) p.push(`${where}: ${n.id} has choices but no text`);
    }
  }
  for (const q of db.quests.values()) {
    const where = `quest ${q.id}`;
    if (q.steps.length === 0) p.push(`${where}: no steps`);
    if (q.next && !db.quests.has(q.next)) p.push(`${where}: next → unknown quest '${q.next}'`);
    checkActions(q.rewards, where, p, db);
    q.steps.forEach((s, i) => {
      const o = s.objective;
      const at = `${where} step ${i}`;
      checkActions(s.onComplete, at, p, db);
      if (!OBJECTIVES.includes(o.type)) p.push(`${at}: unknown objective '${o.type}'`);
      if (o.count < 1) p.push(`${at}: count must be >= 1`);
      if (o.targets.length === 0) p.push(`${at}: no targets`);
      for (const t of o.targets) if (!objectiveTargetKnown(db, o.type, t)) p.push(`${at}: unknown ${o.type} target '${t}'`);
    });
  }
  for (const s of db.shops.values()) for (const it of s.stock) checkItem(it.item, `shop ${s.id}`, p, db);
  for (const pk of db.pickups.values()) {
    checkActions(pk.actions, `pickup ${pk.id}`, p, db);
    if (pk.respawn < 0) p.push(`pickup ${pk.id}: respawn must be >= 0`);
  }
  for (const l of db.levers.values()) if (!l.var) p.push(`lever ${l.id}: needs a var`);
  const rules = db.rules;
  if (rules.seedItem && !db.items.has(rules.seedItem)) p.push(`rules: seedItem '${rules.seedItem}' doesn't exist`);
  for (const r of db.rooms.values()) {
    const where = `room ${r.id}`;
    const text = r.rows.join('\n');
    for (const letter of Object.keys(r.objects ?? {})) {
      const id = r.objects![letter];
      if (letter.length !== 1 || letter < 'A' || letter > 'Z' || 'PRG'.includes(letter)) p.push(`${where}: object key '${letter}' must be an uppercase letter other than P / R / G`);
      if (!db.objectKind(id)) p.push(`${where}: object '${letter}' → no npc / chest / waypoint / lever / pickup '${id}'`);
      if (!text.includes(letter)) p.push(`${where}: object '${letter}' isn't placed in the rows`);
    }
    for (const key of Object.keys(r.exits)) {
      checkConditions(r.exits[key].requires, `${where} exit ${key}`, p, db);
    }
  }
}

/** whether an objective's target exists (types without a table: true); one Map per branch (native maps don't convert) */
function objectiveTargetKnown(db: ContentDB, type: string, id: string): boolean {
  switch (type) {
    case 'talk': return db.npcs.has(id);
    case 'kill': return db.enemies.has(id);
    case 'collect': return db.items.has(id);
    case 'enter': return db.rooms.has(id);
    case 'interact': return db.chests.has(id);
    default: return true;
  }
}
