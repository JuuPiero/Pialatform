import { CanvasGroup, MonoBehaviour, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import type { PlayerActor } from '../../Sim/actors/PlayerActor';
import type { HintDef } from '../../Sim/content/types';
import type { World } from '../../Sim/world/World';
import { HintLog } from '../save/HintLog';
import { GameSettings } from '../save/GameSettings';
import { InputScheme, withGlyphs } from './glyphs';

/**
 * Tutorial hints (room `hints` in the content): while the local player stands in a hint's columns, a panel at the
 * bottom of the HUD tells what to press, with the key / button names of the device in use (glyphs.ts). A hint
 * shown long enough is remembered (HintLog) and never comes back; Settings ▸ Hints turns them off.
 */
export class HintPanel extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(TextMeshProUGUI) text: TextMeshProUGUI | null = null;
  fadeSpeed = 4;
  /** Seconds a hint must have been on screen to count as read. */
  readTime = 1.5;
  /** A hint fades after this long even if the player stays in its columns. */
  maxTime = 9;

  private _hint: HintDef | null = null;
  private _shown = 0;
  private _scheme = -1;
  private _alpha = 0;

  awake(): void {
    if (this.group) this.group.alpha = 0;
  }

  /** Called by GameRoot once per frame (`player` null = no session / menus: everything fades). */
  present(world: World | null, player: PlayerActor | null): void {
    const dt = Time.unscaledDeltaTime;
    InputScheme.update();
    const want = world && player && GameSettings.get('hints') > 0 ? this.hintAt(world, player) : null;
    if (want !== this._hint) {
      this.leave();
      if (want) {
        this._hint = want;
        this._shown = 0;
        this._scheme = -1;
      }
    }
    const h = this._hint;
    let target = 0;
    if (h) {
      this._shown += dt;
      if (this._shown < this.maxTime) target = 1;
      else this.leave();
      const scheme = InputScheme.current;
      if (scheme !== this._scheme && this.text) {
        this._scheme = scheme;
        this.text.text = withGlyphs(h.text, scheme);
      }
    }
    this._alpha = target > this._alpha ? Math.min(target, this._alpha + dt * this.fadeSpeed) : Math.max(target, this._alpha - dt * this.fadeSpeed);
    if (this.group && this.group.alpha !== this._alpha) this.group.alpha = this._alpha;
  }

  /** The first unseen hint whose columns hold the player. */
  private hintAt(world: World, player: PlayerActor): HintDef | null {
    const hints = world.room.def.hints;
    if (!hints) return null;
    const col = Math.floor(player.x);
    for (const h of hints) {
      if (col < h.x[0] || col > h.x[1]) continue;
      if (h === this._hint) return this._shown < this.maxTime ? h : null;
      if (!HintLog.has(h.id)) return h;
    }
    return null;
  }

  /** The current hint goes away; read long enough = never again. */
  private leave(): void {
    const h = this._hint;
    if (!h) return;
    if (this._shown >= this.readTime) HintLog.mark(h.id);
    this._hint = null;
  }
}
