import { Button, Color, GameObject, Image, MonoBehaviour, RectTransform, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../../i18n/Loc';
import type { ItemDef, StatsDef } from '../../../Sim/content/types';
import { Command } from '../../../Sim/rpg/Command';
import { PartyRpg } from '../../../Sim/rpg/PartyRpg';
import { expToNext, levelCap, memberStats, weaponAtk } from '../../../Sim/rpg/stats';
import { talentPoints, talentSpent, weaponMaxLevel, weaponUpgradeGold, weaponUpgradeItems } from '../../../Sim/rpg/talents';
import { DIM_COLOR, GOLD_COLOR, itemName, pct, stars, substatText } from '../rpgText';
import { TemplateList, child, childImage, childText, onClick, select, selectedIn, setRight, showChild } from '../widgets';
import type { MenuContext, Panel } from './MenuContext';

/**
 * Party tab: the roster (cards: portrait, element, level; active party members first, marked), the highlighted one
 * showcased in the middle, and its level / experience, stat rows, weapon, and the actions — read an experience book, ascend, change weapon, join / leave the
 * active party (the Sim allows that only at a rest shrine or a waypoint). Every action is a Command; the panel
 * re-reads the profile when the menu refreshes it.
 */
export class PartyPanel extends MonoBehaviour implements Panel {
  /** A card Button with children Portrait / Element (Image), Name / Level (text), Stripe, In Party, Selected. */
  @field('gameObject') memberTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) levelText: TextMeshProUGUI | null = null;
  @field(RectTransform) expFill: RectTransform | null = null;
  @field(TextMeshProUGUI) expText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) statsText: TextMeshProUGUI | null = null;
  /** Rows Stat 1..5 (HP, ATK, DEF, crit rate, crit damage), each with Label and Value texts. */
  @field('gameObject') statsRoot: GameObject | null = null;
  /** The highlighted member, large, and the light behind it (tinted by the element). */
  @field(Image) showcase: Image | null = null;
  @field(Image) showcaseGlow: Image | null = null;
  @field(Image) weaponIcon: Image | null = null;
  @field(TextMeshProUGUI) weaponText: TextMeshProUGUI | null = null;
  @field(Button) levelUpButton: Button | null = null;
  @field(Button) ascendButton: Button | null = null;
  @field(Button) weaponButton: Button | null = null;

  @field(Button) upgradeButton: Button | null = null;
  @field(Button) talentButton: Button | null = null;
  @field(Button) formationButton: Button | null = null;
  private _rows: TemplateList | null = null;
  private _member = 0;
  /** Character ids of the rows: the party, then the rest of the roster. */
  private readonly _ids: string[] = [];
  private _ctx: MenuContext | null = null;

  awake(): void {
    if (this.memberTemplate) this._rows = new TemplateList(this.memberTemplate);
    onClick(this.levelUpButton, () => this.levelUp());
    onClick(this.ascendButton, () => this.ascend());
    onClick(this.weaponButton, () => this.nextWeapon());
    onClick(this.upgradeButton, () => this.upgrade());
    onClick(this.talentButton, () => this._ctx?.openTalents(this.memberId));
    onClick(this.formationButton, () => this.toggleFormation());
  }

  get first(): GameObject | null {
    return this._rows?.items[this._member] ?? null;
  }

  /** Rebuilds the panel from the profile. */
  refresh(ctx: MenuContext): void {
    this._ctx = ctx;
    const ids = this._ids;
    ids.length = 0;
    for (const id of ctx.profile.party) ids.push(id);
    for (const m of ctx.profile.members) if (ids.indexOf(m.id) < 0) ids.push(m.id);
    const rows = this._rows?.show(ids.length) ?? [];
    for (let i = 0; i < ids.length; i++) {
      const m = ctx.profile.member(ids[i]);
      const row = rows[i];
      const inParty = ctx.profile.party.indexOf(ids[i]) >= 0;
      if (m) {
        const def = ctx.content.character(m.id);
        const name = childText(row, 'Name');
        if (name) name.text = def.name;
        const level = childText(row, 'Level');
        if (level) level.text = `Lv. ${m.level}`;
        const portrait = childImage(row, 'Portrait');
        if (portrait) {
          portrait.sprite = ctx.art?.portrait(m.id) ?? null;
          portrait.color = new Color(1, 1, 1, inParty ? 1 : 0.55);
        }
        const element = childImage(row, 'Element');
        if (element) element.sprite = ctx.art?.elementIcon(def.element) ?? null;
        const stripe = childImage(row, 'Stripe');
        if (stripe && ctx.art) stripe.color = ctx.art.elementColor(def.element);
        showChild(row, 'In Party', inParty);
      }
      const index = i;
      onClick(rows[i].getComponent(Button), () => {
        this._member = index;
        select(this.levelUpButton?.gameObject ?? null);
      });
    }
    this._member = Math.min(this._member, Math.max(0, ids.length - 1));
    this.showMember();
  }

  /** Follows the highlighted member row. */
  update(): void {
    const rows = this._rows?.items;
    if (!rows || !this._ctx) return;
    const sel = selectedIn(this.gameObject);
    const i = sel ? rows.indexOf(sel) : -1;
    if (i >= 0 && i !== this._member) {
      this._member = i;
      this.showMember();
    }
  }

  private get memberId(): string {
    return this._ids[this._member] ?? '';
  }

  private showMember(): void {
    const ctx = this._ctx;
    const id = this.memberId;
    const m = ctx?.profile.member(id);
    if (!ctx || !m) return;
    const { content, profile } = ctx;
    const def = content.character(id);
    const cap = levelCap(content, m);
    const asc = content.progression.ascensions;
    if (this.nameText) this.nameText.text = `${def.name}  <size=70%><color=${DIM_COLOR}>${tr(def.element)} · ${tr(def.weaponType)}</color></size>`;
    if (this.levelText) this.levelText.text = `Lv. ${m.level} <color=${DIM_COLOR}>/ ${cap}</color>   ${stars(m.ascension)}<color=#5a524a>${stars(asc.length - m.ascension)}</color>`;
    const need = m.level < content.progression.maxLevel ? expToNext(content, m.level) : 0;
    setRight(this.expFill, need > 0 ? m.exp / need : 1);
    if (this.expText) this.expText.text = need > 0 ? `${m.exp} / ${need} EXP` : 'MAX';
    this.showStats(memberStats(content, profile, id));
    const rows = this._rows?.items ?? [];
    for (let i = 0; i < rows.length; i++) showChild(rows[i], 'Selected', i === this._member);
    if (this.showcase) this.showcase.sprite = ctx.art?.portrait(id) ?? null;
    if (this.showcaseGlow && ctx.art) {
      const c = ctx.art.elementColor(def.element);
      this.showcaseGlow.color = new Color(c.r, c.g, c.b, 0.3);
    }
    const wp = profile.weapon(m.weapon);
    const item = wp ? content.items.get(wp.item) : undefined;
    if (this.weaponIcon) {
      this.weaponIcon.gameObject.setActive(!!item);
      if (item) this.weaponIcon.sprite = ctx.art?.icon(item.icon) ?? null;
    }
    if (this.weaponText) this.weaponText.text = item && wp ? weaponLine(item, wp.level, weaponMaxLevel(content, item)) : tr('No weapon');
    // action labels say what they will cost
    const book = this.bookFor();
    setLabel(this.levelUpButton, book ? `${trf('Read {0}', book.name)} <color=${DIM_COLOR}>×${profile.count(book.id)}</color>` : `<color=${DIM_COLOR}>${tr('No EXP books')}</color>`);
    const next = asc[m.ascension];
    setLabel(
      this.ascendButton,
      next ? `${tr('Ascend')} <size=80%><color=${DIM_COLOR}>Lv. ${next.level} · <color=${GOLD_COLOR}>${next.gold}</color>g${next.items.map((it) => ` · ${content.item(it.item).name} ×${it.count}`).join('')}</color></size>` : `<color=${DIM_COLOR}>${tr('Fully ascended')}</color>`,
    );
    setLabel(this.weaponButton, this.weaponsOfType().length > 1 ? tr('Change weapon') : `<color=${DIM_COLOR}>${tr('No other weapon')}</color>`);
    const left = talentPoints(content, m) - talentSpent(content, m);
    const party = profile.party;
    const inParty = party.indexOf(id) >= 0;
    setLabel(
      this.formationButton,
      inParty
        ? party.length > 1 ? tr('Leave party') : `<color=${DIM_COLOR}>${tr('Last member')}</color>`
        : party.length < PartyRpg.PARTY_SIZE ? tr('Join party') : `<color=${DIM_COLOR}>${tr('Party full')}</color>`,
    );
    setLabel(this.talentButton, `${tr('Talents')}  <color=${left > 0 ? GOLD_COLOR : DIM_COLOR}>${trf(left === 1 ? '{0} point left' : '{0} points left', `${left}`)}</color>`);
    if (item && wp) {
      const cap = weaponMaxLevel(content, item);
      const cost = weaponUpgradeItems(content, wp.level).map((it) => {
        const have = profile.count(it.item);
        return ` · <color=${have >= it.count ? DIM_COLOR : '#ff8a7a'}>${content.item(it.item).name} ${it.count} (${have})</color>`;
      });
      const gold = weaponUpgradeGold(content, wp.level);
      setLabel(
        this.upgradeButton,
        wp.level < cap
          ? `${tr('Upgrade')} <size=80%><color=${DIM_COLOR}>Lv. ${wp.level + 1} · <color=${profile.gold >= gold ? GOLD_COLOR : '#ff8a7a'}>${gold}</color>g${cost.join('')}</color></size>`
          : `<color=${DIM_COLOR}>${tr('Max level')}</color>`,
      );
    } else setLabel(this.upgradeButton, `<color=${DIM_COLOR}>${tr('No weapon')}</color>`);
  }

  private showStats(s: StatsDef): void {
    const labels = ['HP', 'ATK', 'DEF', tr('Crit Rate'), tr('Crit DMG')];
    const values = [`${s.hp}`, `${s.atk}`, `${s.def}`, pct(s.critRate), pct(s.critDmg)];
    for (let i = 0; i < labels.length; i++) {
      const row = child(this.statsRoot, `Stat ${i + 1}`);
      const label = childText(row, 'Label');
      if (label) label.text = labels[i];
      const value = childText(row, 'Value');
      if (value) value.text = values[i];
    }
  }

  /** The smallest experience book owned (wastes the least at a cap). */
  private bookFor(): ItemDef | null {
    const ctx = this._ctx;
    if (!ctx) return null;
    let best: ItemDef | null = null;
    for (const [id, n] of ctx.profile.items) {
      const it = ctx.content.items.get(id);
      if (n > 0 && it?.exp && (!best || it.exp < best.exp!)) best = it;
    }
    return best;
  }

  /** Owned weapons the member can hold (uids, inventory order). */
  private weaponsOfType(): number[] {
    const ctx = this._ctx;
    const m = ctx?.profile.member(this.memberId);
    if (!ctx || !m) return [];
    const type = ctx.content.character(m.id).weaponType;
    return ctx.profile.weapons.filter((w) => ctx.content.items.get(w.item)?.weapon?.type === type).map((w) => w.uid);
  }

  /** The highlighted member joins / leaves the active party (denied away from a rest point: the Sim says why). */
  private toggleFormation(): void {
    const ctx = this._ctx;
    if (!ctx) return;
    const id = this.memberId;
    const party = ctx.profile.party;
    const next: string[] = [];
    if (party.indexOf(id) >= 0) {
      if (party.length < 2) return;
      for (const p of party) if (p !== id) next.push(p);
    } else {
      if (party.length >= PartyRpg.PARTY_SIZE) return;
      for (const p of party) next.push(p);
      next.push(id);
    }
    ctx.send(new Command('setParty', '', '', 0, next));
  }

  private levelUp(): void {
    const book = this.bookFor();
    if (book) this._ctx?.send(new Command('levelUp', this.memberId, book.id, 1));
  }

  private upgrade(): void {
    const m = this._ctx?.profile.member(this.memberId);
    if (m && m.weapon) this._ctx?.send(new Command('upgradeWeapon', this.memberId, '', m.weapon));
  }

  private ascend(): void {
    this._ctx?.send(new Command('ascend', this.memberId));
  }

  private nextWeapon(): void {
    // the next one after the equipped weapon, round the list
    const list = this.weaponsOfType();
    const m = this._ctx?.profile.member(this.memberId);
    if (!m || list.length < 2) return;
    this._ctx?.send(new Command('equip', this.memberId, '', list[(list.indexOf(m.weapon) + 1) % list.length]));
  }
}

function weaponLine(item: ItemDef, level: number, cap: number): string {
  const w = item.weapon!;
  const sub = substatText(w.substat, w.substatValue);
  return `${itemName(item)}  <color=${DIM_COLOR}>Lv. ${level} / ${cap}</color>\nATK ${weaponAtk(item, level)}${sub ? `   ${sub}` : ''}`;
}

function setLabel(b: Button | null, text: string): void {
  const t = b?.gameObject.getComponentInChildren(TextMeshProUGUI);
  if (t) t.text = text;
}
