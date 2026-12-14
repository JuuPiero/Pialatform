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
  | 'levelComplete'
  | 'switch' // a party changed its field character: actor = in, target = out, flags = SWITCH_*
  | 'skill' // actor used its skill (text = move id)
  | 'ultimate' // actor used its ultimate (text = move id)
  | 'aura' // target got an element mark (text = element)
  | 'reaction' // an element hit a marked target: actor = attacker, target, text = reaction id, x / y = where
  | 'perfectDodge' // actor dodged an attack at the last moment (Focus starts)
  | 'poiseBreak' // target's poise broke (stunned, takes more damage)
  | 'blink' // actor teleported: x / y = from
  | 'energyFull' // actor's ultimate is ready
  | 'phase' // boss actor entered a phase: amount = phase index, text = its aura
  | 'parry' // actor parried target's attack (x / y = contact point; flags 1 = a projectile was deflected)
  | 'block' // target (a guarding enemy) blocked actor's hit at x / y
  | 'charge' // actor started charging (flags 0) / reached full charge (flags 1) / let go too early (flags 2)
  // RPG (actor = the party's field character unless noted)
  | 'heal' // actor healed: amount = health restored, text = character id
  | 'loot' // items gained: text = item id, amount = count
  | 'itemLost' // items taken / used: text = item id, amount = count
  | 'gold' // gold changed: amount = delta
  | 'exp' // the party gained experience: amount = per member
  | 'levelUp' // a member levelled up / ascended: text = character id, amount = new level, flags = 1 for an ascension
  | 'quest' // quest progress: text = quest id, amount = step, flags = QUEST_*
  | 'dialogue' // a dialogue opened (flags 1) / moved on (0) / closed (2): text = dialogue id, target = npc object id
  | 'chest' // a chest was opened: target = object id, text = chest id
  | 'shop' // a shop opened: text = shop id
  | 'talent' // a member learned a talent (flags 0: text = talent id) / reset its tree (flags 1: text = character id)
  | 'upgrade' // a weapon was upgraded: target = weapon uid, amount = new level, text = item id
  | 'recruit' // a character joined the roster: text = character id, flags 1 = it also joined the party
  | 'formation' // the party was changed (setParty)
  | 'blocked' // a closed exit was touched: text = message
  // world (phase 4)
  | 'splash' // actor entered (flags 1) / left (0) water
  | 'climb' // actor grabbed a vine
  | 'crate' // crate target moved to the cell at x / y (feet position): flags 0 = pushed, 1 = fell
  | 'plate' // a pressure plate at x / y went down (flags 1) / up (0)
  | 'gate' // gate text opened (flags 1) / closed (0); x = centre of its cells, y = their bottom (the floor)
  | 'lever' // lever object target pulled: amount = its variable's new value, text = lever id
  | 'pickup' // a party collected pickup object target: text = pickup id
  | 'attune' // a waypoint was attuned (first touch): target = object id, text = waypoint id
  | 'travel' // the party travelled to waypoint text
  | 'discover' // a room was entered for the first time by this party: text = room id
  | 'denied'; // a command was refused: text = reason

export const QUEST_START = 1;
export const QUEST_STEP = 2;
export const QUEST_DONE = 4;

export const HIT_CRIT = 1;
export const HIT_KILL = 2;
export const HIT_BREAK = 4; // poise broken
export const HIT_REACTION = 8; // the hit triggered a reaction
export const HIT_FOCUS = 16; // dealt during Focus
export const HIT_RIPOSTE = 32; // the first hit after a parry
export const HIT_FINISH = 64; // a finisher on a broken target
export const HIT_GUARD_BREAK = 128; // broke a guarding enemy's guard

export const SWITCH_RESONANCE = 1; // full Resonance: outro + intro played
export const SWITCH_DEATH = 2; // the previous field character fell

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
  /** Events are dropped while set (a client re-simulating ticks it already showed). */
  muted = false;

  emit(e: SimEvent): void {
    if (this.muted) return;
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
