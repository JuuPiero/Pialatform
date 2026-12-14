import { Application, Canvas, Color, GameObject, GraphicRaycaster, Image, Input, MonoBehaviour, RectTransform, RuntimePlatform, Screen, Vector2 } from '@pia/core';
import { OnScreenButton, OnScreenStick } from 'com.pia.inputsystem';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { urlParam } from '../pageUrl';

/** One on-screen button: the gamepad control it presses (Lumera Controls binds it), place, size, label, tint. */
interface ButtonSpec {
  name: string;
  path: string;
  label: string;
  /** Anchor corner: (1, 0) = bottom-right, (1, 1) = top-right, (0, 1) = top-left. */
  ax: number;
  ay: number;
  x: number;
  y: number;
  size: number;
  tint: Color;
}

const BUTTONS: ButtonSpec[] = [
  { name: 'Attack', path: '<Gamepad>/buttonWest', label: 'ATK', ax: 1, ay: 0, x: -300, y: 190, size: 180, tint: new Color(1, 0.55, 0.45, 1) },
  { name: 'Jump', path: '<Gamepad>/buttonSouth', label: 'JUMP', ax: 1, ay: 0, x: -120, y: 300, size: 160, tint: new Color(0.55, 0.9, 1, 1) },
  { name: 'Dash', path: '<Gamepad>/buttonEast', label: 'DASH', ax: 1, ay: 0, x: -470, y: 130, size: 140, tint: new Color(0.75, 1, 0.6, 1) },
  { name: 'Skill', path: '<Gamepad>/buttonNorth', label: 'SKILL', ax: 1, ay: 0, x: -310, y: 400, size: 140, tint: new Color(0.85, 0.7, 1, 1) },
  { name: 'Ultimate', path: '<Gamepad>/rightTrigger', label: 'ULT', ax: 1, ay: 0, x: -130, y: 500, size: 130, tint: new Color(1, 0.85, 0.4, 1) },
  { name: 'Interact', path: '<Gamepad>/leftShoulder', label: 'USE', ax: 1, ay: 0, x: -500, y: 330, size: 110, tint: new Color(1, 1, 1, 1) },
  { name: 'Switch', path: '<Gamepad>/leftTrigger', label: 'SWAP', ax: 1, ay: 1, x: -480, y: -90, size: 100, tint: new Color(1, 1, 1, 1) },
  { name: 'Menu', path: '<Gamepad>/start', label: 'MENU', ax: 0, ay: 1, x: 590, y: -80, size: 100, tint: new Color(1, 1, 1, 1) },
];

/**
 * Touch controls for phones / tablets (Docs/GameDesign.md §9 phase 7): a dynamic-origin stick on the left and
 * gamepad-style buttons on the right, built at run time on their own Canvas. They are com.pia.inputsystem on-screen
 * controls driving one virtual Gamepad, so the Lumera Controls actions (Player and UI maps) work unchanged: in a
 * menu the stick navigates, JUMP submits, DASH cancels, MENU opens / closes it. Kept inside Screen.safeArea.
 * Shown on touch devices (`?touch=1` / `?touch=0` in the page URL forces it) while a session runs.
 */
export class TouchControls extends MonoBehaviour {
  /** Opacity of the controls at rest / while held. */
  idleAlpha = 0.28;
  pressedAlpha = 0.6;
  /** Stick: full deflection (canvas units) and the radius of the area where a thumb starts it. */
  stickRange = 110;
  stickArea = 330;

  private _canvas: GameObject | null = null;
  private _safe: RectTransform | null = null;
  private _base: RectTransform | null = null;
  private _baseImage: Image | null = null;
  private _stick: OnScreenStick | null = null;
  private _stickImage: Image | null = null;
  private readonly _buttons: { button: OnScreenButton; image: Image; tint: Color }[] = [];
  private _switch: GameObject | null = null;
  private readonly _c = new Color(1, 1, 1, 1);
  private readonly _v = new Vector2();
  private _safeKey = '';

  /** Whether this device gets touch controls (URL `?touch=1|0` overrides the detection). */
  static wanted(): boolean {
    // the console's pad is the controller (its touchscreen is the bottom screen)
    if (Application.platform === RuntimePlatform.Nintendo3DS) return false;
    const forced = urlParam('touch');
    if (forced === '1' || forced === 'true') return true;
    if (forced === '0' || forced === 'false') return false;
    if (Application.isMobilePlatform) return true;
    const mm = (globalThis as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
    return Input.touchSupported && !!mm && mm('(pointer: coarse)').matches;
  }

  /** Called every frame by GameRoot: `visible` = a session is being played; `partySize` shows SWAP for 2+. */
  present(visible: boolean, partySize: number): void {
    if (visible && !this._canvas) this.build();
    const go = this._canvas;
    if (!go) return;
    if (go.activeSelf !== visible) go.setActive(visible);
    if (!visible) return;
    const swap = partySize > 1;
    if (this._switch && this._switch.activeSelf !== swap) this._switch.setActive(swap);
    this.fitSafeArea();
    // the ring follows the stick's origin (it moves under the thumb), the knob and buttons light up while held
    const stick = this._stick;
    if (stick && this._base) {
      const o = stick.origin;
      const p = this._base.anchoredPosition;
      if (p.x !== o.x || p.y !== o.y) this._base.anchoredPosition = this._v.set(o.x, o.y).clone();
      const held = stick.pointerId !== null;
      this.tint(this._stickImage, held ? this.pressedAlpha + 0.15 : this.idleAlpha + 0.12);
      this.tint(this._baseImage, held ? this.pressedAlpha * 0.5 : this.idleAlpha * 0.5);
    }
    for (const b of this._buttons) {
      const a = b.button.isPressed ? this.pressedAlpha : this.idleAlpha;
      this._c.set(b.tint.r, b.tint.g, b.tint.b, a);
      if (!b.image.color.equals(this._c)) b.image.color = this._c.clone();
    }
  }

  onDestroy(): void {
    this._canvas = null;
  }

  private tint(img: Image | null, alpha: number): void {
    if (!img || img.color.a === alpha) return;
    this._c.set(1, 1, 1, alpha);
    img.color = this._c.clone();
  }

  /** Pads the controls' root by the screen's safe area (notches, rounded corners, home indicator). */
  private fitSafeArea(): void {
    const safe = this._safe;
    const root = this._canvas?.getComponent(RectTransform);
    if (!safe || !root) return;
    const w = Screen.width, h = Screen.height;
    // canvas units per screen pixel (the root's laid-out size; 0 before the first layout)
    const cw = root.rect.width;
    if (cw <= 0) return;
    const s = Screen.safeArea;
    const key = `${w},${h},${cw},${s.x},${s.y},${s.width},${s.height}`;
    if (key === this._safeKey || w <= 0 || h <= 0) return;
    this._safeKey = key;
    const k = cw / w;
    const l = s.x * k, b = s.y * k, r = (w - s.x - s.width) * k, t = (h - s.y - s.height) * k;
    safe.anchoredPosition = new Vector2((l - r) / 2, (b - t) / 2);
    safe.sizeDelta = new Vector2(-(l + r), -(b + t));
  }

  private build(): void {
    const root = new GameObject('Touch Controls');
    root.layer = 5;
    root.addComponent(RectTransform);
    const canvas = root.addComponent(Canvas);
    canvas.uiScaleMode = 'Scale With Screen Size';
    canvas.referenceResolution = new Vector2(1920, 1080);
    canvas.matchWidthOrHeight = 1;
    canvas.sortingOrder = 50;
    root.addComponent(GraphicRaycaster);
    this._canvas = root;
    root.setActive(false);

    const safe = rect('Safe Area', root, 0, 0, 1, 1, 0, 0, 0, 0);
    this._safe = safe;

    // stick: a ring (follows the origin) + the knob (the OnScreenStick), in a corner box
    const box = rect('Stick', safe.gameObject, 0, 0, 0, 0, 300, 270, 600, 540);
    const base = rect('Ring', box.gameObject, 0.5, 0.5, 0.5, 0.5, 0, 0, this.stickRange * 2 + 120, this.stickRange * 2 + 120);
    this._baseImage = disc(base.gameObject, new Color(1, 1, 1, this.idleAlpha * 0.5));
    this._baseImage.raycastTarget = false;
    this._base = base;
    const knob = rect('Knob', box.gameObject, 0.5, 0.5, 0.5, 0.5, 0, 0, 130, 130);
    this._stickImage = disc(knob.gameObject, new Color(1, 1, 1, this.idleAlpha + 0.12));
    const stick = knob.gameObject.addComponent(OnScreenStick);
    stick.controlPath = '<Gamepad>/leftStick';
    stick.movementRange = this.stickRange;
    stick.behaviour = 'ExactPositionWithDynamicOrigin';
    stick.dynamicOriginRange = this.stickArea;
    this._stick = stick;

    for (const spec of BUTTONS) {
      const r = rect(spec.name, safe.gameObject, spec.ax, spec.ay, spec.ax, spec.ay, spec.x, spec.y, spec.size, spec.size);
      const image = disc(r.gameObject, new Color(spec.tint.r, spec.tint.g, spec.tint.b, this.idleAlpha));
      const button = r.gameObject.addComponent(OnScreenButton);
      button.controlPath = spec.path;
      const label = rect('Label', r.gameObject, 0, 0, 1, 1, 0, 0, 0, 0);
      const text = label.gameObject.addComponent(TextMeshProUGUI);
      text.text = spec.label;
      text.fontSize = Math.round(spec.size * 0.2);
      text.fontStyle = 1;
      text.horizontalAlignment = 'Center';
      text.verticalAlignment = 'Middle';
      text.textWrappingMode = 'NoWrap';
      text.color = new Color(1, 1, 1, 0.85);
      text.raycastTarget = false;
      this._buttons.push({ button, image, tint: spec.tint });
      if (spec.name === 'Switch') this._switch = r.gameObject;
    }
  }
}

/** A child RectTransform: anchors (min, max), position, size. */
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

/** A round Image (no sprite: the rect rounded by its corner radius). */
function disc(go: GameObject, color: Color): Image {
  const img = go.addComponent(Image);
  img.color = color;
  img.cornerRadius = 9999;
  return img;
}

