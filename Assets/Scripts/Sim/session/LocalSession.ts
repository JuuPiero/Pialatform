import type { Party } from '../actors/Party';
import type { ContentDB } from '../content/ContentDB';
import type { SimEvent } from '../core/events';
import type { Command } from '../rpg/Command';
import { Profile } from '../rpg/Profile';
import { SIM_DT } from '../core/math';
import { World } from '../world/World';
import type { Session } from './Session';

/** At most this many ticks per advance (a long frame / tab switch doesn't freeze the game catching up). */
const MAX_TICKS_PER_ADVANCE = 8;

/** Offline play: the Sim runs in-process, the world here is authoritative. */
export class LocalSession implements Session {
  readonly world: World;
  private readonly _parties: Party[] = [];
  private _acc = 0;

  constructor(
    readonly content: ContentDB,
    seed: number,
    /** Each local player slot: a saved profile, or character ids for a new game with that party. */
    parties: (string[] | Profile)[] = [content.rules.startParty],
    /** Start room (default: the first profile's rest room, else the rules' start room). */
    roomId = '',
  ) {
    const profiles = parties.map((p) => (p instanceof Profile ? p : Profile.newGame(content, p)));
    this.world = new World(content, seed, roomId || profiles[0]?.room || content.rules.startRoom);
    for (let i = 0; i < profiles.length; i++) this._parties.push(this.world.spawnParty(profiles[i], i));
  }

  command(slot: number, c: Command): void {
    this.world.applyCommand(slot, c);
  }

  playerId(slot: number): number {
    return slot < this._parties.length ? this._parties[slot].field.id : 0;
  }

  party(slot: number): Party | null {
    return this._parties[slot] ?? null;
  }

  setInput(slot: number, buttons: number): void {
    if (slot < this._parties.length) this._parties[slot].buttons = buttons;
  }

  advance(dt: number): number {
    this._acc += dt;
    let n = 0;
    while (this._acc >= SIM_DT && n < MAX_TICKS_PER_ADVANCE) {
      this.world.step();
      this._acc -= SIM_DT;
      n++;
    }
    if (n === MAX_TICKS_PER_ADVANCE && this._acc > SIM_DT) this._acc = 0;
    return n;
  }

  get alpha(): number {
    return this._acc / SIM_DT;
  }

  /** Runs exactly one tick (tests, replays). */
  step(): void {
    this.world.step();
  }

  drainEvents(): SimEvent[] {
    return this.world.events.drain();
  }
}
