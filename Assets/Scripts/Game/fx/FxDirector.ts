import { MonoBehaviour } from '@pia/core';
import { HIT_CRIT, HIT_KILL, type SimEvent } from '../../Sim/core/events';
import type { GameRoot } from '../GameRoot';

/**
 * Turns Sim events into feedback: hit flash, camera shake (stronger on crits / kills / the player being hit).
 * Every effect of the game hangs off here, so presentation can grow (particles, sounds, numbers, lights) without
 * touching gameplay.
 */
export class FxDirector extends MonoBehaviour {
  /** Shake per landed hit / when the player is hit / on a kill. */
  hitShake = 0.25;
  hurtShake = 0.6;
  killShake = 0.5;

  play(events: SimEvent[], root: GameRoot): void {
    const playerId = root.localPlayer?.id ?? -1;
    for (const e of events) {
      if (e.type === 'hit') {
        root.viewOf(e.target)?.flash();
        let shake = e.target === playerId ? this.hurtShake : this.hitShake;
        if (e.flags & HIT_KILL) shake = Math.max(shake, this.killShake);
        if (e.flags & HIT_CRIT) shake *= 1.5;
        root.cameraRig?.shake(shake);
      }
    }
  }
}
