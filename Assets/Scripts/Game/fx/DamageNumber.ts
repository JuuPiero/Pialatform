import { Color, MonoBehaviour, Time, Vector3 } from '@pia/core';
import { TextMeshPro } from 'com.pia.textmeshpro';

/**
 * A floating damage number: pops in, drifts up and sideways, fades out, then deactivates itself so the
 * FxDirector can reuse it (pooled — hits are frequent).
 */
export class DamageNumber extends MonoBehaviour {
  /** Seconds on screen. */
  lifetime = 0.75;
  /** Rise speed (units / s), slowed down over the lifetime. */
  rise = 2.2;
  /** Scale of a critical hit's number. */
  critScale = 1.45;

  private _text: TextMeshPro | null = null;
  private _t = 0;
  private _vx = 0;
  private _scale = 1;
  private readonly _pos = new Vector3();
  private readonly _size = new Vector3();
  private readonly _color = new Color(1, 1, 1, 1);

  awake(): void {
    this._text = this.getComponent(TextMeshPro);
  }

  /** Shows `amount` at (x, y); `drift` = sideways speed (alternate signs so stacked numbers don't overlap). */
  show(x: number, y: number, amount: number, color: Color, crit: boolean, drift: number): void {
    this.showText(x, y, crit ? `${Math.round(amount)}!` : `${Math.round(amount)}`, color, crit ? this.critScale : 1, drift);
  }

  /** Shows a word (reaction names, "Perfect!") the same way. */
  showText(x: number, y: number, label: string, color: Color, scale: number, drift: number): void {
    this._t = 0;
    this._vx = drift;
    this._scale = scale;
    this._pos.set(x, y, 0);
    this.transform.position = this._pos;
    this._color.r = color.r;
    this._color.g = color.g;
    this._color.b = color.b;
    const text = this._text;
    if (text) text.text = label;
    this.gameObject.setActive(true);
    this.apply();
  }

  update(): void {
    this._t += Time.deltaTime;
    if (this._t >= this.lifetime) {
      this.gameObject.setActive(false);
      return;
    }
    const k = 1 - this._t / this.lifetime; // 1 → 0
    this._pos.x += this._vx * Time.deltaTime * k;
    this._pos.y += this.rise * Time.deltaTime * k;
    this.transform.position = this._pos;
    this.apply();
  }

  private apply(): void {
    const u = this._t / this.lifetime;
    // pop: overshoot during the first 12 %, then settle
    const pop = u < 0.12 ? 0.6 + (u / 0.12) * 0.7 : 1.3 - Math.min(1, (u - 0.12) / 0.15) * 0.3;
    const s = this._scale * pop;
    this._size.set(s, s, 1);
    this.transform.localScale = this._size;
    const text = this._text;
    if (text) {
      this._color.a = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
      text.color = this._color;
    }
  }
}
