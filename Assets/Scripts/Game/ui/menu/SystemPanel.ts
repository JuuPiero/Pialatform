import { Button, GameObject, MonoBehaviour, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { SIM_HZ } from '../../../Sim/core/math';
import { DIM_COLOR, GOLD_COLOR, playTime } from '../rpgText';
import { onClick } from '../widgets';
import type { MenuContext } from './MenuContext';

/** System tab: save, back to the title screen, and a summary of the save (gold, play time, where it resumes). */
export class SystemPanel extends MonoBehaviour {
  @field(Button) saveButton: Button | null = null;
  @field(Button) titleButton: Button | null = null;
  @field(TextMeshProUGUI) infoText: TextMeshProUGUI | null = null;

  /** Set by the menu's owner (GameRoot). */
  onSave: (() => boolean) | null = null;
  onTitle: (() => void) | null = null;

  private _status = '';
  private _ctx: MenuContext | null = null;

  awake(): void {
    onClick(this.saveButton, () => {
      const ok = this.onSave?.() ?? false;
      this._status = ok ? `<color=${GOLD_COLOR}>Saved.</color>` : `<color=#ff9a8a>Could not save.</color>`;
      if (this._ctx) this.refresh(this._ctx);
    });
    onClick(this.titleButton, () => this.onTitle?.());
  }

  get first(): GameObject | null {
    return this.saveButton?.gameObject ?? null;
  }

  refresh(ctx: MenuContext): void {
    this._ctx = ctx;
    const p = ctx.profile;
    const room = ctx.content.rooms.get(p.room)?.name ?? p.room;
    const lines = [
      `Gold  <color=${GOLD_COLOR}>${p.gold}</color>`,
      `Play time  ${playTime(p.playTicks, SIM_HZ)}`,
      `Resume at  ${room} <color=${DIM_COLOR}>(last shrine)</color>`,
      '',
      `<color=${DIM_COLOR}>The game also saves at every rest shrine and quest update.</color>`,
    ];
    if (this._status) lines.push('', this._status);
    if (this.infoText) this.infoText.text = lines.join('\n');
  }

  /** Called when the menu opens (forgets the last "Saved." note). */
  reset(): void {
    this._status = '';
  }
}
