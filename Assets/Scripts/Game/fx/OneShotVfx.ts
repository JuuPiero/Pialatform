import { AnimationClip, Animator, Color, MonoBehaviour, SpriteRenderer, Time } from '@pia/core';

/**
 * A sprite animation that plays once and switches its object off (pooled by VfxPool). The clip is the Animator's
 * first one, sampled by time like ActorView does (no controller).
 */
export class OneShotVfx extends MonoBehaviour {
  /** Playback speed multiplier. */
  speed = 1;
  /** Fade over the last part of the clip (0..1 of its length). */
  fadeTail = 0.35;

  private _anim: Animator | null = null;
  private _sprite: SpriteRenderer | null = null;
  private _clip = '';
  private _len = 0;
  private _t = 0;
  private readonly _color = new Color(1, 1, 1, 1);
  private readonly _base = new Color(1, 1, 1, 1);

  awake(): void {
    this._anim = this.getComponent(Animator);
    this._sprite = this.getComponent(SpriteRenderer);
    if (this._anim) {
      this._anim.playAutomatically = false;
      this._anim.speed = 0;
    }
  }

  /** Starts over with a color (multiplied into the sprite). */
  play(color: Color | null): void {
    this._t = 0;
    if (color) this._base.set(color.r, color.g, color.b, color.a);
    else this._base.set(1, 1, 1, 1);
    this.gameObject.setActive(true);
    this.sample();
  }

  update(): void {
    this._t += Time.deltaTime * this.speed;
    if (this._len > 0 && this._t >= this._len) {
      this.gameObject.setActive(false);
      return;
    }
    this.sample();
  }

  private sample(): void {
    const anim = this._anim;
    if (!anim) return;
    if (!this._clip) {
      const first = anim.clips[0];
      const clip = first ? AnimationClip.fromRef(first) : null;
      if (!clip) return; // still loading
      this._clip = clip.name;
    }
    this._len = anim.getClipLength(this._clip);
    if (this._len <= 0) return;
    anim.sampleClip(this._clip, Math.min(this._t, this._len * 0.999));
    const s = this._sprite;
    if (s) {
      const tail = this._len * this.fadeTail;
      const left = this._len - this._t;
      const c = this._color;
      c.set(this._base.r, this._base.g, this._base.b, this._base.a * (tail > 0 && left < tail ? left / tail : 1));
      s.color = c;
    }
  }
}
