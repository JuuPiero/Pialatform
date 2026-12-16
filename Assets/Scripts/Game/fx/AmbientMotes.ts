import { Application, Camera, Color, GameObject, Material, MaterialPropertyBlock, MonoBehaviour, RuntimePlatform, Sprite, SpriteRenderer, Time, Vector3, field } from '@pia/core';
import { CinemachineCore, type CinemachineBrain } from 'com.pia.cinemachine';

/** 0..1 from a cell's integer coordinates, a layer seed and a channel. */
function cellRandom(x: number, y: number, seed: number, channel: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed * 8 + channel, 974634777)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n = n ^ (n >>> 16);
  return (n & 0xffff) / 65536;
}
function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Core radius of the mote sprite (Art/Fx/Mote.png), in art pixels at scale 1. */
const MOTE_RADIUS = 2;

/**
 * Keeps a quad drawn by the Lumera/Ambient Motes shader over the camera's view (with a margin) and tells the shader
 * which world rect it covers, so the motes stay put in the world (at the layer's parallax depth) while the quad
 * follows the view. Placed after Cinemachine has moved the camera, like ParallaxLayer.
 *
 * The PS Vita's GPU can't run that program on every pixel of the screen: there the same motes (cells, wander, life,
 * colors of the layer's material) are small sprites placed by `placeSprites`.
 */
export class AmbientMotes extends MonoBehaviour {
  /** Extra world units around the view on every side. */
  margin = 1;
  /** One mote as a sprite + its additive material (PS Vita). */
  @field(Sprite) mote: Sprite | null = null;
  @field(Material) moteMaterial: Material | null = null;

  private _sprite: SpriteRenderer | null = null;
  private readonly _block = new MaterialPropertyBlock();
  private readonly _pos = new Vector3();
  private readonly _scale = new Vector3(1, 1, 1);
  private readonly _color = new Color(1, 1, 1, 1);
  /** _View: x, y of the bottom-left corner, width, height. */
  private readonly _rect = [0, 0, 1, 1];
  private readonly _pool: SpriteRenderer[] = [];
  private _shown = 0;
  private readonly _onCamera = (brain: CinemachineBrain): void => this.place(brain.transform.position, brain.getComponent(Camera));

  awake(): void {
    this._sprite = this.getComponent(SpriteRenderer);
    if (Application.platform === RuntimePlatform.PSP2 && this._sprite) this._sprite.enabled = false;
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
    if (Application.platform === RuntimePlatform.PSP2) {
      this.placeSprites(cam.x, cam.y, w, h, sr);
      return;
    }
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

  /** The shader's motes as sprites (see AmbientMotes.shader for the numbers): one per cell in view that holds one. */
  private placeSprites(cx: number, cy: number, w: number, h: number, sr: SpriteRenderer): void {
    const m = sr.sharedMaterial;
    if (!m || !this.mote) return;
    const ppu = Math.max(1, m.getFloat('_PixelsPerUnit'));
    const cs = Math.max(0.1, m.getFloat('_CellSize'));
    const density = m.getFloat('_Density');
    const size = m.getFloat('_Size');
    const seed = Math.round(m.getFloat('_Seed'));
    const intensity = m.getFloat('_Intensity');
    const colorA = m.getColor('_ColorA');
    const colorB = m.getColor('_ColorB');
    const t = Time.time;
    // layer space → world: the parallax and the slow upward drift
    const ox = cx * m.getFloat('_Parallax');
    const oy = cy * m.getFloat('_Parallax') + t * 0.12;
    const x0 = Math.floor((cx - w / 2 - ox) / cs);
    const x1 = Math.floor((cx + w / 2 - ox) / cs);
    const y0 = Math.floor((cy - h / 2 - oy) / cs);
    const y1 = Math.floor((cy + h / 2 - oy) / cs);
    let used = 0;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const hx = cellRandom(x, y, seed, 0);
        if (hx > density) continue;
        const hy = cellRandom(x, y, seed, 1);
        const kx = cellRandom(x, y, seed, 2);
        const ky = cellRandom(x, y, seed, 3);
        const turns = t * (0.08 + hy * 0.07) + kx;
        const life = turns - Math.floor(turns);
        const on = smooth(0, 0.15, life) * (1 - smooth(0.55, 0.75, life));
        if (on <= 0) continue;
        const pulse = 0.65 + 0.35 * Math.sin(t * (2 + ky * 3) + hx * 20);
        const px = (x + 0.5 + (kx - 0.5) * 0.4 + Math.sin(t * (0.3 + kx * 0.4) + hy * 6.28) * 0.35) * cs + ox;
        const py = (y + 0.5 + (ky - 0.5) * 0.4 + Math.cos(t * (0.25 + ky * 0.35) + hx * 6.28) * 0.35) * cs + oy;
        const s = this.sprite(used++, sr);
        this._pos.set(Math.round(px * ppu) / ppu, Math.round(py * ppu) / ppu, 0);
        s.transform.position = this._pos;
        const k = (size * (0.7 + ky * 0.6)) / MOTE_RADIUS;
        this._scale.set(k, k, 1);
        s.transform.localScale = this._scale;
        const c = kx >= 0.5 ? colorB : colorA;
        this._color.r = c.r;
        this._color.g = c.g;
        this._color.b = c.b;
        this._color.a = Math.min(1, on * pulse * intensity);
        s.color = this._color;
      }
    }
    for (let i = used; i < this._shown; i++) this._pool[i].enabled = false;
    this._shown = used;
  }

  /** The i-th sprite of the pool, visible. */
  private sprite(i: number, layer: SpriteRenderer): SpriteRenderer {
    if (i < this._pool.length) {
      const s = this._pool[i];
      if (i >= this._shown) s.enabled = true;
      return s;
    }
    const go = new GameObject('Mote');
    go.transform.setParent(this.transform, false);
    const s = go.addComponent(SpriteRenderer);
    s.sprite = this.mote;
    s.sortingLayerID = layer.sortingLayerID;
    s.sortingOrder = layer.sortingOrder;
    if (this.moteMaterial) s.sharedMaterials = [this.moteMaterial];
    this._pool.push(s);
    return s;
  }
}
