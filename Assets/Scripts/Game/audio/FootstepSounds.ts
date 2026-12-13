import { Camera, MonoBehaviour, field } from '@pia/core';
import { AudioDirector } from './AudioDirector';

/**
 * Footsteps from animation events: the walk / run clips call `onFootstep` on their frames where a foot lands
 * (Tools~/import-prototype.mjs CLIP_EVENTS; ActorView fires the events its sampled time crosses). Plays the cue
 * `key` of the AudioDirector, quieter with distance from the camera and silent beyond `audibleDistance`.
 */
export class FootstepSounds extends MonoBehaviour {
  /** AudioDirector cue key. */
  key = 'footstep.player';
  @field({ range: [0, 1] }) volume = 1;
  /** Steps farther than this from the camera (units) aren't heard; 0 = always full volume (the player). */
  audibleDistance = 14;

  onFootstep(): void {
    const director = AudioDirector.current;
    if (!director) return;
    let gain = this.volume;
    const cam = this.audibleDistance > 0 ? Camera.main : null;
    if (cam) {
      const p = this.transform.position;
      const c = cam.transform.position;
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (d >= this.audibleDistance) return;
      const k = 1 - d / this.audibleDistance;
      gain *= k * k;
    }
    if (gain > 0.01) director.playKey(this.key, gain);
  }
}
