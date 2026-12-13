import type { PlayerActor } from '../actors/PlayerActor';
import type { ContentDB } from '../content/ContentDB';
import type { SimEvent } from '../core/events';
import { SIM_DT } from '../core/math';
import { World } from '../world/World';
import type { Session } from './Session';

/** At most this many ticks per advance (a long frame / tab switch doesn't freeze the game catching up). */
const MAX_TICKS_PER_ADVANCE = 8;

/** Offline play: the Sim runs in-process, the world here is authoritative. */
export class LocalSession implements Session {
  readonly world: World;
  private readonly _players: PlayerActor[] = [];
  private _acc = 0;

  constructor(
    readonly content: ContentDB,
    seed: number,
    /** Character of each local player slot. */
    characters: string[] = [content.rules.startCharacter],
    roomId = content.rules.startRoom,
  ) {
    this.world = new World(content, seed, roomId);
    for (let i = 0; i < characters.length; i++) this._players.push(this.world.spawnPlayer(characters[i], i));
  }

  playerId(slot: number): number {
    return slot < this._players.length ? this._players[slot].id : 0;
  }

  setInput(slot: number, buttons: number): void {
    if (slot < this._players.length) this._players[slot].buttons = buttons;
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
