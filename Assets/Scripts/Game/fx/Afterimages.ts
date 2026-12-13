import { Color, GameObject, MonoBehaviour, SpriteRenderer, Time } from '@pia/core';

class Ghost {
  constructor(
    readonly go: GameObject,
    readonly sprite: SpriteRenderer,
  ) {}
  age = 0;
  readonly color = new Color(1, 1, 1, 1);
}

/**
 * Afterimages of fast moves (dash): copies of a sprite left behind that fade out. Ghosts are pooled sprite objects
 * under this one; nothing is allocated per ghost once the pool is warm.
 */
export class Afterimages extends MonoBehaviour {
  /** Tint of a fresh ghost (alpha = starting opacity). */
  color = new Color(0.55, 0.8, 1, 0.55);
  /** Seconds a ghost takes to fade out. */
  lifetime = 0.28;
  /** Drawn this many sorting orders below the source sprite. */
  orderOffset = -1;
  private readonly _ghosts: Ghost[] = [];

  /** Leaves a ghost of `source` where it is now. */
  spawn(source: SpriteRenderer): void {
    const g = this.take();
    const s = g.sprite;
    const from = source.transform;
    g.go.transform.position = from.position;
    g.go.transform.localScale = from.lossyScale;
    s.sprite = source.sprite;
    s.flipX = source.flipX;
    s.flipY = source.flipY;
    s.sortingLayerID = source.sortingLayerID;
    s.sortingOrder = source.sortingOrder + this.orderOffset;
    s.pixelsPerUnit = source.pixelsPerUnit;
    g.age = 0;
    this.applyAlpha(g);
    g.go.setActive(true);
  }

  update(): void {
    const dt = Time.deltaTime;
    for (const g of this._ghosts) {
      if (!g.go.activeSelf) continue;
      g.age += dt;
      if (g.age >= this.lifetime) g.go.setActive(false);
      else this.applyAlpha(g);
    }
  }

  private applyAlpha(g: Ghost): void {
    const k = 1 - g.age / this.lifetime;
    g.color.set(this.color.r, this.color.g, this.color.b, this.color.a * k * k);
    g.sprite.color = g.color;
  }

  private take(): Ghost {
    for (const g of this._ghosts) if (!g.go.activeSelf) return g;
    const go = new GameObject('Afterimage');
    go.transform.setParent(this.transform, false);
    const sprite = go.addComponent(SpriteRenderer);
    const g = new Ghost(go, sprite);
    this._ghosts.push(g);
    return g;
  }
}
