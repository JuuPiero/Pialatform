import { CanvasGroup, MonoBehaviour, field } from '@pia/core';
import { DOTween, Ease } from 'com.pia.tween';

/**
 * Full-screen fade (a black Image under a CanvasGroup): hides teleports and respawns. Tween-driven (com.pia.tween);
 * a new fade replaces the running one.
 */
export class ScreenFader extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;

  awake(): void {
    this.group ??= this.getComponent(CanvasGroup);
    if (this.group) this.group.alpha = 0;
  }

  /** Fades to black. */
  fadeOut(duration: number, delay = 0): void {
    this.to(1, duration, delay, Ease.InQuad);
  }

  /** Fades back to the game. */
  fadeIn(duration: number, delay = 0): void {
    this.to(0, duration, delay, Ease.OutQuad);
  }

  /** A quick black blink (teleports): down in `down`, held `hold`, back in `up` seconds. */
  dip(down = 0.08, hold = 0.06, up = 0.3): void {
    const g = this.group;
    if (!g) return;
    DOTween.kill(this);
    DOTween.sequence(this)
      .append(this.tween(1, down).setEase(Ease.Linear))
      .appendInterval(hold)
      .append(this.tween(0, up).setEase(Ease.OutQuad))
      .setId(this)
      .setLink(this);
  }

  private to(alpha: number, duration: number, delay: number, ease: Ease): void {
    if (!this.group) return;
    DOTween.kill(this);
    this.tween(alpha, duration).setDelay(delay).setEase(ease).setId(this).setLink(this);
  }

  private tween(alpha: number, duration: number) {
    const g = this.group!;
    return DOTween.to(() => g.alpha, (v: number) => (g.alpha = v), alpha, duration);
  }
}
