import { Color, GameObject, Image, MonoBehaviour, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import type { PlayerActor } from '../../Sim/actors/PlayerActor';
import { SIM_HZ } from '../../Sim/core/math';
import { InputScheme, inputName } from './glyphs';
import { RpgArt } from './RpgArt';
import { childImage, childText } from './widgets';

/**
 * The field character's Skill and Ultimate as round buttons in the bottom-right corner: icon, a radial shade while
 * the skill cools down (seconds left in the middle), the ultimate filling with energy and glowing when ready, and
 * the input's name under each. Hidden with the touch controls (they have their own buttons). Read-only, like the HUD.
 */
export class SkillHud extends MonoBehaviour {
  /** Each: children Icon, Cooldown (Filled image), Ring, Time, Key. */
  @field('gameObject') skill: GameObject | null = null;
  @field('gameObject') ultimate: GameObject | null = null;
  @field(RpgArt) art: RpgArt | null = null;
  readyColor = new Color(0.96, 0.86, 0.6, 1);
  idleColor = new Color(1, 1, 1, 0.45);

  private _element = '';
  private _scheme = -1;
  private _seconds = -1;
  private readonly _c = new Color(1, 1, 1, 1);

  present(player: PlayerActor | null): void {
    const on = !!player && !InputScheme.touch;
    if (this.gameObject.activeSelf !== on) this.gameObject.setActive(on);
    if (!player || !on) return;
    if (player.def.element !== this._element) {
      this._element = player.def.element;
      const icon = childImage(this.skill, 'Icon');
      if (icon && this.art) icon.sprite = this.art.elementIcon(this._element);
    }
    const scheme = InputScheme.current;
    if (scheme !== this._scheme) {
      this._scheme = scheme;
      const k1 = childText(this.skill, 'Key');
      if (k1) k1.text = inputName('Skill', scheme);
      const k2 = childText(this.ultimate, 'Key');
      if (k2) k2.text = inputName('Ultimate', scheme);
    }
    // skill: shade = cooldown left / total, seconds in the middle
    const total = player.def.skillCooldown;
    const left = player.skillCooldown;
    const shade = childImage(this.skill, 'Cooldown');
    if (shade) shade.fillAmount = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
    const seconds = Math.ceil(left / SIM_HZ);
    if (seconds !== this._seconds) {
      this._seconds = seconds;
      const t = childText(this.skill, 'Time');
      if (t) t.text = seconds > 0 ? `${seconds}` : '';
    }
    // ultimate: shade = energy still missing, ring glows when ready
    const ready = player.ultimateReady;
    const ushade = childImage(this.ultimate, 'Cooldown');
    if (ushade) ushade.fillAmount = ready || player.maxEnergy <= 0 ? 0 : 1 - player.energy / player.maxEnergy;
    const ring = childImage(this.ultimate, 'Ring');
    if (ring) {
      const pulse = ready ? 0.75 + 0.25 * Math.sin(Time.time * 6) : 1;
      const c = ready ? this.readyColor : this.idleColor;
      this._c.set(c.r, c.g, c.b, c.a * pulse);
      ring.color = this._c;
    }
  }
}
