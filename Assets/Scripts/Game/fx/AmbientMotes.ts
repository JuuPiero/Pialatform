import { Camera, MaterialPropertyBlock, MonoBehaviour, SpriteRenderer, Vector3 } from '@pia/core';
import { CinemachineCore, type CinemachineBrain } from 'com.pia.cinemachine';

/**
 * Keeps a quad drawn by the Lumera/Ambient Motes shader over the camera's view (with a margin) and tells the shader
 * which world rect it covers, so the motes stay put in the world (at the layer's parallax depth) while the quad
 * follows the view. Placed after Cinemachine has moved the camera, like ParallaxLayer.
 */
export class AmbientMotes extends MonoBehaviour {
  /** Extra world units around the view on every side. */
  margin = 1;

  private _sprite: SpriteRenderer | null = null;
  private readonly _block = new MaterialPropertyBlock();
  private readonly _pos = new Vector3();
  private readonly _scale = new Vector3(1, 1, 1);
  /** _View: x, y of the bottom-left corner, width, height. */
  private readonly _rect = [0, 0, 1, 1];
  private readonly _onCamera = (brain: CinemachineBrain): void => this.place(brain.transform.position, brain.getComponent(Camera));

  awake(): void {
    this._sprite = this.getComponent(SpriteRenderer);
  }

  onEnable(): void {
    CinemachineCore.cameraUpdatedEvent.addListener(this._onCamera);
  }

  onDisable(): void {
    CinemachineCore.cameraUpdatedEvent.removeListener(this._onCamera);
  }

  /** Covers the view of `camera` at `cam`. The quad sprite is 1 unit wide, pivot in its centre. */
  place(cam: Vector3, camera: Camera | null): void {
    const sr = this._sprite;
    if (!sr || !camera) return;
    const h = camera.orthographicSize * 2 + this.margin * 2;
    const w = camera.orthographicSize * 2 * camera.aspect + this.margin * 2;
    this._pos.set(cam.x, cam.y, this.transform.position.z);
    this.transform.position = this._pos;
    this._scale.set(w, h, 1);
    this.transform.localScale = this._scale;
    const r = this._rect;
    r[0] = cam.x - w / 2;
    r[1] = cam.y - h / 2;
    r[2] = w;
    r[3] = h;
    this._block.setVector('_View', r);
    sr.setPropertyBlock(this._block);
  }
}
