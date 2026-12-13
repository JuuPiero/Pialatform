/**
 * What happened during a tick, for presentation (VFX, sound, camera shake, HUD numbers) and for the network.
 * One class with a `type` (no union of object types: keeps the Sim inside the pia2cpp subset and makes events
 * trivially serializable).
 */
export type SimEventType =
  | 'spawn' // actor appeared (actor)
  | 'despawn' // actor removed (actor)
  | 'hit' // actor hit target: amount = damage, x / y = contact point, flags = HIT_*
  | 'death' // actor died
  | 'jump' // actor jumped (flags = 1: air jump)
  | 'wallJump'
  | 'land' // actor landed (amount = fall speed)
  | 'dash'
  | 'ledgeGrab'
  | 'attack' // actor started a move (text = move id)
  | 'rest' // a player touched a rest shrine (respawn point set, healed)
  | 'room' // the world entered another room (text = room id)
  | 'levelComplete';

export const HIT_CRIT = 1;
export const HIT_KILL = 2;
export const HIT_BREAK = 4; // poise broken

export class SimEvent {
  constructor(
    public type: SimEventType,
    public actor = 0,
    public target = 0,
    public x = 0,
    public y = 0,
    public amount = 0,
    public flags = 0,
    public text = '',
  ) {}
}

/** Events of the ticks since the last drain. */
export class EventQueue {
  private _list: SimEvent[] = [];

  emit(e: SimEvent): void {
    this._list.push(e);
  }

  /** Takes every queued event (the queue is empty afterwards). */
  drain(): SimEvent[] {
    const out = this._list;
    this._list = [];
    return out;
  }

  get count(): number {
    return this._list.length;
  }
}
