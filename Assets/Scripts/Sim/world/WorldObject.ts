/**
 * An NPC or a chest of the current room (room `objects`). Not an Actor: it never moves, fights or collides. Whether
 * a chest shows depends on each player's profile (opened, its conditions): `PartyRpg.objectVisible`.
 */
export class WorldObject {
  constructor(
    /** Unique among actors and objects (views are keyed by it). */
    readonly id: number,
    /** 'npc' / 'chest' */
    readonly kind: string,
    /** Npc / chest def id. */
    readonly defId: string,
    readonly x: number,
    readonly y: number,
  ) {}
}
