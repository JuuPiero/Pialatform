import { Application, Button, Canvas, RuntimePlatform, Color, EventSystem, GameObject, GraphicRaycaster, Image, MonoBehaviour, RectTransform, Time, Vector2, type Transform } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { AudioDirector } from '../audio/AudioDirector';
import type { UiInputSource } from '../input/UiInputSource';
import { GameSettings, SettingDef } from '../save/GameSettings';
import { Loc, tr } from '../i18n/Loc';
import type { RpgArt } from './RpgArt';
import { onClick, select } from './widgets';

/** One option line: the row button, its value label and its setting. */
class SettingRow {
  constructor(
    readonly def: SettingDef,
    readonly go: GameObject,
    readonly bg: Image,
    readonly value: TextMeshProUGUI,
    readonly label: TextMeshProUGUI,
  ) {}
}

/** Seconds a held left / right waits before repeating, then between repeats. */
const REPEAT_DELAY = 0.4;
const REPEAT_RATE = 0.09;

/**
 * Settings (GameSettings): one row per option, opened from the title screen and the menu's System tab. Built at run
 * time on its own Canvas over every other screen. Up / down (keyboard, pad, the EventSystem's navigation) pick a row,
 * left / right change its value (held = repeats), Submit or a tap cycles it; the small ‹ › buttons are for touch.
 * Cancel or Back closes it. Every change is saved and applied at once.
 */
export class SettingsScreen extends MonoBehaviour {
  /** True while the screen is up (other screens leave the input alone). */
  static isOpen = false;

  /** The UI buttons (Cancel, Navigate); set by the owner. */
  uiInput: UiInputSource | null = null;
  /** A label whose font the screen copies (else TextMeshPro's built-in font). */
  fontFrom: TextMeshProUGUI | null = null;
  /** The skin sprites (`ui.*` / `icon.*` keys); without it the screen draws flat colors. */
  art: RpgArt | null = null;
  rowColor = new Color(0.16, 0.2, 0.28, 0.72);
  rowSelectedColor = new Color(0.62, 0.54, 0.38, 0.85);
  labelColor = new Color(0.9, 0.92, 0.95, 1);
  valueColor = new Color(0.96, 0.86, 0.6, 1);

  private _root: GameObject | null = null;
  private readonly _rows: SettingRow[] = [];
  private _back: GameObject | null = null;
  /** Title, Defaults, Back: their English texts (translated on refresh). */
  private readonly _fixed: TextMeshProUGUI[] = [];
  private readonly _fixedText: string[] = [];
  private _onClose: (() => void) | null = null;
  private _shown = -1;
  /** Loc.version of the shown texts (GameRoot may switch the language after this update ran). */
  private _shownLoc = -1;
  private _held = 0;
  private _repeat = 0;
  private _selected: GameObject | null = null;

  open(onClose: (() => void) | null): void {
    if (!this._root) this.build();
    this._onClose = onClose;
    this._root!.setActive(true);
    SettingsScreen.isOpen = true;
    this._shown = -1;
    this._held = 0;
    AudioDirector.current?.playKey('ui.open');
    select(this._rows.length > 0 ? this._rows[0].go : this._back);
  }

  close(): void {
    if (!SettingsScreen.isOpen) return;
    SettingsScreen.isOpen = false;
    this._root?.setActive(false);
    AudioDirector.current?.playKey('ui.close');
    select(null);
    const cb = this._onClose;
    this._onClose = null;
    cb?.();
  }

  update(): void {
    if (!SettingsScreen.isOpen) return;
    const ui = this.uiInput;
    if (ui && ui.cancel) {
      this.close();
      return;
    }
    const es = EventSystem.current;
    let sel = es ? es.currentSelectedGameObject : null;
    if (!sel || !this.owns(sel)) {
      // the selection left the screen (a click outside): take it back
      sel = this._rows.length > 0 ? this._rows[0].go : this._back;
      select(sel);
    }
    // left / right on the selected row (held = repeat)
    const x = ui ? ui.horizontal : 0;
    const row = this.rowOf(sel);
    if (x !== 0 && row) {
      const dt = Time.unscaledDeltaTime;
      if (x !== this._held) {
        this._held = x;
        this._repeat = REPEAT_DELAY;
        this.change(row, x);
      } else {
        this._repeat -= dt;
        if (this._repeat <= 0) {
          this._repeat = REPEAT_RATE;
          this.change(row, x);
        }
      }
    } else this._held = 0;
    if (this._shown !== GameSettings.version || this._shownLoc !== Loc.version || sel !== this._selected) this.refresh(sel);
  }

  private change(row: SettingRow, delta: number): void {
    const before = GameSettings.get(row.def.key);
    GameSettings.step(row.def, delta);
    if (GameSettings.get(row.def.key) !== before) AudioDirector.current?.playKey('ui.move');
  }

  private refresh(sel: GameObject | null): void {
    this._shown = GameSettings.version;
    this._shownLoc = Loc.version;
    this._selected = sel;
    for (let k = 0; k < this._fixed.length; k++) {
      const text = tr(this._fixedText[k]);
      if (this._fixed[k].text !== text) this._fixed[k].text = text;
    }
    for (const r of this._rows) {
      const i = GameSettings.indexOf(r.def);
      const name = tr(r.def.names[i]);
      const label = tr(r.def.label);
      if (r.label.text !== label) r.label.text = label;
      const text = `${i > 0 ? '‹' : ' '}  ${name}  ${i < r.def.values.length - 1 ? '›' : ' '}`;
      if (r.value.text !== text) r.value.text = text;
      r.bg.color = r.go === sel ? this.rowSelectedColor : this.rowColor;
    }
  }

  private rowOf(go: GameObject | null): SettingRow | null {
    for (const r of this._rows) if (r.go === go) return r;
    return null;
  }

  private owns(go: GameObject): boolean {
    for (let t: Transform | null = go.transform; t; t = t.parent) if (t.gameObject === this._root) return true;
    return false;
  }

  private build(): void {
    const root = new GameObject('Settings Screen');
    root.layer = 5;
    root.transform.setParent(this.transform, false);
    root.addComponent(RectTransform);
    const canvas = root.addComponent(Canvas);
    canvas.uiScaleMode = 'Scale With Screen Size';
    canvas.referenceResolution = new Vector2(1920, 1080);
    canvas.matchWidthOrHeight = 1;
    canvas.sortingOrder = 70;
    root.addComponent(GraphicRaycaster);
    this._root = root;

    // dim the game / menu behind (and catch clicks)
    const shade = rect('Shade', root, 0, 0, 1, 1, 0, 0, 0, 0);
    skinned(shade.gameObject, this.art, 'ui.backdrop', new Color(1, 1, 1, 0.97), new Color(0.03, 0.04, 0.08, 0.9), false);

    const defs = GameSettings.defs;
    const rowButtons: Button[] = [];
    const rowH = 74;
    const panelH = 210 + defs.length * (rowH + 12) + 120;
    const panel = rect('Panel', root, 0.5, 0.5, 0.5, 0.5, 0, 0, 1000, panelH);
    skinned(panel.gameObject, this.art, 'ui.round', new Color(0.04, 0.06, 0.11, 0.6), new Color(0.06, 0.08, 0.13, 0.9), true).raycastTarget = false;
    // header: gear icon + title on the left, a thin gold rule under it
    const icon = rect('Header Icon', panel.gameObject, 0, 1, 0, 1, 76, -80, 64, 64);
    const iconSprite = this.art ? this.art.icon('icon.settings') : null;
    if (iconSprite) {
      const img = icon.gameObject.addComponent(Image);
      img.sprite = iconSprite;
      img.color = new Color(0.96, 0.86, 0.6, 1);
      img.raycastTarget = false;
    }
    const title = rect('Title', panel.gameObject, 0, 1, 1, 1, 70, -80, -260, 80);
    this.fixed(this.text(title.gameObject, 'Settings', 52, new Color(0.95, 0.96, 0.98, 1), 'Left'));
    const rule = rect('Rule', panel.gameObject, 0, 1, 1, 1, 0, -136, -100, 12);
    skinned(rule.gameObject, this.art, 'ui.line', new Color(0.85, 0.74, 0.5, 0.8), new Color(0.85, 0.74, 0.5, 0.5), true).raycastTarget = false;

    for (let i = 0; i < defs.length; i++) {
      const def = defs[i];
      const y = -180 - i * (rowH + 12) - rowH * 0.5;
      const row = rect(def.label, panel.gameObject, 0, 1, 1, 1, 0, y, -100, rowH);
      const bg = skinned(row.gameObject, this.art, 'ui.round', this.rowColor, this.rowColor, true);
      const button = row.gameObject.addComponent(Button);
      rowButtons.push(button);
      button.transition = 'None';
      onClick(button, () => {
        GameSettings.cycle(def);
        AudioDirector.current?.playKey('ui.move');
      });
      const labelRt = rect('Label', row.gameObject, 0, 0, 0.55, 1, 0, 0, -40, 0);
      labelRt.anchoredPosition = new Vector2(20, 0);
      const label = this.text(labelRt.gameObject, def.label, 38, this.labelColor, 'Left');
      const valueRt = rect('Value', row.gameObject, 0.55, 0, 1, 1, 0, 0, -150, 0);
      const value = this.text(valueRt.gameObject, '', 38, this.valueColor, 'Center');
      // touch: ‹ / › at the row's ends (not reachable by navigation)
      this.arrow(row.gameObject, 0.55, '‹', () => GameSettings.step(def, -1));
      this.arrow(row.gameObject, 1, '›', () => GameSettings.step(def, 1));
      this._rows.push(new SettingRow(def, row.gameObject, bg, value, label));
    }

    // bottom: Defaults + Back
    const defaults = rect('Defaults', panel.gameObject, 0.5, 0, 0.5, 0, -200, 80, 340, 84);
    const defaultsButton = this.button(defaults.gameObject, 'Defaults', false, () => {
      GameSettings.reset();
      AudioDirector.current?.playKey('ui.move');
    });
    const back = rect('Back', panel.gameObject, 0.5, 0, 0.5, 0, 200, 80, 340, 84);
    const backButton = this.button(back.gameObject, 'Back', true, () => this.close());
    this._back = back.gameObject;

    // explicit navigation: the title screen's buttons stay active behind this screen (automatic navigation reached them)
    for (let i = 0; i < rowButtons.length; i++) {
      const nav = rowButtons[i].navigation;
      nav.mode = 'Explicit';
      nav.selectOnUp = i > 0 ? rowButtons[i - 1] : null;
      nav.selectOnDown = i < rowButtons.length - 1 ? rowButtons[i + 1] : backButton;
    }
    const last = rowButtons.length > 0 ? rowButtons[rowButtons.length - 1] : null;
    const dn = defaultsButton.navigation;
    dn.mode = 'Explicit';
    dn.selectOnUp = last;
    dn.selectOnRight = backButton;
    const bn = backButton.navigation;
    bn.mode = 'Explicit';
    bn.selectOnUp = last;
    bn.selectOnLeft = defaultsButton;
    root.setActive(false);
  }

  private arrow(row: GameObject, anchorX: number, glyph: string, fn: () => void): void {
    const rt = rect(glyph === '‹' ? 'Less' : 'More', row, anchorX, 0, anchorX, 1, anchorX === 1 ? -60 : 50, 0, 90, 0);
    const img = image(rt.gameObject, new Color(1, 1, 1, 0));
    img.raycastTarget = true;
    const b = rt.gameObject.addComponent(Button);
    b.transition = 'None';
    b.navigation.mode = 'None';
    onClick(b, () => {
      fn();
      AudioDirector.current?.playKey('ui.move');
    });
  }

  private button(go: GameObject, label: string, light: boolean, fn: () => void): Button {
    skinned(go, this.art, light ? 'ui.buttonLight' : 'ui.button', new Color(1, 1, 1, 1), light ? new Color(0.9, 0.88, 0.82, 1) : new Color(0.22, 0.27, 0.38, 0.9), true);
    const b = go.addComponent(Button);
    waveTint(b, light);
    onClick(b, fn);
    this.fixed(this.text(go, label, 36, light ? new Color(0.1, 0.12, 0.18, 1) : new Color(0.92, 0.94, 0.97, 1), 'Center'));
    return b;
  }

  private fixed(t: TextMeshProUGUI): void {
    this._fixed.push(t);
    this._fixedText.push(t.text);
  }

  /** A label filling `go` (in a child, so `go` keeps its Image). */
  private text(go: GameObject, value: string, size: number, color: Color, align: 'Left' | 'Center'): TextMeshProUGUI {
    const rt = rect('Text', go, 0, 0, 1, 1, 0, 0, 0, 0);
    const t = rt.gameObject.addComponent(TextMeshProUGUI);
    if (Application.platform !== RuntimePlatform.Nintendo3DS) {
      // the game's font (the 3DS bakes its own atlases from the texts)
      const from = this.fontFrom;
      if (from && from.font) {
        t.font = from.font;
        t.fontSharedMaterial = from.fontSharedMaterial;
      }
    }
    t.text = value;
    t.fontSize = size;
    t.fontStyle = 1;
    t.horizontalAlignment = align;
    t.verticalAlignment = 'Middle';
    t.textWrappingMode = 'NoWrap';
    t.color = color;
    t.raycastTarget = false;
    return t;
  }
}

function rect(name: string, parent: GameObject, minX: number, minY: number, maxX: number, maxY: number, x: number, y: number, w: number, h: number): RectTransform {
  const go = new GameObject(name);
  go.layer = 5;
  go.transform.setParent(parent.transform, false);
  const rt = go.addComponent(RectTransform);
  rt.anchorMin = new Vector2(minX, minY);
  rt.anchorMax = new Vector2(maxX, maxY);
  rt.anchoredPosition = new Vector2(x, y);
  rt.sizeDelta = new Vector2(w, h);
  return rt;
}

function image(go: GameObject, color: Color): Image {
  const img = go.addComponent(Image);
  img.color = color;
  img.cornerRadius = 18;
  return img;
}

/** An Image with the skin sprite `key` (9-sliced when `sliced`) tinted `color`, else a rounded flat `fallback`. */
export function skinned(go: GameObject, art: RpgArt | null, key: string, color: Color, fallback: Color, sliced: boolean): Image {
  const sprite = art ? art.icon(key) : null;
  if (!sprite) return image(go, fallback);
  const img = go.addComponent(Image);
  img.sprite = sprite;
  img.color = color;
  if (sliced) img.type = 'Sliced';
  return img;
}

/** Button tints of the Wave skin (dark buttons are tinted from gray; light ones stay near white). */
export function waveTint(b: Button, light: boolean): void {
  if (light) {
    b.normalColor = new Color(0.92, 0.92, 0.92, 1);
    b.highlightedColor = new Color(1, 1, 1, 1);
    b.selectedColor = new Color(1, 0.9, 0.68, 1);
    b.pressedColor = new Color(0.8, 0.74, 0.6, 1);
  } else {
    b.normalColor = new Color(0.22, 0.27, 0.38, 0.9);
    b.highlightedColor = new Color(0.4, 0.47, 0.62, 1);
    b.selectedColor = new Color(0.66, 0.58, 0.42, 1);
    b.pressedColor = new Color(0.7, 0.58, 0.38, 1);
  }
}
