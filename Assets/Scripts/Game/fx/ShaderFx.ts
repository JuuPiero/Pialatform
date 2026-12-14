import { Color, GameObject, Material, MaterialPropertyBlock, MonoBehaviour, Sprite, SpriteRenderer, Time, Vector3, field } from '@pia/core';

/** Effects drawn by the Lumera/World Fx shader (its `_Mode`). */
export enum FxShape {
  Splash = 0,
  Pillar = 1,
  Shockwave = 2,
  Sparkle = 3,
  /** A melee swing (crescent swept top → bottom; negative width = facing left). */
  Slash = 4,
  /** A hit: flash, ring, rays. */
  Impact = 5,
  /** A defeated enemy: collapsing core + rising wisps. */
  Soul = 6,
  /** An ultimate: expanding double ring. */
  Nova = 7,
  /** An attack wind-up: a four-point flare (enemy telegraphs). */
  Glint = 8,
  /** A blocked hit: a curved ward plate on the +x side (negative width = facing left). */
  Ward = 9,
  /** A parry: crossing blades of light, a hard ring, sparks. */
  Clash = 10,
  /** Charging: motes drawn into the centre, a ring tightening. */
  Gather = 11,
}

/** One playing quad. */
class FxQuad {
  readonly block = new MaterialPropertyBlock();
  t = 0;
  life = 1;
  constructor(
    readonly go: GameObject,
    readonly sr: SpriteRenderer,
  ) {}
}

/**
 * Procedural one-shot effects with no sprite art: a quad drawn by the Lumera/World Fx shader, which paints the whole
 * effect (ripples and droplets, a light pillar, a shockwave, a sparkle burst) from `_Progress`. Each play takes a
 * pooled quad, sizes it, and drives its property block until the effect's life is over.
 */
export class ShaderFx extends MonoBehaviour {
  /** A white quad sprite (its uv is the shader's canvas). */
  @field(Sprite) quad: Sprite | null = null;
  @field(Material) material: Material | null = null;
  sortingOrder = 30;

  private readonly _free: FxQuad[] = [];
  private readonly _live: FxQuad[] = [];
  private readonly _v = new Vector3();
  private _seed = 0;

  /**
   * Plays `shape` centred on (x, y), `w` × `h` units, over `seconds`, in `color`.
   * Splash: the water surface is 22 % up from the quad's bottom; Pillar / Shockwave stand on the quad's bottom edge.
   */
  play(shape: FxShape, x: number, y: number, w: number, h: number, seconds: number, color: Color): void {
    const q = this.take();
    if (!q) return;
    q.t = 0;
    q.life = Math.max(0.05, seconds);
    this._v.set(x, y, 0);
    q.go.transform.position = this._v;
    this._v.set(w, h, 1);
    q.go.transform.localScale = this._v;
    this._seed = (this._seed + 1) % 97;
    q.block.setFloat('_Mode', shape);
    q.block.setFloat('_Seed', this._seed);
    q.block.setFloat('_Progress', 0);
    q.block.setColor('_Core', color);
    q.sr.setPropertyBlock(q.block);
    q.go.setActive(true);
  }

  update(): void {
    const dt = Time.deltaTime;
    const live = this._live;
    for (let i = live.length - 1; i >= 0; i--) {
      const q = live[i];
      q.t += dt;
      const p = q.t / q.life;
      if (p >= 1) {
        q.go.setActive(false);
        live[i] = live[live.length - 1];
        live.pop();
        this._free.push(q);
        continue;
      }
      q.block.setFloat('_Progress', p);
      q.sr.setPropertyBlock(q.block);
    }
  }

  private take(): FxQuad | null {
    let q = this._free.pop() ?? null;
    if (!q) {
      if (!this.quad) return null;
      const go = new GameObject('Fx');
      go.transform.setParent(this.transform, false);
      const sr = go.addComponent(SpriteRenderer);
      sr.sprite = this.quad;
      sr.sortingOrder = this.sortingOrder;
      if (this.material) sr.sharedMaterials = [this.material];
      q = new FxQuad(go, sr);
    }
    this._live.push(q);
    return q;
  }
}
