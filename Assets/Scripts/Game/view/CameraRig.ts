import { MonoBehaviour, PolygonCollider2D, Vector2, Vector3, field, type Transform } from '@pia/core';
import { CinemachineCamera, CinemachineImpulseSource } from 'com.pia.cinemachine';

/**
 * Glue between the game and the Cinemachine setup in the scene: the virtual camera follows the player's view,
 * its Confiner2D keeps the view inside the current room (`bounds`, resized per room), impulses shake it.
 */
export class CameraRig extends MonoBehaviour {
  @field(CinemachineCamera) vcam: CinemachineCamera | null = null;
  @field(PolygonCollider2D) bounds: PolygonCollider2D | null = null;
  @field(CinemachineImpulseSource) impulse: CinemachineImpulseSource | null = null;
  /** Settings ▸ Screen shake (0 = off). */
  shakeScale = 1;

  follow(target: Transform | null): void {
    if (this.vcam) this.vcam.follow = target;
  }

  /** Confines the view to a room of w × h tiles (origin at the room's bottom-left) and snaps the camera there. */
  setRoom(w: number, h: number): void {
    if (this.bounds) this.bounds.points = [new Vector2(0, 0), new Vector2(w, 0), new Vector2(w, h), new Vector2(0, h)];
    const vcam = this.vcam;
    if (vcam?.follow) {
      const p = vcam.follow.position;
      vcam.forceCameraPosition(new Vector3(p.x, p.y, vcam.transform.position.z), vcam.transform.rotation);
      vcam.previousStateIsValid = false;
    }
  }

  /** Camera shake; `force` 1 = the impulse source's default strength. */
  shake(force: number): void {
    if (this.shakeScale > 0) this.impulse?.generateImpulse(force * this.shakeScale);
  }
}
