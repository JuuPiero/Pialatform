import type { ConditionDef, GateDef, RoomDef } from '../content/types';
import { Box } from '../core/math';
import { CELL_CRATE, CELL_EMPTY, CELL_GATE, CELL_HAZARD, CELL_PLATFORM, CELL_SOLID, CELL_VINE, CELL_WATER, TileGrid } from './TileGrid';

/** A marked cell of a room: a spawn, the shrine, an exit... `x` / `y` = feet position (bottom center of the cell). */
export class Marker {
  constructor(
    /** Enemy id (spawns), exit digit (exits), '' otherwise. */
    public key: string,
    public x: number,
    public y: number,
    /** Exits: the border side it opens on (-1 left, 1 right, 0 top / bottom). */
    public side = 0,
    /** Exits: the vertical border (1 top, -1 bottom, 0 left / right). */
    public vside = 0,
  ) {}

  /** Exits: every cell of the opening (several cells with the same digit). */
  readonly area = new Box();
}

/**
 * A gate of the room: its cells are CELL_GATE while closed, CELL_EMPTY while open. Conditions are split once: the
 * room-local `plates` test (the World answers it) and the profile tests (any party may satisfy them).
 */
export class Gate {
  /** Cell coordinates, x / y pairs. */
  readonly cells: number[] = [];
  open = false;
  readonly needsPlates: boolean;
  readonly profileConds: ConditionDef[];
  /** Bounds of the cells (presentation, events). */
  readonly area = new Box();

  constructor(
    readonly key: string,
    readonly def: GateDef,
  ) {
    let plates = false;
    const rest: ConditionDef[] = [];
    for (const c of def.if) {
      if (c.type === 'plates') plates = true;
      else rest.push(c);
    }
    this.needsPlates = plates;
    this.profileConds = rest;
  }
}

/** A room parsed from its text rows: the collision grid and its markers. */
export class Room {
  readonly grid: TileGrid;
  readonly start: Marker | null = null;
  readonly shrine: Marker | null = null;
  readonly enemies: Marker[] = [];
  readonly exits: Marker[] = [];
  /** NPCs, chests, waypoints, levers, pickups (key = their id). */
  readonly objects: Marker[] = [];
  /** Pressure plates: the cell a plate lies in (x / y = feet position, like every marker). */
  readonly plates: Marker[] = [];
  /** Crates where the room starts them (the World tracks where they go). */
  readonly crates: Marker[] = [];
  readonly gates: Gate[] = [];
  /** Touching it completes the region (empty box when there is none). */
  readonly goal = new Box();

  constructor(readonly def: RoomDef) {
    const rows = def.rows;
    const h = rows.length;
    let w = 0;
    for (const r of rows) w = Math.max(w, r.length);
    this.grid = new TileGrid(w, h);
    for (let row = 0; row < h; row++) {
      const cy = h - 1 - row;
      const text = rows[row];
      for (let cx = 0; cx < text.length; cx++) {
        const ch = text.charAt(cx);
        const gateDef = def.gates?.[ch];
        this.grid.set(cx, cy, gateDef ? CELL_GATE : cellOf(ch));
        const m = new Marker('', cx + 0.5, cy);
        if (gateDef) this.addGateCell(ch, gateDef, cx, cy);
        else if (ch === '_') this.plates.push(m);
        else if (ch === '@') this.crates.push(m);
        else if (ch === 'P') this.start = m;
        else if (ch === 'R') this.shrine = m;
        else if (ch === 'G') this.goal.set(cx, cy, 1, 2);
        else if (ch >= '1' && ch <= '9') this.addExitCell(ch, cx, cy, row, w, h);
        else if (ch >= 'A' && ch <= 'Z' && def.objects?.[ch] !== undefined) {
          m.key = def.objects[ch];
          this.objects.push(m);
        } else if (ch >= 'a' && ch <= 'z' && def.spawns[ch] !== undefined) {
          m.key = def.spawns[ch];
          this.enemies.push(m);
        }
      }
    }
  }

  private addGateCell(key: string, def: GateDef, cx: number, cy: number): void {
    let g: Gate | null = null;
    for (const x of this.gates) if (x.key === key) g = x;
    if (!g) {
      g = new Gate(key, def);
      g.area.set(cx, cy, 1, 1);
      this.gates.push(g);
    }
    g.cells.push(cx, cy);
    const a = g.area;
    const x0 = Math.min(a.x, cx), y0 = Math.min(a.y, cy);
    a.set(x0, y0, Math.max(a.x + a.w, cx + 1) - x0, Math.max(a.y + a.h, cy + 1) - y0);
  }

  get id(): string {
    return this.def.id;
  }

  get width(): number {
    return this.grid.width;
  }

  get height(): number {
    return this.grid.height;
  }

  /** Exit cells with the same digit form one opening; its marker is the lowest, leftmost cell (feet level). */
  private addExitCell(key: string, cx: number, cy: number, row: number, w: number, h: number): void {
    let m = this.exit(key);
    if (!m) {
      m = new Marker(key, cx + 0.5, cy, cx === 0 ? -1 : cx === w - 1 ? 1 : 0, row === 0 ? 1 : row === h - 1 ? -1 : 0);
      m.area.set(cx, cy, 1, 1);
      this.exits.push(m);
      return;
    }
    const a = m.area;
    const x0 = Math.min(a.x, cx), y0 = Math.min(a.y, cy);
    a.set(x0, y0, Math.max(a.x + a.w, cx + 1) - x0, Math.max(a.y + a.h, cy + 1) - y0);
    if (cy < m.y) m.y = cy;
    if (m.vside !== 0) m.x = a.x + a.w * 0.5;
  }

  exit(key: string): Marker | null {
    for (const e of this.exits) if (e.key === key) return e;
    return null;
  }

  /** The exit whose cell the box overlaps, or null. */
  exitAt(x0: number, y0: number, x1: number, y1: number): Marker | null {
    for (const e of this.exits) {
      const a = e.area;
      if (x0 < a.x + a.w && a.x < x1 && y0 < a.y + a.h && a.y < y1) return e;
    }
    return null;
  }
}

function cellOf(ch: string): number {
  if (ch === '#') return CELL_SOLID;
  if (ch === '=') return CELL_PLATFORM;
  if (ch === '^') return CELL_HAZARD;
  if (ch === '~') return CELL_WATER;
  if (ch === '!') return CELL_VINE;
  if (ch === '@') return CELL_CRATE;
  return CELL_EMPTY;
}
