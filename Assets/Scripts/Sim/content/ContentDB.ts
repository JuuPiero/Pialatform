import type { CharacterDef, EnemyDef, MoveDef, ProjectileDef, ReactionDef, ReactionsDef, RoomDef, RulesDef } from './types';
import { SHAPES, checkShape } from './validate';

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
  private _rules: RulesDef | null = null;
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
    const def = json as { id: string };
    const table: Map<string, unknown> | null =
      kind === 'character'
        ? this.characters
        : kind === 'enemy'
          ? this.enemies
          : kind === 'room'
            ? this.rooms
            : kind === 'projectile'
              ? this.projectiles
              : null;
    if (table) {
      if (table.has(def.id)) this._problems.push(`${source}: duplicate ${kind} id '${def.id}'`);
      table.set(def.id, json);
    } else if (kind === 'rules') {
      this._rules = json as RulesDef;
    } else if (kind === 'reactions') {
      this._reactions = json as ReactionsDef;
    }
  }

  /** Cross-checks references between files; throws a ContentError listing every problem. */
  finish(): this {
    const p = this._problems;
    if (!this._rules) p.push('rules: no file of kind "rules"');
    if (!this._reactions) p.push('reactions: no file of kind "reactions"');
    for (const c of this.characters.values()) {
      const owner = `character ${c.id}`;
      checkMoveRefs(c.moves, owner, p, this);
      if (!findMove(c.moves, c.groundCombo)) p.push(`${owner}: groundCombo '${c.groundCombo}' is not a move`);
      for (const key of ['airAttack', 'skill', 'ultimate', 'intro'] as const) {
        if (c[key] && !findMove(c.moves, c[key])) p.push(`${owner}: ${key} '${c[key]}' is not a move`);
      }
      if (c.outro && !this.projectiles.has(c.outro)) p.push(`${owner}: outro '${c.outro}' is not a projectile`);
      if (c.ultimate && c.energyCost <= 0) p.push(`${owner}: energyCost must be > 0`);
    }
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
      if (e.ai.type === 'boss' && !e.phases?.length) p.push(`enemy ${e.id}: ai 'boss' needs phases`);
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
    const rules = this._rules;
    if (rules) {
      if (!this.rooms.has(rules.startRoom)) p.push(`rules: startRoom '${rules.startRoom}' doesn't exist`);
      else if (!this.rooms.get(rules.startRoom)!.rows.some((row) => row.includes('P'))) p.push(`rules: startRoom has no 'P'`);
      if (rules.startParty.length === 0) p.push('rules: startParty is empty');
      for (const id of rules.startParty) if (!this.characters.has(id)) p.push(`rules: startParty '${id}' doesn't exist`);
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
}

export function findMove(moves: MoveDef[], id: string): MoveDef | null {
  for (const m of moves) if (m.id === id) return m;
  return null;
}

/** '*' matches any reactive element (never physical / gale itself). */
function matches(pattern: string, element: string): boolean {
  return pattern === '*' ? element !== '' && element !== 'gale' && element !== 'stone' : pattern === element;
}

function checkElement(el: string | undefined, owner: string, p: string[], db: ContentDB): void {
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
}
