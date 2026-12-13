import { type Button, type Color, EventSystem, type GameObject, type RectTransform, type Sprite, Vector2, instantiate } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';

/**
 * Rows of a list built from a template child (Unity's usual "item template" pattern): the template stays inactive,
 * `show(n)` makes sure n copies exist under the template's parent (reused between calls) and hides the rest.
 */
export class TemplateList {
  readonly items: GameObject[] = [];

  constructor(readonly template: GameObject) {
    template.setActive(false);
  }

  show(n: number): GameObject[] {
    const parent = this.template.transform.parent;
    while (this.items.length < n) {
      const go = instantiate(this.template, parent);
      go.name = `${this.template.name} ${this.items.length + 1}`;
      this.items.push(go);
    }
    for (let i = 0; i < this.items.length; i++) {
      const on = i < n;
      if (this.items[i].activeSelf !== on) this.items[i].setActive(on);
    }
    return this.items;
  }
}

/** Replaces a Button's runtime listeners with one. */
export function onClick(button: Button | null, fn: () => void): void {
  if (!button) return;
  button.onClick.removeAllListeners();
  button.onClick.addListener(fn);
}

/** Selects a control for keyboard / gamepad navigation (no-op without an EventSystem). */
export function select(go: GameObject | null): void {
  const es = EventSystem.current;
  if (es && es.currentSelectedGameObject !== go) es.setSelectedGameObject(go);
}

/** The selected object, if it is `root` or below it. */
export function selectedIn(root: GameObject): GameObject | null {
  const sel = EventSystem.current?.currentSelectedGameObject ?? null;
  for (let t = sel?.transform ?? null; t; t = t.parent) if (t.gameObject === root) return sel;
  return null;
}

/** A stretched fill: its right anchor = ratio (clamped to 0..1). */
export function setRight(rt: RectTransform | null, ratio: number): void {
  if (!rt) return;
  const r = Math.max(0, Math.min(1, ratio));
  if (rt.anchorMax.x !== r) rt.anchorMax = new Vector2(r, rt.anchorMax.y);
}

/**
 * Tab buttons where the current one looks pressed: its Image gets `selectedSprite` and its label `selectedColor`;
 * the others keep the sprite they were authored with and get `color`.
 */
export class TabStrip {
  private readonly _sprites: (Sprite | null)[];

  constructor(
    readonly tabs: readonly (Button | null)[],
    readonly selectedSprite: Sprite | null,
    readonly color: Color,
    readonly selectedColor: Color,
  ) {
    this._sprites = tabs.map((t) => t?.targetImage?.sprite ?? null);
  }

  show(index: number): void {
    for (let k = 0; k < this.tabs.length; k++) {
      const tab = this.tabs[k];
      if (!tab) continue;
      const sprite = k === index ? (this.selectedSprite ?? this._sprites[k]) : this._sprites[k];
      if (tab.targetImage && sprite) tab.targetImage.sprite = sprite;
      const label = tab.gameObject.getComponentInChildren(TextMeshProUGUI);
      if (label) label.color = k === index ? this.selectedColor : this.color;
    }
  }
}
