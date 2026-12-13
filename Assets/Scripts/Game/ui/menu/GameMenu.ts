import { Button, CanvasGroup, Color, EventSystem, GameObject, MonoBehaviour, Sprite, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { AudioDirector } from '../../audio/AudioDirector';
import { GOLD_COLOR } from '../rpgText';
import { TabStrip, onClick, select, selectedIn } from '../widgets';
import { BagPanel } from './BagPanel';
import { MapPanel } from './MapPanel';
import type { MenuContext } from './MenuContext';
import { PartyPanel } from './PartyPanel';
import { QuestPanel } from './QuestPanel';
import { SystemPanel } from './SystemPanel';

/** A tab panel: rebuilt from the profile, and the control to select when it opens. */
interface Panel {
  readonly gameObject: GameObject;
  readonly first: GameObject | null;
  refresh(ctx: MenuContext): void;
}

/**
 * The in-game menu (Docs/GameDesign.md §9): tabs Party / Bag / Quests / Map / System over a framed panel. Opening it pauses
 * the game offline (GameRoot). Tabs switch with their buttons or TabPrev / TabNext (Q / E, shoulder buttons);
 * keyboard / gamepad move between controls through the EventSystem's navigation.
 */
export class GameMenu extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  /** One button per tab, in the order of the panels below. */
  @field({ type: Button, array: true }) tabs: Button[] = [];
  /** Sprite of the active tab's image (the others keep their own) and the label colors on each. */
  @field(Sprite) tabSelectedSprite: Sprite | null = null;
  tabLabelColor = new Color(1, 0.97, 0.9, 1);
  tabSelectedLabelColor = new Color(0.2, 0.15, 0.12, 1);
  @field(PartyPanel) party: PartyPanel | null = null;
  @field(BagPanel) bag: BagPanel | null = null;
  @field(QuestPanel) quests: QuestPanel | null = null;
  @field(MapPanel) map: MapPanel | null = null;
  @field(SystemPanel) system: SystemPanel | null = null;
  @field(TextMeshProUGUI) titleText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) goldText: TextMeshProUGUI | null = null;
  fadeSpeed = 10;

  private _open = false;
  private _tab = 0;
  private _ctx: MenuContext | null = null;
  private _dirty = false;
  private _tabStrip: TabStrip | null = null;

  get isOpen(): boolean {
    return this._open;
  }

  private get panels(): (Panel | null)[] {
    return [this.party, this.bag, this.quests, this.map, this.system];
  }

  awake(): void {
    for (let i = 0; i < this.tabs.length; i++) {
      const index = i;
      onClick(this.tabs[i], () => this.showTab(index, true));
    }
    if (this.map) this.map.onTravel = () => this.close();
    this._tabStrip = new TabStrip(this.tabs, this.tabSelectedSprite, this.tabLabelColor, this.tabSelectedLabelColor);
    this.setVisible(false, true);
  }

  open(ctx: MenuContext): void {
    this._ctx = ctx;
    this._open = true;
    this.system?.reset();
    AudioDirector.current?.playKey('ui.open');
    this.setVisible(true, false);
    this.showTab(this._tab, false);
  }

  close(): void {
    if (!this._open) return;
    this._open = false;
    AudioDirector.current?.playKey('ui.close');
    this.setVisible(false, false);
    select(null);
  }

  /** The profile changed (a command was applied, an event arrived): rebuild the open panel at the next frame. */
  markDirty(): void {
    this._dirty = true;
  }

  /** Per frame while open: tab keys, rebuilds, the fade. */
  present(tabDelta: number): void {
    const g = this.group;
    const dt = Time.unscaledDeltaTime;
    if (g) {
      const target = this._open ? 1 : 0;
      g.alpha += Math.sign(target - g.alpha) * Math.min(Math.abs(target - g.alpha), dt * this.fadeSpeed);
    }
    if (!this._open || !this._ctx) return;
    if (tabDelta !== 0) {
      const n = this.panels.length;
      this.showTab((this._tab + tabDelta + n) % n, true);
    }
    if (this._dirty) {
      this._dirty = false;
      this.refresh();
    }
    // keep something selected (the selected control may have been hidden by a rebuild)
    const sel = EventSystem.current?.currentSelectedGameObject ?? null;
    if (!sel || !sel.activeInHierarchy || !selectedIn(this.gameObject)) select(this.panels[this._tab]?.first ?? this.tabs[this._tab]?.gameObject ?? null);
  }

  private showTab(i: number, sound: boolean): void {
    this._tab = i;
    if (sound) AudioDirector.current?.playKey('ui.move');
    const panels = this.panels;
    for (let k = 0; k < panels.length; k++) panels[k]?.gameObject.setActive(k === i);
    this._tabStrip?.show(i);
    this.refresh();
    select(panels[i]?.first ?? this.tabs[i]?.gameObject ?? null);
  }

  private refresh(): void {
    const ctx = this._ctx;
    if (!ctx) return;
    this.panels[this._tab]?.refresh(ctx);
    const names = ['Party', 'Bag', 'Quests', 'Map', 'System'];
    if (this.titleText) this.titleText.text = names[this._tab] ?? '';
    if (this.goldText) this.goldText.text = `<color=${GOLD_COLOR}>${ctx.profile.gold}</color>`;
  }

  private setVisible(on: boolean, instant: boolean): void {
    const g = this.group;
    if (!g) return;
    g.interactable = on;
    g.blocksRaycasts = on;
    if (instant) g.alpha = on ? 1 : 0;
  }
}
