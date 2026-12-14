import { Button, Color, GameObject, Image, MonoBehaviour, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../../i18n/Loc';
import type { ActionDef } from '../../../Sim/content/types';
import { Command } from '../../../Sim/rpg/Command';
import { DIM_COLOR, GOLD_COLOR, objectiveLine, rarityColor } from '../rpgText';
import { TemplateList, childImage, childText, onClick, selectedIn, showChild } from '../widgets';
import type { MenuContext, Panel } from './MenuContext';

/**
 * Quests tab: active quests (main first), then finished ones; the highlighted quest's description, current
 * objective and finished steps, its rewards (cards) and a bar saying whether it is tracked. Submit on a quest tracks
 * it on the HUD.
 */
export class QuestPanel extends MonoBehaviour implements Panel {
  /** A Button with a TextMeshProUGUI child. */
  @field('gameObject') questTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) descriptionText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) stepsText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) emptyText: TextMeshProUGUI | null = null;
  /** A reward card (Icon, Count, Stripe), copied per reward; the header above the row. */
  @field('gameObject') rewardTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) rewardsHeader: TextMeshProUGUI | null = null;
  @field(Image) trackBar: Image | null = null;
  @field(TextMeshProUGUI) trackText: TextMeshProUGUI | null = null;
  trackColor = new Color(0.62, 0.52, 0.3, 0.9);
  trackedColor = new Color(0.2, 0.3, 0.42, 0.85);

  private _rows: TemplateList | null = null;
  private _rewards: TemplateList | null = null;
  private _ids: string[] = [];
  private _index = 0;
  private _ctx: MenuContext | null = null;

  awake(): void {
    if (this.questTemplate) this._rows = new TemplateList(this.questTemplate);
    if (this.rewardTemplate) this._rewards = new TemplateList(this.rewardTemplate);
  }

  get first(): GameObject | null {
    return this._rows?.items[this._index] ?? null;
  }

  refresh(ctx: MenuContext): void {
    this._ctx = ctx;
    const { content, profile } = ctx;
    const rank = (id: string): number => (profile.quest(id)!.done ? 2 : content.quest(id).category === 'main' ? 0 : 1);
    this._ids = profile.quests.map((q) => q.id).sort((a, b) => rank(a) - rank(b));
    const rows = this._rows?.show(this._ids.length) ?? [];
    for (let i = 0; i < this._ids.length; i++) {
      const id = this._ids[i];
      const def = content.quest(id);
      const done = profile.quest(id)!.done;
      const label = rows[i].getComponentInChildren(TextMeshProUGUI);
      const mark = profile.tracked === id ? `<color=${GOLD_COLOR}>◆</color> ` : '';
      const kind = `<size=72%><color=${DIM_COLOR}>${tr(def.category === 'main' ? 'Main quest' : 'Side quest')}${done ? ` · ${tr('Complete')}` : ''}</color></size>`;
      if (label) label.text = done ? `<color=${DIM_COLOR}>${def.name}</color>\n${kind}` : `${mark}${def.name}\n${kind}`;
      onClick(rows[i].getComponent(Button), () => {
        if (!done) ctx.send(new Command('track', '', id));
      });
    }
    this.emptyText?.gameObject.setActive(this._ids.length === 0);
    this._index = Math.min(this._index, Math.max(0, this._ids.length - 1));
    this.showQuest();
  }

  update(): void {
    const rows = this._rows?.items;
    if (!rows || !this._ctx) return;
    const sel = selectedIn(this.gameObject);
    const i = sel ? rows.indexOf(sel) : -1;
    if (i >= 0 && i !== this._index) {
      this._index = i;
      this.showQuest();
    }
  }

  private showQuest(): void {
    const ctx = this._ctx;
    const id = this._ids[this._index];
    const q = id ? ctx?.profile.quest(id) : null;
    if (!ctx || !id || !q) {
      if (this.nameText) this.nameText.text = '';
      if (this.descriptionText) this.descriptionText.text = '';
      if (this.stepsText) this.stepsText.text = '';
      this._rewards?.show(0);
      this.rewardsHeader?.gameObject.setActive(false);
      this.trackBar?.gameObject.setActive(false);
      return;
    }
    const def = ctx.content.quest(id);
    if (this.nameText) this.nameText.text = def.name;
    if (this.descriptionText) this.descriptionText.text = def.description;
    const lines: string[] = [];
    for (let s = 0; s < Math.min(q.step, def.steps.length); s++) lines.push(`<color=${DIM_COLOR}>✓ ${def.steps[s].text}</color>`);
    if (q.done) lines.push(`<color=${GOLD_COLOR}>${tr('Complete')}</color>`);
    else lines.push(`◆ ${objectiveLine(ctx.content, ctx.profile, id)}`);
    if (this.stepsText) this.stepsText.text = lines.join('\n');
    const rows = this._rows?.items ?? [];
    for (let i = 0; i < rows.length; i++) showChild(rows[i], 'Selected', i === this._index);
    this.showRewards(ctx, def.rewards);
    const tracked = ctx.profile.tracked === id;
    if (this.trackBar) {
      this.trackBar.gameObject.setActive(!q.done);
      this.trackBar.color = tracked ? this.trackedColor : this.trackColor;
    }
    if (this.trackText) this.trackText.text = tracked ? tr('Tracked on screen') : tr('Submit: track this quest');
  }

  /** Reward cards: gold, experience, items ('give'). */
  private showRewards(ctx: MenuContext, rewards: ActionDef[]): void {
    let n = 0;
    for (const r of rewards) if (r.type === 'gold' || r.type === 'exp' || (r.type === 'give' && r.id && ctx.content.items.get(r.id))) n++;
    const cards = this._rewards?.show(n) ?? [];
    let k = 0;
    for (const r of rewards) {
      const item = r.type === 'give' && r.id ? ctx.content.items.get(r.id) : undefined;
      if (r.type !== 'gold' && r.type !== 'exp' && !item) continue;
      const card = cards[k++];
      const icon = childImage(card, 'Icon');
      if (icon) icon.sprite = ctx.art?.icon(item ? item.icon : r.type) ?? null;
      const count = childText(card, 'Count');
      if (count) count.text = `${r.value ?? 1}`;
      const stripe = childImage(card, 'Stripe');
      if (stripe) stripe.color = Color.fromHex(rarityColor(item ? item.rarity : r.type === 'gold' ? 3 : 4));
    }
    this.rewardsHeader?.gameObject.setActive(n > 0);
  }
}
