import { Canvas, Color, GameObject, Image, MonoBehaviour, RectTransform, Time, Vector2 } from '@pia/core';

/**
 * A full-screen color flash over the game (ultimates, boss phases, heavy hits): one Image on its own Canvas, built at
 * run time, its alpha decaying to 0. A stronger flash replaces a weaker running one. `intensity` scales every flash
 * (Settings ▸ Screen flash).
 */
export class ScreenFlash extends MonoBehaviour {
  /** Multiplies every flash (0 = off). */
  intensity = 1;

  private _image: Image | null = null;
  private _alpha = 0;
  private _peak = 0;
  private _time = 0;
  private _life = 1;
  private readonly _color = new Color(1, 1, 1, 0);

  /** Flashes `color` at `alpha`, fading out over `seconds`. */
  flash(color: Color, alpha: number, seconds: number): void {
    const a = alpha * this.intensity;
    if (a <= 0.001 || a < this._alpha) return;
    if (!this._image) this.build();
    this._color.set(color.r, color.g, color.b, a);
    this._peak = a;
    this._alpha = a;
    this._time = 0;
    this._life = Math.max(0.05, seconds);
    this._image!.gameObject.setActive(true);
  }

  update(): void {
    const img = this._image;
    if (!img || this._alpha <= 0) return;
    this._time += Time.unscaledDeltaTime;
    const k = Math.min(1, this._time / this._life);
    // a fast start then a soft tail
    this._alpha = this._peak * (1 - k) * (1 - k);
    if (k >= 1) {
      this._alpha = 0;
      img.gameObject.setActive(false);
      return;
    }
    this._color.a = this._alpha;
    img.color = this._color;
  }

  private build(): void {
    const root = new GameObject('Screen Flash');
    root.layer = 5;
    root.transform.setParent(this.transform, false);
    root.addComponent(RectTransform);
    const canvas = root.addComponent(Canvas);
    canvas.sortingOrder = 40; // over the world and the HUD, under menus / dialogue (50+)
    const go = new GameObject('Flash');
    go.layer = 5;
    go.transform.setParent(root.transform, false);
    const rt = go.addComponent(RectTransform);
    rt.anchorMin = new Vector2(0, 0);
    rt.anchorMax = new Vector2(1, 1);
    rt.sizeDelta = new Vector2(0, 0);
    const img = go.addComponent(Image);
    img.raycastTarget = false;
    img.color = this._color;
    this._image = img;
  }
}
