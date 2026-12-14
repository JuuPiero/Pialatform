import { Application, Button, Canvas, Color, EventSystem, GameObject, GraphicRaycaster, Image, MonoBehaviour, RectTransform, RuntimePlatform, Vector2, Vector3, destroy, type Transform } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { Loc, tr, trf, trMessage } from '../i18n/Loc';
import type { TalentDef } from '../../Sim/content/types';
import { Command } from '../../Sim/rpg/Command';
import type { MemberProgress } from '../../Sim/rpg/Profile';
import { hasTalent, learnBlocker, talentPoints, talentResetGold, talentSpent, talentsOf } from '../../Sim/rpg/talents';
import { AudioDirector } from '../audio/AudioDirector';
import type { UiInputSource } from '../input/UiInputSource';
import type { MenuContext } from './menu/MenuContext';
import { DIM_COLOR, GOLD_COLOR } from './rpgText';
import type { RpgArt } from './RpgArt';
import { skinned, waveTint } from './SettingsScreen';
import { onClick, select } from './widgets';

/** One node of the tree on screen. */
class NodeView {
  constructor(
    readonly def: TalentDef,
    readonly go: GameObject,
    readonly bg: Image,
    readonly label: TextMeshProUGUI,
  ) {}
}

const NODE_W = 250;
const NODE_H = 110;
const COL_STEP = 300;
const ROW_STEP = 170;

/**
 * Talent tree of a party member (Sim/rpg/talents.ts), opened from the menu's Party tab: the nodes on a grid (rows =
 * tiers, lines = requirements), the highlighted node's text on the right. Submit / a second tap on a node learns it;
 * TabPrev / TabNext switch member; Reset refunds every point for gold; Cancel goes back to the menu. Built at run time
 * on its own Canvas (like SettingsScreen); every change is a Command.
 */
export class TalentScreen extends MonoBehaviour {
  /** True while the screen is up (the menu leaves the input alone). */
  static isOpen = false;

  uiInput: UiInputSource | null = null;
  /** A label whose font the screen copies (else TextMeshPro's built-in font). */
  fontFrom: TextMeshProUGUI | null = null;
  /** The skin sprites (`ui.*` / `icon.*` keys); without it the screen draws flat colors. */
  art: RpgArt | null = null;
  learnedColor = new Color(0.95, 0.83, 0.56, 1);
  availableColor = new Color(0.36, 0.44, 0.6, 0.95);
  lockedColor = new Color(0.17, 0.2, 0.27, 0.9);
  selectedTint = new Color(0.96, 0.86, 0.6, 1);
  lineOn = new Color(0.92, 0.8, 0.52, 0.95);
  lineOff = new Color(0.34, 0.4, 0.52, 0.6);

  private _root: GameObject | null = null;
  private _tree: GameObject | null = null;
  private _title: TextMeshProUGUI | null = null;
  private _points: TextMeshProUGUI | null = null;
  private _detail: TextMeshProUGUI | null = null;
  private _resetLabel: TextMeshProUGUI | null = null;
  private _back: GameObject | null = null;
  private _highlight: RectTransform | null = null;
  private readonly _nodes: NodeView[] = [];
  private readonly _lines: Image[] = [];
  private _ctx: MenuContext | null = null;
  private _member = '';
  private _selected: GameObject | null = null;
  private _dirty = false;

  open(ctx: MenuContext, member: string): void {
    if (!this._root) this.build();
    this._ctx = ctx;
    this._root!.setActive(true);
    TalentScreen.isOpen = true;
    AudioDirector.current?.playKey('ui.open');
    this.show(member);
  }

  close(): void {
    if (!TalentScreen.isOpen) return;
    TalentScreen.isOpen = false;
    this._root?.setActive(false);
    AudioDirector.current?.playKey('ui.close');
    select(null);
  }

  /** The profile changed: redraw at the next frame. */
  markDirty(): void {
    this._dirty = true;
  }

  update(): void {
    if (!TalentScreen.isOpen) return;
    const ui = this.uiInput;
    if (ui && ui.cancel) {
      this.close();
      return;
    }
    if (ui && ui.tab !== 0) {
      const party = this._ctx?.profile.party ?? [];
      const i = party.indexOf(this._member);
      if (party.length > 1) {
        AudioDirector.current?.playKey('ui.move');
        this.show(party[(i + ui.tab + party.length) % party.length]);
      }
      return;
    }
    const es = EventSystem.current;
    let sel = es ? es.currentSelectedGameObject : null;
    if (!sel || !this.owns(sel)) {
      sel = this._nodes.length > 0 ? this._nodes[0].go : this._back;
      select(sel);
    }
    if (this._dirty || sel !== this._selected) this.refresh(sel);
  }

  /** Builds the nodes of `member`'s tree. */
  private show(member: string): void {
    const ctx = this._ctx;
    const tree = this._tree;
    if (!ctx || !tree) return;
    this._member = member;
    for (const n of this._nodes) destroy(n.go);
    for (const l of this._lines) destroy(l.gameObject);
    this._nodes.length = 0;
    this._lines.length = 0;
    const defs = talentsOf(ctx.content, member);
    let cols = 1;
    for (const d of defs) cols = Math.max(cols, d.col + 1);
    const x0 = -((cols - 1) * COL_STEP) / 2;
    // lines first (drawn under the nodes): from each required node to the node
    for (const d of defs) {
      for (const r of d.requires ?? []) {
        const req = defs.find((x) => x.id === r);
        if (!req) continue;
        const ax = x0 + req.col * COL_STEP, ay = -90 - req.row * ROW_STEP - NODE_H / 2;
        const bx = x0 + d.col * COL_STEP, by = -90 - d.row * ROW_STEP + NODE_H / 2;
        const len = Math.hypot(bx - ax, by - ay);
        const line = rect('Line', tree, 0.5, 1, 0.5, 1, (ax + bx) / 2, (ay + by) / 2, 4, len);
        line.transform.localEulerAngles = new Vector3(0, 0, (Math.atan2(bx - ax, ay - by) * 180) / Math.PI);
        const img = line.gameObject.addComponent(Image);
        img.raycastTarget = false;
        this._lines.push(img);
      }
    }
    for (const d of defs) {
      const rt = rect(d.id, tree, 0.5, 1, 0.5, 1, x0 + d.col * COL_STEP, -90 - d.row * ROW_STEP, NODE_W, NODE_H);
      const bg = skinned(rt.gameObject, this.art, 'ui.card', new Color(1, 1, 1, 1), new Color(1, 1, 1, 1), true);
      const b = rt.gameObject.addComponent(Button);
      b.transition = 'None';
      const go = rt.gameObject;
      onClick(b, () => this.clicked(go, d));
      const label = this.text(go, '', 30, new Color(1, 0.97, 0.9, 1), 'Center', true);
      this._nodes.push(new NodeView(d, go, bg, label));
    }
    // the highlight ring sits over the selected node
    if (this._highlight) this._highlight.transform.setAsLastSibling();
    this._selected = null;
    this._dirty = true;
    select(this._nodes.length > 0 ? this._nodes[0].go : this._back);
  }

  /** A click / Submit: the first tap on a node selects it (touch), a tap on the selected one learns it. */
  private clicked(go: GameObject, d: TalentDef): void {
    if (this._selected !== go) {
      select(go);
      this._selected = go;
      this._dirty = true;
      return;
    }
    const m = this.member;
    if (!m || !this._ctx) return;
    const why = learnBlocker(this._ctx.content, m, d.id);
    if (why) {
      AudioDirector.current?.playKey('ui.deny');
      return;
    }
    this._ctx.send(new Command('learnTalent', this._member, d.id));
    this._dirty = true;
  }

  private get member(): MemberProgress | null {
    return this._ctx?.profile.member(this._member) ?? null;
  }

  private refresh(sel: GameObject | null): void {
    this._dirty = false;
    this._selected = sel;
    const ctx = this._ctx;
    const m = this.member;
    if (!ctx || !m) return;
    const content = ctx.content;
    const def = content.character(m.id);
    const total = talentPoints(content, m);
    const left = total - talentSpent(content, m);
    if (this._title) this._title.text = `${def.name}  <size=60%><color=${DIM_COLOR}>${tr('Talents')}</color></size>`;
    if (this._points) this._points.text = `${tr('Points')} <color=${GOLD_COLOR}>${left}</color> <color=${DIM_COLOR}>/ ${total}</color>`;
    let focus: NodeView | null = null;
    for (const n of this._nodes) {
      const learned = hasTalent(m, n.def.id);
      const why = learned ? '' : learnBlocker(content, m, n.def.id);
      const open = !learned && (why === '' || why === 'not enough talent points');
      n.bg.color = learned ? this.learnedColor : open ? this.availableColor : this.lockedColor;
      const c = learned ? '#1c1a14' : open ? '#f2f4f8' : '#7c8496';
      n.label.text = `<color=${c}>${n.def.name}\n<size=75%>${learned ? tr('Learned') : `${n.def.cost} pt`}</size></color>`;
      if (n.go === sel) focus = n;
    }
    let li = 0;
    for (const n of this._nodes) {
      for (const r of n.def.requires ?? []) {
        const line = this._lines[li++];
        if (line) line.color = hasTalent(m, r) ? this.lineOn : this.lineOff;
      }
    }
    const hl = this._highlight;
    if (hl) {
      hl.gameObject.setActive(focus !== null);
      if (focus) {
        const frt = focus.go.getComponent(RectTransform);
        if (frt) hl.anchoredPosition = frt.anchoredPosition;
      }
    }
    if (this._detail) {
      if (focus) {
        const d = focus.def;
        const learned = hasTalent(m, d.id);
        const why = learned ? '' : learnBlocker(content, m, d.id);
        const status = learned ? `<color=${GOLD_COLOR}>${tr('Learned')}</color>` : why ? `<color=#ff8a7a>${capital(trMessage(why))}</color>` : `<color=#9be38a>${tr('Press again to learn')}</color>`;
        this._detail.text = `<size=120%><b>${d.name}</b></size>\n<color=${DIM_COLOR}>${trf(d.cost > 1 ? 'Cost {0} points' : 'Cost {0} point', `${d.cost}`)}</color>\n\n${d.description}\n\n${status}`;
      } else this._detail.text = `<color=${DIM_COLOR}>${tr('Learn talents with the points earned by levels and ascensions. Q / E: other member.')}</color>`;
    }
    if (this._resetLabel) {
      const gold = talentResetGold(content);
      this._resetLabel.text = m.talents.length > 0 ? `${tr('Reset')}  <color=${ctx.profile.gold >= gold ? '#5a3a08' : '#a03020'}>${trf('{0} gold', `${gold}`)}</color>` : `<color=#6a5a40>${tr('Reset')}</color>`;
    }
  }

  private owns(go: GameObject): boolean {
    for (let t: Transform | null = go.transform; t; t = t.parent) if (t.gameObject === this._root) return true;
    return false;
  }

  private build(): void {
    const root = new GameObject('Talent Screen');
    root.layer = 5;
    root.transform.setParent(this.transform, false);
    root.addComponent(RectTransform);
    const canvas = root.addComponent(Canvas);
    canvas.uiScaleMode = 'Scale With Screen Size';
    canvas.referenceResolution = new Vector2(1920, 1080);
    canvas.matchWidthOrHeight = 1;
    canvas.sortingOrder = 65;
    root.addComponent(GraphicRaycaster);
    this._root = root;

    const shade = rect('Shade', root, 0, 0, 1, 1, 0, 0, 0, 0);
    skinned(shade.gameObject, this.art, 'ui.backdrop', new Color(1, 1, 1, 0.97), new Color(0.03, 0.04, 0.08, 0.92), false);
    const panel = rect('Panel', root, 0.5, 0.5, 0.5, 0.5, 0, 0, 1640, 940);
    skinned(panel.gameObject, this.art, 'ui.round', new Color(0.04, 0.06, 0.11, 0.45), new Color(0.06, 0.08, 0.13, 0.9), true).raycastTarget = false;
    // header: talent icon + member name, a gold rule under it; points on the right
    const icon = rect('Header Icon', panel.gameObject, 0, 1, 0, 1, 86, -70, 64, 64);
    const iconSprite = this.art ? this.art.icon('icon.talent') : null;
    if (iconSprite) {
      const img = icon.gameObject.addComponent(Image);
      img.sprite = iconSprite;
      img.color = new Color(0.96, 0.86, 0.6, 1);
      img.raycastTarget = false;
    }
    const title = rect('Title', panel.gameObject, 0, 1, 1, 1, 70, -70, -240, 90);
    this._title = this.text(title.gameObject, '', 52, new Color(0.95, 0.96, 0.98, 1), 'Left', false);
    const points = rect('Points', panel.gameObject, 0, 1, 1, 1, 0, -70, -100, 90);
    this._points = this.text(points.gameObject, '', 38, new Color(0.92, 0.94, 0.97, 1), 'Right', false);
    const rule = rect('Rule', panel.gameObject, 0, 1, 1, 1, 0, -128, -100, 12);
    skinned(rule.gameObject, this.art, 'ui.line', new Color(0.85, 0.74, 0.5, 0.8), new Color(0.85, 0.74, 0.5, 0.5), true).raycastTarget = false;

    // tree on the left, details on the right
    const tree = rect('Tree', panel.gameObject, 0, 0, 0, 1, 520, -50, 960, -230);
    this._tree = tree.gameObject;
    const hl = rect('Highlight', tree.gameObject, 0.5, 1, 0.5, 1, 0, 0, NODE_W + 22, NODE_H + 22);
    const hlImg = skinned(hl.gameObject, this.art, 'ui.frame', this.selectedTint, new Color(1, 1, 1, 0.18), true);
    if (!hlImg.sprite) hlImg.cornerRadius = 30;
    hlImg.raycastTarget = false;
    this._highlight = hl;
    const detailBg = rect('Details', panel.gameObject, 1, 0, 1, 1, -330, 20, 560, -320);
    skinned(detailBg.gameObject, this.art, 'ui.round', new Color(0.03, 0.05, 0.1, 0.55), new Color(1, 1, 1, 0.05), true).raycastTarget = false;
    const detail = rect('Text', detailBg.gameObject, 0, 0, 1, 1, 0, 0, -60, -60);
    this._detail = this.textOn(detail.gameObject, '', 34, new Color(0.93, 0.9, 0.86, 1), 'Left', true);
    this._detail.verticalAlignment = 'Top';

    const reset = rect('Reset', panel.gameObject, 1, 0, 1, 0, -500, 80, 340, 84);
    this._resetLabel = this.button(reset.gameObject, '', false, () => {
      const m = this.member;
      if (!m || m.talents.length === 0 || !this._ctx) return;
      this._ctx.send(new Command('resetTalents', this._member));
      this._dirty = true;
    });
    const back = rect('Back', panel.gameObject, 1, 0, 1, 0, -180, 80, 260, 84);
    this.button(back.gameObject, 'Back', true, () => this.close());
    this._back = back.gameObject;
    Loc.applyScene([root]);
    root.setActive(false);
  }

  private button(go: GameObject, label: string, light: boolean, fn: () => void): TextMeshProUGUI {
    skinned(go, this.art, light ? 'ui.buttonLight' : 'ui.button', new Color(1, 1, 1, 1), light ? new Color(0.9, 0.88, 0.82, 1) : new Color(0.22, 0.27, 0.38, 0.9), true);
    const b = go.addComponent(Button);
    waveTint(b, light);
    onClick(b, fn);
    return this.text(go, label, 34, light ? new Color(0.1, 0.12, 0.18, 1) : new Color(0.92, 0.94, 0.97, 1), 'Center', false);
  }

  /** A label filling `go` (in a child, so `go` keeps its Image). */
  private text(go: GameObject, value: string, size: number, color: Color, align: 'Left' | 'Center' | 'Right', wrap: boolean): TextMeshProUGUI {
    const rt = rect('Text', go, 0, 0, 1, 1, 0, 0, 0, 0);
    return this.textOn(rt.gameObject, value, size, color, align, wrap);
  }

  private textOn(go: GameObject, value: string, size: number, color: Color, align: 'Left' | 'Center' | 'Right', wrap: boolean): TextMeshProUGUI {
    const t = go.addComponent(TextMeshProUGUI);
    if (Application.platform !== RuntimePlatform.Nintendo3DS) {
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
    t.textWrappingMode = wrap ? 'Normal' : 'NoWrap';
    t.color = color;
    t.raycastTarget = false;
    return t;
  }
}

function capital(s: string): string {
  return s.length > 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s;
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

