import { CanvasGroup, Color, Image, MonoBehaviour, RectTransform, Sprite, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import type { Party } from '../../Sim/actors/Party';
import type { PlayerActor } from '../../Sim/actors/PlayerActor';
import { SIM_HZ } from '../../Sim/core/math';
import type { AuraMarkers } from '../view/AuraMarkers';
import { RpgArt } from './RpgArt';
import { setRight } from './widgets';

/** One party member's entry: round head, key, element, HP, energy toward the ultimate, skill cooldown. */
export class PartySlot extends MonoBehaviour {
  @field(TextMeshProUGUI) keyText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  @field(Image) elementIcon: Image | null = null;
  @field(Image) headImage: Image | null = null;
  /** Stretched fills: their right anchor = the ratio. */
  @field(RectTransform) hpFill: RectTransform | null = null;
  @field(RectTransform) energyFill: RectTransform | null = null;
  @field(Image) energyImage: Image | null = null;
  @field(TextMeshProUGUI) skillText: TextMeshProUGUI | null = null;
  /** Dims the whole slot when the member is down / off-field. */
  @field(CanvasGroup) group: CanvasGroup | null = null;
  /** Shown on the field character's slot. */
  @field(RectTransform) highlight: RectTransform | null = null;

  energyColor = new Color(0.45, 0.8, 1, 1);
  readyColor = new Color(1, 0.88, 0.35, 1);

  private _name = '';
  private _skill = -1;
  private readonly _c = new Color(1, 1, 1, 1);

  present(m: PlayerActor | null, index: number, onField: boolean, icon: Sprite | null, art: RpgArt | null): void {
    if (!m) {
      if (this.gameObject.activeSelf) this.gameObject.setActive(false);
      return;
    }
    if (!this.gameObject.activeSelf) this.gameObject.setActive(true);
    if (this._name !== m.def.name) {
      this._name = m.def.name;
      if (this.nameText) this.nameText.text = m.def.name;
      if (this.keyText) this.keyText.text = String(index + 1);
      if (this.elementIcon && icon) this.elementIcon.sprite = icon;
      if (this.headImage) this.headImage.sprite = art ? art.portrait(`${m.def.id}.head`) : null;
    }
    setRight(this.hpFill, m.maxHp > 0 ? m.hp / m.maxHp : 0);
    setRight(this.energyFill, m.maxEnergy > 0 ? m.energy / m.maxEnergy : 0);
    if (this.energyImage) {
      const ready = m.ultimateReady;
      const pulse = ready ? 0.75 + 0.25 * Math.sin(Time.time * 8) : 1;
      const c = ready ? this.readyColor : this.energyColor;
      this._c.set(c.r * pulse, c.g * pulse, c.b * pulse, 1);
      this.energyImage.color = this._c;
    }
    const cd = Math.ceil(m.skillCooldown / SIM_HZ);
    if (cd !== this._skill && this.skillText) {
      this._skill = cd;
      this.skillText.text = cd > 0 ? `${cd}` : '';
    }
    if (this.group) this.group.alpha = m.dead ? 0.35 : onField ? 1 : 0.75;
    if (this.highlight && this.highlight.gameObject.activeSelf !== onField) this.highlight.gameObject.setActive(onField);
  }
}

/**
 * The party panel (Docs/GameDesign.md §3.2): a slot per member and the Resonance bar, which glows when full (the
 * next switch plays outro + intro). GameRoot calls `present` every frame; nothing here writes to the Sim.
 */
export class PartyHud extends MonoBehaviour {
  @field({ type: PartySlot, array: true }) slots: PartySlot[] = [];
  /** Round heads: portraits keyed `<character id>.head`. */
  @field(RpgArt) art: RpgArt | null = null;
  @field(RectTransform) resonanceFill: RectTransform | null = null;
  @field(Image) resonanceImage: Image | null = null;
  resonanceColor = new Color(0.65, 0.55, 1, 1);
  resonanceFullColor = new Color(1, 0.95, 0.6, 1);

  private readonly _c = new Color(1, 1, 1, 1);

  present(party: Party | null, markers: AuraMarkers | null): void {
    for (let i = 0; i < this.slots.length; i++) {
      const m = party && i < party.members.length ? party.members[i] : null;
      const icon = m ? (markers?.elements.find((e) => e.element === m.def.element)?.icon ?? null) : null;
      this.slots[i]?.present(m, i, !!party && party.active === i, icon, this.art);
    }
    if (!party) return;
    setRight(this.resonanceFill, party.resonanceMax > 0 ? party.resonance / party.resonanceMax : 0);
    if (this.resonanceImage) {
      const full = party.resonanceFull;
      const c = full ? this.resonanceFullColor : this.resonanceColor;
      const pulse = full ? 0.8 + 0.2 * Math.sin(Time.time * 10) : 1;
      this._c.set(c.r * pulse, c.g * pulse, c.b * pulse, 1);
      this.resonanceImage.color = this._c;
    }
  }
}
