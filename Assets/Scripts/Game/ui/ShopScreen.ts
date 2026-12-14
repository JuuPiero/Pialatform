import { Button, CanvasGroup, Color, EventSystem, GameObject, Image, MonoBehaviour, Sprite, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../i18n/Loc';
import type { ItemDef } from '../../Sim/content/types';
import { Command } from '../../Sim/rpg/Command';
import { AudioDirector } from '../audio/AudioDirector';
import type { MenuContext } from './menu/MenuContext';
import { DIM_COLOR, GOLD_COLOR, itemName } from './rpgText';
import { TabStrip, TemplateList, onClick, select, selectedIn } from './widgets';

/** A row of the list: an item and its price (buy) or value (sell). */
class Row {
  constructor(
    readonly item: ItemDef,
    readonly price: number,
  ) {}
}

/**
 * A shop opened by a dialogue (PartyRpg.shop): Buy / Sell lists, one item per Submit or click, the details of the
 * highlighted row. Prices and stock are the Sim's (ShopDef, ItemDef.value); this only sends buy / sell commands.
 */
export class ShopScreen extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(TextMeshProUGUI) titleText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) goldText: TextMeshProUGUI | null = null;
  @field(Button) buyTab: Button | null = null;
  @field(Button) sellTab: Button | null = null;
  /** The look of the current Buy / Sell tab (the other keeps its own sprite) and the label colors. */
  @field(Sprite) tabSelectedSprite: Sprite | null = null;
  tabLabelColor = new Color(1, 0.97, 0.9, 1);
  /** Tint of the tab Images, and of the current one. */
  tabImageColor = new Color(0.22, 0.27, 0.38, 0.9);
  tabSelectedImageColor = new Color(1, 1, 1, 1);
  tabSelectedLabelColor = new Color(0.2, 0.15, 0.12, 1);
  @field(Button) closeButton: Button | null = null;
  /** A Button with an Image child (icon) and two TextMeshProUGUI children (name, price). */
  @field('gameObject') rowTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) detailText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) emptyText: TextMeshProUGUI | null = null;
  fadeSpeed = 10;

  private _rows: TemplateList | null = null;
  private _list: Row[] = [];
  private _selling = false;
  private _index = 0;
  private _shop = '';
  private _ctx: MenuContext | null = null;
  private _dirty = false;
  private _tabStrip: TabStrip | null = null;

  awake(): void {
    if (this.rowTemplate) this._rows = new TemplateList(this.rowTemplate);
    this._tabStrip = new TabStrip([this.buyTab, this.sellTab], this.tabSelectedSprite, this.tabLabelColor, this.tabSelectedLabelColor, this.tabImageColor, this.tabSelectedImageColor);
    onClick(this.buyTab, () => this.setMode(false));
    onClick(this.sellTab, () => this.setMode(true));
    onClick(this.closeButton, () => this.close());
    if (this.group) {
      this.group.alpha = 0;
      this.group.interactable = this.group.blocksRaycasts = false;
    }
  }

  get isOpen(): boolean {
    return this._shop !== '';
  }

  markDirty(): void {
    this._dirty = true;
  }

  /** Per frame with the party's open shop ('' = closed). `cancel` = the Cancel button was pressed. */
  present(shop: string, ctx: MenuContext, cancel: boolean): void {
    if (shop !== this._shop) {
      this._shop = shop;
      this._ctx = ctx;
      if (this.group) this.group.interactable = this.group.blocksRaycasts = shop !== '';
      if (shop) {
        AudioDirector.current?.playKey('ui.open');
        this._selling = false;
        this._index = 0;
        this.rebuild();
        select(this._rows?.items[0] ?? this.closeButton?.gameObject ?? null);
      }
    }
    const g = this.group;
    if (g) {
      const target = shop ? 1 : 0;
      g.alpha += Math.sign(target - g.alpha) * Math.min(Math.abs(target - g.alpha), Time.unscaledDeltaTime * this.fadeSpeed);
    }
    if (!shop) return;
    this._ctx = ctx;
    if (cancel) {
      this.close();
      return;
    }
    if (this._dirty) {
      this._dirty = false;
      this.rebuild();
    }
    const rows = this._rows?.items ?? [];
    const sel = selectedIn(this.gameObject);
    const i = sel ? rows.indexOf(sel) : -1;
    if (i >= 0 && i !== this._index) {
      this._index = i;
      this.showDetail();
    }
    const cur = EventSystem.current?.currentSelectedGameObject ?? null;
    if (!cur || !cur.activeInHierarchy || !sel) select(rows.find((r) => r.activeSelf) ?? this.closeButton?.gameObject ?? null);
  }

  private setMode(selling: boolean): void {
    if (this._selling === selling) return;
    this._selling = selling;
    this._index = 0;
    AudioDirector.current?.playKey('ui.move');
    this.rebuild();
  }

  private close(): void {
    AudioDirector.current?.playKey('ui.close');
    this._ctx?.send(new Command('closeShop'));
  }

  private rebuild(): void {
    const ctx = this._ctx;
    if (!ctx || !this._shop) return;
    const { content, profile } = ctx;
    const shop = content.shop(this._shop);
    if (this.titleText) this.titleText.text = shop.name;
    this._tabStrip?.show(this._selling ? 1 : 0);
    if (this.goldText) this.goldText.text = `<color=${GOLD_COLOR}>${profile.gold}</color>`;
    if (this._selling) {
      const list: Row[] = [];
      for (const id of Array.from(profile.items.keys())) {
        const it = content.items.get(id);
        if (it && profile.items.get(id)! > 0 && it.value > 0 && it.category !== 'quest' && !it.weapon) list.push(new Row(it, it.value));
      }
      this._list = list;
    } else this._list = shop.stock.map((s) => new Row(content.item(s.item), s.price));
    const rows = this._rows?.show(this._list.length) ?? [];
    for (let i = 0; i < this._list.length; i++) {
      const r = this._list[i];
      const icon = rows[i].getComponentsInChildren(Image).find((img) => img.gameObject !== rows[i]);
      if (icon) icon.sprite = ctx.art?.icon(r.item.icon) ?? null;
      const texts = rows[i].getComponentsInChildren(TextMeshProUGUI);
      if (texts[0]) texts[0].text = `${itemName(r.item)}${this._selling ? `  <color=${DIM_COLOR}>×${profile.count(r.item.id)}</color>` : ''}`;
      const afford = this._selling || profile.gold >= r.price;
      if (texts[1]) texts[1].text = `<color=${afford ? GOLD_COLOR : '#ff9a8a'}>${r.price}</color>`;
      const index = i;
      onClick(rows[i].getComponent(Button), () => this.trade(index));
    }
    if (this.emptyText) {
      this.emptyText.gameObject.setActive(this._list.length === 0);
      this.emptyText.text = tr(this._selling ? 'Nothing to sell.' : 'Sold out.');
    }
    this._index = Math.min(this._index, Math.max(0, this._list.length - 1));
    this.showDetail();
  }

  private showDetail(): void {
    const ctx = this._ctx;
    const r = this._list[this._index];
    if (!this.detailText) return;
    if (!ctx || !r) {
      this.detailText.text = '';
      return;
    }
    const owned = r.item.weapon ? ctx.profile.weapons.filter((w) => w.item === r.item.id).length : ctx.profile.count(r.item.id);
    this.detailText.text = `${itemName(r.item)}\n<color=${DIM_COLOR}>${trf('Owned {0}', `${owned}`)}</color>\n\n${r.item.description}`;
  }

  private trade(i: number): void {
    const r = this._list[i];
    const ctx = this._ctx;
    if (!r || !ctx) return;
    if (!this._selling && ctx.profile.gold < r.price) {
      AudioDirector.current?.playKey('ui.denied');
      return;
    }
    AudioDirector.current?.playKey('ui.trade');
    ctx.send(new Command(this._selling ? 'sell' : 'buy', '', r.item.id, 1));
  }
}
