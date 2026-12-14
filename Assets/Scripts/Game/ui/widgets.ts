import { type Button, type Color, EventSystem, type GameObject, Image, type RectTransform, type Sprite, Vector2, instantiate } from '@pia/core';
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

/** The first object named `name` below `root` (depth first, inactive ones included). */
export function child(root: GameObject | null, name: string): GameObject | null {
  if (!root) return null;
  const t = root.transform;
  for (let i = 0; i < t.childCount; i++) {
    const c = t.getChild(i).gameObject;
    if (c.name === name) return c;
    const deep = child(c, name);
    if (deep) return deep;
  }
  return null;
}

export function childImage(root: GameObject | null, name: string): Image | null {
  return child(root, name)?.getComponent(Image) ?? null;
}

export function childText(root: GameObject | null, name: string): TextMeshProUGUI | null {
  return child(root, name)?.getComponent(TextMeshProUGUI) ?? null;
}

/** Shows / hides a child by name (no-op when missing). */
export function showChild(root: GameObject | null, name: string, on: boolean): void {
  const c = child(root, name);
  if (c && c.activeSelf !== on) c.setActive(on);
}

/**
 * The menu's icon rail: the current tab's 'Icon' child is tinted `selectedColor` and its 'Active' marker shown; the
 * others are tinted `color`.
 */
export class RailTabs {
  constructor(
    readonly tabs: readonly (Button | null)[],
    readonly color: Color,
    readonly selectedColor: Color,
  ) {}

  show(index: number): void {
    for (let k = 0; k < this.tabs.length; k++) {
      const go = this.tabs[k]?.gameObject ?? null;
      const icon = childImage(go, 'Icon');
      if (icon) icon.color = k === index ? this.selectedColor : this.color;
      showChild(go, 'Active', k === index);
    }
  }

  /** The icon sprite of a tab (for the header). */
  icon(index: number): Sprite | null {
    return childImage(this.tabs[index]?.gameObject ?? null, 'Icon')?.sprite ?? null;
  }
}

/**
 * Tab buttons where the current one looks pressed: its Image gets `selectedSprite` and its label `selectedColor`;
 * the others keep the sprite they were authored with and get `color`. With image colors, the Images are tinted too.
 */
export class TabStrip {
  private readonly _sprites: (Sprite | null)[];

  constructor(
    readonly tabs: readonly (Button | null)[],
    readonly selectedSprite: Sprite | null,
    readonly color: Color,
    readonly selectedColor: Color,
    readonly imageColor: Color | null = null,
    readonly selectedImageColor: Color | null = null,
  ) {
    this._sprites = tabs.map((t) => t?.targetImage?.sprite ?? null);
  }

  show(index: number): void {
    for (let k = 0; k < this.tabs.length; k++) {
      const tab = this.tabs[k];
      if (!tab) continue;
      const sprite = k === index ? (this.selectedSprite ?? this._sprites[k]) : this._sprites[k];
      if (tab.targetImage && sprite) tab.targetImage.sprite = sprite;
      const tint = k === index ? this.selectedImageColor : this.imageColor;
      if (tab.targetImage && tint) tab.targetImage.color = tint;
      const label = tab.gameObject.getComponentInChildren(TextMeshProUGUI);
      if (label) label.color = k === index ? this.selectedColor : this.color;
    }
  }
}
