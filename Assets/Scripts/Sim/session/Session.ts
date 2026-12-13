import type { Party } from '../actors/Party';
import type { ContentDB } from '../content/ContentDB';
import type { SimEvent } from '../core/events';
import type { Command } from '../rpg/Command';
import type { World } from '../world/World';

/**
 * How the game talks to a running simulation, offline or online. The presentation only uses this interface:
 *   - `setInput(slot, buttons)` with the held buttons of a local player, every frame;
 *   - `advance(dt)` with the frame time (the session runs as many fixed ticks as needed);
 *   - reads `world` (the authoritative state offline, the predicted / interpolated state online);
 *   - `drainEvents()` for what happened since the last frame;
 *   - `command(slot, c)` for dialogue / inventory / shop requests (rpg/Command.ts).
 * LocalSession runs the Sim in-process; RemoteSession (phase 5) will talk to the server through the same calls.
 */
export interface Session {
  readonly content: ContentDB;
  readonly world: World;
  /** Actor id of each local player slot (0 when the slot has no actor). */
  playerId(slot: number): number;
  /** The party of a local player slot. */
  party(slot: number): Party | null;
  setInput(slot: number, buttons: number): void;
  command(slot: number, c: Command): void;
  /** Runs the fixed ticks that fit in `dt` seconds; returns how many ran. */
  advance(dt: number): number;
  /** Fraction (0..1) of the next tick already elapsed, for interpolating views. */
  readonly alpha: number;
  drainEvents(): SimEvent[];
}
