import type { CharacterDef, EnemyDef, MoveDef, RoomDef, RulesDef } from './types';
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
  private _rules: RulesDef | null = null;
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
      kind === 'character' ? this.characters : kind === 'enemy' ? this.enemies : kind === 'room' ? this.rooms : null;
    if (table) {
      if (table.has(def.id)) this._problems.push(`${source}: duplicate ${kind} id '${def.id}'`);
      table.set(def.id, json);
    } else if (kind === 'rules') {
      this._rules = json as RulesDef;
    }
  }

  /** Cross-checks references between files; throws a ContentError listing every problem. */
  finish(): this {
    const p = this._problems;
    if (!this._rules) p.push('rules: no file of kind "rules"');
    for (const c of this.characters.values()) {
      checkMoveRefs(c.moves, `character ${c.id}`, p);
      if (!findMove(c.moves, c.groundCombo)) p.push(`character ${c.id}: groundCombo '${c.groundCombo}' is not a move`);
      if (c.airAttack && !findMove(c.moves, c.airAttack)) p.push(`character ${c.id}: airAttack '${c.airAttack}' is not a move`);
    }
    for (const e of this.enemies.values()) {
      checkMoveRefs(e.moves, `enemy ${e.id}`, p);
      if (e.ai.attackMove && !findMove(e.moves, e.ai.attackMove)) p.push(`enemy ${e.id}: ai.attackMove '${e.ai.attackMove}' is not a move`);
    }
    for (const r of this.rooms.values()) checkRoom(r, this, p);
    const rules = this._rules;
    if (rules) {
      if (!this.rooms.has(rules.startRoom)) p.push(`rules: startRoom '${rules.startRoom}' doesn't exist`);
      else if (!this.rooms.get(rules.startRoom)!.rows.some((row) => row.includes('P'))) p.push(`rules: startRoom has no 'P'`);
      if (!this.characters.has(rules.startCharacter)) p.push(`rules: startCharacter '${rules.startCharacter}' doesn't exist`);
    }
    if (p.length) throw new ContentError(p);
    return this;
  }

  get rules(): RulesDef {
    if (!this._rules) throw new Error('ContentDB: rules not loaded');
    return this._rules;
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

function checkMoveRefs(moves: MoveDef[], owner: string, p: string[]): void {
  for (const m of moves) {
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
