import { Button, Color, GameObject, Image, MonoBehaviour, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../../i18n/Loc';
import type { PlayerActor } from '../../../Sim/actors/PlayerActor';
import type { ItemDef } from '../../../Sim/content/types';
import { Command } from '../../../Sim/rpg/Command';
import { weaponAtk } from '../../../Sim/rpg/stats';
import { DIM_COLOR, itemName, rarityColor, stars, substatText } from '../rpgText';
import { TemplateList, childImage, childText, onClick, select, selectedIn, showChild } from '../widgets';
import type { MenuContext, Panel } from './MenuContext';

/** One bag entry: a stack of an item, or one weapon instance. */
class Entry {
  constructor(
    readonly item: ItemDef,
    readonly count: number,
    /** Weapon instance uid (0 = a stack). */
    readonly uid = 0,
  ) {}
}

/** Display order of the categories. */
const CATEGORY_ORDER = ['weapon', 'consumable', 'material', 'quest'];

/**
 * Bag tab: a grid of slots (Grid Layout Group) — weapons one by one, other items stacked — and the highlighted
 * entry's details. Consumables can be used: on the party member who needs it most (lowest health, or a fallen
 * one for a reviving item).
 */
export class BagPanel extends MonoBehaviour implements Panel {
  /** A card Button with children Icon (Image), Count (text), Stripe (rarity color) and Selected. */
  @field('gameObject') slotTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) infoText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) descriptionText: TextMeshProUGUI | null = null;
  @field(Button) useButton: Button | null = null;
  @field(TextMeshProUGUI) emptyText: TextMeshProUGUI | null = null;
  /** The highlighted entry's icon, large, in the detail card. */
  @field(Image) detailIcon: Image | null = null;

  private _rows: TemplateList | null = null;
  private _entries: Entry[] = [];
  private _index = 0;
  private _ctx: MenuContext | null = null;

  awake(): void {
    if (this.slotTemplate) this._rows = new TemplateList(this.slotTemplate);
    onClick(this.useButton, () => this.use());
  }

  get first(): GameObject | null {
    return this._rows?.items[this._index] ?? null;
  }

  refresh(ctx: MenuContext): void {
    this._ctx = ctx;
    this._entries = entriesOf(ctx);
    const rows = this._rows?.show(this._entries.length) ?? [];
    for (let i = 0; i < this._entries.length; i++) {
      const e = this._entries[i];
      const icon = childImage(rows[i], 'Icon');
      if (icon) icon.sprite = ctx.art?.icon(e.item.icon) ?? null;
      const label = childText(rows[i], 'Count');
      if (label) label.text = e.uid ? `Lv. ${ctx.profile.weapon(e.uid)?.level ?? 1}` : `${e.count}`;
      const stripe = childImage(rows[i], 'Stripe');
      if (stripe) stripe.color = Color.fromHex(rarityColor(e.item.rarity));
      const index = i;
      onClick(rows[i].getComponent(Button), () => {
        this._index = index;
        const b = this.useButton;
        if (b && b.gameObject.activeSelf && b.interactable) select(b.gameObject);
      });
    }
    this.emptyText?.gameObject.setActive(this._entries.length === 0);
    this._index = Math.min(this._index, Math.max(0, this._entries.length - 1));
    this.showEntry();
  }

  update(): void {
    const rows = this._rows?.items;
    if (!rows || !this._ctx) return;
    const sel = selectedIn(this.gameObject);
    const i = sel ? rows.indexOf(sel) : -1;
    if (i >= 0 && i !== this._index) {
      this._index = i;
      this.showEntry();
    }
  }

  private showEntry(): void {
    const ctx = this._ctx;
    const e = this._entries[this._index];
    if (this.nameText) this.nameText.text = e ? itemName(e.item) : '';
    if (this.infoText) this.infoText.text = e ? infoLine(ctx!, e) : '';
    if (this.descriptionText) this.descriptionText.text = e ? e.item.description : '';
    if (this.detailIcon) {
      this.detailIcon.sprite = e ? (ctx?.art?.icon(e.item.icon) ?? null) : null;
      this.detailIcon.gameObject.setActive(!!e);
    }
    const rows = this._rows?.items ?? [];
    for (let i = 0; i < rows.length; i++) showChild(rows[i], 'Selected', i === this._index);
    const target = e && ctx ? this.useTarget(e.item) : null;
    const b = this.useButton;
    if (b) {
      b.gameObject.setActive(!!e?.item.consumable);
      b.interactable = target !== null;
      const t = b.gameObject.getComponentInChildren(TextMeshProUGUI);
      if (t) t.text = target ? trf('Use on {0}', target.def.name) : `<color=${DIM_COLOR}>${tr('No one needs it')}</color>`;
    }
  }

  /** Who a consumable would go to: a fallen member if it revives, else the lowest health ratio below full. */
  private useTarget(item: ItemDef): PlayerActor | null {
    const c = item.consumable;
    const ctx = this._ctx;
    if (!c || !ctx) return null;
    let best: PlayerActor | null = null;
    let bestRatio = 1;
    for (const a of ctx.party.members) {
      if (a.dead) {
        if (c.revive) return a;
        continue;
      }
      const r = a.maxHp > 0 ? a.hp / a.maxHp : 1;
      if (r < bestRatio) {
        best = a;
        bestRatio = r;
      }
    }
    return best;
  }

  private use(): void {
    const e = this._entries[this._index];
    const target = e ? this.useTarget(e.item) : null;
    if (e && target) this._ctx?.send(new Command('use', target.def.id, e.item.id));
  }
}

function entriesOf(ctx: MenuContext): Entry[] {
  const list: Entry[] = [];
  for (const w of ctx.profile.weapons) {
    const it = ctx.content.items.get(w.item);
    if (it) list.push(new Entry(it, 1, w.uid));
  }
  for (const [id, n] of ctx.profile.items) {
    const it = ctx.content.items.get(id);
    if (it && n > 0) list.push(new Entry(it, n));
  }
  const rank = (e: Entry): number => {
    const i = CATEGORY_ORDER.indexOf(e.item.category);
    return i < 0 ? CATEGORY_ORDER.length : i;
  };
  return list.sort((a, b) => rank(a) - rank(b) || b.item.rarity - a.item.rarity || (a.item.name < b.item.name ? -1 : a.item.name > b.item.name ? 1 : a.uid - b.uid));
}

function infoLine(ctx: MenuContext, e: Entry): string {
  const it = e.item;
  const head = `<color=${rarityColor(it.rarity)}>${stars(it.rarity)}</color>  <color=${DIM_COLOR}>${tr(it.category)}</color>`;
  if (e.uid) {
    const w = ctx.profile.weapon(e.uid)!;
    const holder = ctx.profile.holderOf(e.uid);
    const sub = substatText(it.weapon!.substat, it.weapon!.substatValue);
    const who = holder ? `   <color=${DIM_COLOR}>${trf('held by {0}', ctx.content.character(holder.id).name)}</color>` : '';
    return `${head}\nATK ${weaponAtk(it, w.level)}${sub ? `   ${sub}` : ''}${who}`;
  }
  const extra = it.exp ? `\n${trf('+{0} EXP when read', `${it.exp}`)}` : it.value > 0 ? `\n${trf('Sells for {0} gold', `${it.value}`)}` : '';
  return `${head}   ×${e.count}${extra}`;
}
