/**
 * Something placed in the current room by a room `objects` letter: an NPC, a chest, a waypoint, a lever or a
 * pickup. Not an Actor: it never moves, fights or collides. Whether it shows depends on each player's profile
 * (chests opened, pickups collected, their conditions): `PartyRpg.objectVisible`.
 */
export class WorldObject {
  constructor(
    /** Unique among actors and objects (views are keyed by it). */
    readonly id: number,
    /** 'npc' / 'chest' / 'waypoint' / 'lever' / 'pickup' */
    readonly kind: string,
    /** Its def id. */
    readonly defId: string,
    readonly x: number,
    readonly y: number,
    /** Identifies this placement across sessions: `<room>@<cx>,<cy>` (pickups are collected per placement). */
    readonly place: string,
  ) {}
}

/**
 * A pushable crate (room '@'): occupies one CELL_CRATE cell of the grid; pushed one cell at a time, falls when
 * nothing holds it. Crates go back to their places whenever the room is entered again.
 */
export class Crate {
  /** Ticks spent unsupported (it drops one cell every `crateFallTicks`). */
  fall = 0;

  constructor(
    /** Unique among actors and objects (views are keyed by it). */
    readonly id: number,
    public cx: number,
    public cy: number,
    /** The cell it covers (restored when it leaves: water, spikes...). */
    public under: number,
  ) {}
}
