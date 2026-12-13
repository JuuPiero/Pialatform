import { MonoBehaviour, SpriteRenderer, Vector3 } from '@pia/core';
import { CinemachineCore, type CinemachineBrain } from 'com.pia.cinemachine';

/**
 * A background layer that scrolls slower than the world (depth) and repeats sideways forever. Needs a
 * SpriteRenderer in Tiled draw mode (size = a few images wide, enough for the widest view); the layer is placed after Cinemachine has moved the camera every frame, so it
 * never lags a frame behind the view.
 */
export class ParallaxLayer extends MonoBehaviour {
  /** How much the layer follows the camera sideways: 0 = part of the world, 1 = glued to the camera (infinitely far). */
  factor = 0.5;
  /** Same for the vertical axis. */
  factorY = 1;
  /** Vertical offset from the camera (world units). */
  offsetY = 0;
  /** Images side by side in the SpriteRenderer's tiled `size` (its width = copies × one image). */
  copies = 3;

  private _sprite: SpriteRenderer | null = null;
  private readonly _pos = new Vector3();
  private readonly _onCamera = (brain: CinemachineBrain): void => this.place(brain.transform.position);

  awake(): void {
    this._sprite = this.getComponent(SpriteRenderer);
  }

  onEnable(): void {
    CinemachineCore.cameraUpdatedEvent.addListener(this._onCamera);
  }

  onDisable(): void {
    CinemachineCore.cameraUpdatedEvent.removeListener(this._onCamera);
  }

  /** Places the layer for a camera at `cam`. */
  place(cam: Vector3): void {
    // one image = the tiled size / copies (the scene sets the size: reading the sprite's bounds would depend on
    // its texture being loaded)
    const sprite = this._sprite;
    const width = sprite && this.copies > 0 ? (sprite.size.x / this.copies) * Math.abs(this.transform.lossyScale.x) : 0;
    let x = cam.x * this.factor;
    // jump by whole images so a copy is always under the camera
    if (width > 0) x += Math.round((cam.x - x) / width) * width;
    this._pos.set(x, cam.y * this.factorY + this.offsetY, this.transform.position.z);
    this.transform.position = this._pos;
  }
}
