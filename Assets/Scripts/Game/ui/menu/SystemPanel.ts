import { Application, Button, GameObject, MonoBehaviour, RuntimePlatform, field, instantiate } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../../i18n/Loc';
import { SIM_HZ } from '../../../Sim/core/math';
import { DIM_COLOR, GOLD_COLOR, playTime } from '../rpgText';
import { onClick } from '../widgets';
import type { MenuContext, Panel } from './MenuContext';

/**
 * System tab: save, back to the title screen, quit (desktop builds only: a copy of the title button), and a summary of the save (gold, play time, where it resumes). */
export class SystemPanel extends MonoBehaviour implements Panel {
  @field(Button) saveButton: Button | null = null;
  @field(Button) titleButton: Button | null = null;
  @field(TextMeshProUGUI) infoText: TextMeshProUGUI | null = null;

  /** Set by the menu's owner (GameRoot). */
  onSave: (() => boolean) | null = null;
  onTitle: (() => void) | null = null;
  onSettings: (() => void) | null = null;

  private _status = '';
  private _ctx: MenuContext | null = null;

  awake(): void {
    onClick(this.saveButton, () => {
      const ok = this.onSave ? this.onSave() : false;
      this._status = ok ? `<color=${GOLD_COLOR}>${tr('Saved.')}</color>` : `<color=#ff9a8a>${tr('Could not save.')}</color>`;
      if (this._ctx) this.refresh(this._ctx);
    });
    onClick(this.titleButton, () => this.onTitle?.());
    if (this.titleButton) {
      // Settings above Back to Title (a copy of that button)
      const parent = this.titleButton.transform.parent;
      const go = instantiate(this.titleButton.gameObject, parent);
      go.name = 'Settings Button';
      go.transform.setSiblingIndex(this.titleButton.transform.getSiblingIndex());
      const label = go.getComponentInChildren(TextMeshProUGUI);
      if (label) label.text = tr('Settings');
      onClick(go.getComponent(Button), () => this.onSettings?.());
    }
    if (isDesktop() && this.titleButton) {
      // desktop: Quit game under Back to Title (saves first, like the title button)
      const go = instantiate(this.titleButton.gameObject, this.titleButton.transform.parent);
      go.name = 'Quit Button';
      const label = go.getComponentInChildren(TextMeshProUGUI);
      if (label) label.text = tr('Quit game');
      onClick(go.getComponent(Button), () => {
        this.onSave?.();
        Application.quit();
      });
    }
  }

  get first(): GameObject | null {
    return this.saveButton?.gameObject ?? null;
  }

  refresh(ctx: MenuContext): void {
    this._ctx = ctx;
    const p = ctx.profile;
    const room = ctx.content.rooms.get(p.room)?.name ?? p.room;
    const lines = [
      `${tr('Gold')}  <color=${GOLD_COLOR}>${p.gold}</color>`,
      `${tr('Play time')}  ${playTime(p.playTicks, SIM_HZ)}`,
      `${tr('Resume at')}  ${room} <color=${DIM_COLOR}>${tr('(last shrine)')}</color>`,
      '',
      `<color=${DIM_COLOR}>${tr('The game also saves at every rest shrine and quest update.')}</color>`,
    ];
    if (this._status) lines.push('', this._status);
    if (this.infoText) this.infoText.text = lines.join('\n');
  }

  /** Called when the menu opens (forgets the last "Saved." note). */
  reset(): void {
    this._status = '';
  }
}

function isDesktop(): boolean {
  const p = Application.platform;
  return p === RuntimePlatform.WindowsPlayer || p === RuntimePlatform.OSXPlayer || p === RuntimePlatform.LinuxPlayer;
}
