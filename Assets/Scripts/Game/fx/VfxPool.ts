import { Color, GameObject, MonoBehaviour, Vector3, field, instantiate, serializable } from '@pia/core';
import { OneShotVfx } from './OneShotVfx';

/** A one-shot effect by key: a prefab with an Animator (first clip) + OneShotVfx. */
@serializable
export class VfxBinding {
  key = '';
  @field('gameObject') prefab: GameObject | null = null;
}

/**
 * Pooled one-shot sprite effects (reaction bursts, skill flashes, switch smoke). `play(key, ...)` reuses an idle
 * instance of the key's prefab or makes one; nothing is destroyed.
 */
export class VfxPool extends MonoBehaviour {
  @field({ type: VfxBinding, array: true }) effects: VfxBinding[] = [];

  private readonly _pools = new Map<string, OneShotVfx[]>();
  private readonly _pos = new Vector3();
  private readonly _scale = new Vector3();

  /** Plays effect `key` at (x, y), mirrored when `flip`, scaled, tinted. */
  play(key: string, x: number, y: number, flip = false, scale = 1, color: Color | null = null): void {
    const fx = this.take(key);
    if (!fx) return;
    this._pos.set(x, y, 0);
    fx.transform.position = this._pos;
    this._scale.set(flip ? -scale : scale, scale, 1);
    fx.transform.localScale = this._scale;
    fx.play(color);
  }

  private take(key: string): OneShotVfx | null {
    let pool = this._pools.get(key);
    if (!pool) {
      pool = [];
      this._pools.set(key, pool);
    }
    for (const fx of pool) if (!fx.gameObject.activeSelf) return fx;
    const prefab = this.effects.find((b) => b.key === key)?.prefab;
    if (!prefab) {
      console.warn(`[Lumera] no effect '${key}'`);
      return null;
    }
    const go = instantiate(prefab, this.transform);
    go.name = `${key} ${pool.length}`;
    const fx = go.getComponent(OneShotVfx) ?? go.addComponent(OneShotVfx);
    pool.push(fx);
    return fx;
  }
}
