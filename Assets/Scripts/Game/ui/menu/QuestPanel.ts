import { Button, GameObject, MonoBehaviour, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../../i18n/Loc';
import { Command } from '../../../Sim/rpg/Command';
import { DIM_COLOR, GOLD_COLOR, objectiveLine } from '../rpgText';
import { TemplateList, onClick, selectedIn } from '../widgets';
import type { MenuContext, Panel } from './MenuContext';

/**
 * Quests tab: active quests (main first), then finished ones; the highlighted quest's description, current
 * objective and finished steps. Submit on a quest tracks it on the HUD.
 */
export class QuestPanel extends MonoBehaviour implements Panel {
  /** A Button with a TextMeshProUGUI child. */
  @field('gameObject') questTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) descriptionText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) stepsText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) emptyText: TextMeshProUGUI | null = null;

  private _rows: TemplateList | null = null;
  private _ids: string[] = [];
  private _index = 0;
  private _ctx: MenuContext | null = null;

  awake(): void {
    if (this.questTemplate) this._rows = new TemplateList(this.questTemplate);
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
      const mark = profile.tracked === id ? `<color=${GOLD_COLOR}>◆</color> ` : '   ';
      if (label) label.text = done ? `   <color=${DIM_COLOR}>${def.name}</color>` : `${mark}${def.name}`;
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
      return;
    }
    const def = ctx.content.quest(id);
    if (this.nameText) this.nameText.text = `${def.name}  <size=65%><color=${DIM_COLOR}>${tr(def.category === 'main' ? 'Main quest' : 'Side quest')}</color></size>`;
    if (this.descriptionText) this.descriptionText.text = def.description;
    const lines: string[] = [];
    for (let s = 0; s < Math.min(q.step, def.steps.length); s++) lines.push(`<color=${DIM_COLOR}>✓ ${def.steps[s].text}</color>`);
    if (q.done) lines.push(`<color=${GOLD_COLOR}>${tr('Complete')}</color>`);
    else lines.push(`◆ ${objectiveLine(ctx.content, ctx.profile, id)}`);
    if (!q.done) lines.push(ctx.profile.tracked === id ? `\n<color=${DIM_COLOR}>${tr('Tracked on screen')}</color>` : `\n<color=${DIM_COLOR}>${tr('Submit: track this quest')}</color>`);
    if (this.stepsText) this.stepsText.text = lines.join('\n');
  }
}
