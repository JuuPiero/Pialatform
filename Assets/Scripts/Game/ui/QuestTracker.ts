import { CanvasGroup, Color, MonoBehaviour, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import type { ContentDB } from '../../Sim/content/ContentDB';
import type { Profile } from '../../Sim/rpg/Profile';
import { objectiveLine } from './rpgText';

/**
 * The tracked quest on the HUD (top right): its name and current objective with progress. Rebuilds its text only
 * when what it shows changes; pulses briefly on a change so new objectives get noticed.
 */
export class QuestTracker extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(TextMeshProUGUI) titleText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) objectiveText: TextMeshProUGUI | null = null;
  /** Seconds of the highlight after a change. */
  pulseTime = 1.2;
  fadeSpeed = 4;

  private _shown = '';
  private _pulse = 0;
  private readonly _c = new Color(1, 1, 1, 1);

  present(profile: Profile | null, content: ContentDB, hidden: boolean): void {
    const id = profile?.tracked ?? '';
    const def = id ? content.quests.get(id) : undefined;
    const line = profile && def ? objectiveLine(content, profile, id) : '';
    const key = `${id}|${line}`;
    if (key !== this._shown) {
      this._shown = key;
      if (this.titleText) this.titleText.text = def ? def.name : '';
      if (this.objectiveText) this.objectiveText.text = line ? `◆ ${line}` : '';
      if (line) this._pulse = this.pulseTime;
    }
    const dt = Time.unscaledDeltaTime;
    this._pulse = Math.max(0, this._pulse - dt);
    const g = this.group;
    if (g) {
      const target = line && !hidden ? 1 : 0;
      g.alpha += Math.sign(target - g.alpha) * Math.min(Math.abs(target - g.alpha), dt * this.fadeSpeed);
    }
    if (this.titleText) {
      const k = this._pulse / this.pulseTime;
      this._c.set(1, 1 - 0.15 * k, 1 - 0.45 * k, 1);
      this.titleText.color = this._c;
    }
  }
}
