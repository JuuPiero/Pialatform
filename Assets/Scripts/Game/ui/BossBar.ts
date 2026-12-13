import { CanvasGroup, Color, Image, MonoBehaviour, RectTransform, Time, Vector2, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { EnemyActor } from '../../Sim/actors/EnemyActor';
import type { World } from '../../Sim/world/World';
import type { AuraMarkers } from '../view/AuraMarkers';

/**
 * The boss health bar at the bottom of the screen: shown while a boss of the room is alive (fades in / out), with
 * its name, a fill + a delayed trail, a notch at each phase threshold and the fill coloured by the boss's aura.
 */
export class BossBar extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  /** Stretched fills: their right anchor = the ratio. */
  @field(RectTransform) fill: RectTransform | null = null;
  @field(RectTransform) trail: RectTransform | null = null;
  @field(Image) fillImage: Image | null = null;
  /** Thin marker placed at the second phase's threshold (hidden when the boss has one phase). */
  @field(RectTransform) phaseNotch: RectTransform | null = null;
  fadeSpeed = 2.5;
  trailDelay = 0.5;
  trailSpeed = 0.8;
  baseColor = new Color(0.86, 0.22, 0.2, 1);

  private _boss = -1;
  private _alpha = 0;
  private _ratio = 1;
  private _trail = 1;
  private _trailWait = 0;
  private readonly _c = new Color(1, 1, 1, 1);

  start(): void {
    if (this.group) this.group.alpha = 0;
  }

  present(world: World, auras: AuraMarkers | null): void {
    const dt = Time.deltaTime;
    let boss: EnemyActor | null = null;
    for (const a of world.actors) {
      if (a instanceof EnemyActor && a.def.boss && !a.dead) {
        boss = a;
        break;
      }
    }
    if (boss && boss.id !== this._boss) this.bind(boss);
    const target = boss ? 1 : 0;
    this._alpha += Math.sign(target - this._alpha) * Math.min(Math.abs(target - this._alpha), this.fadeSpeed * dt);
    if (this.group) this.group.alpha = this._alpha;

    const b = boss ?? (world.actor(this._boss) as EnemyActor | null);
    const ratio = b && b.maxHp > 0 ? b.hp / b.maxHp : 0;
    if (ratio < this._ratio) this._trailWait = this.trailDelay;
    this._ratio = ratio;
    if (this._trailWait > 0) this._trailWait -= dt;
    else if (this._trail > ratio) this._trail = Math.max(ratio, this._trail - this.trailSpeed * dt);
    if (this._trail < ratio) this._trail = ratio;
    setRight(this.fill, ratio);
    setRight(this.trail, this._trail);

    if (this.fillImage && b) {
      const c = b.aura && auras ? auras.colorOf(b.aura) : this.baseColor;
      // the aura tints the fill; a poise break makes it flash
      const flash = b.broken > 0 ? 0.25 + 0.25 * Math.sin(Time.time * 18) : 0;
      this._c.set(Math.min(1, c.r * 0.85 + flash), Math.min(1, c.g * 0.85 + flash), Math.min(1, c.b * 0.85 + flash), 1);
      this.fillImage.color = this._c;
    }
  }

  private bind(boss: EnemyActor): void {
    this._boss = boss.id;
    this._ratio = this._trail = boss.maxHp > 0 ? boss.hp / boss.maxHp : 1;
    if (this.nameText) this.nameText.text = boss.def.name;
    const notch = this.phaseNotch;
    const phases = boss.def.phases ?? [];
    if (notch) {
      notch.gameObject.setActive(phases.length > 1);
      if (phases.length > 1) {
        const x = phases[1].hpBelow;
        notch.anchorMin = new Vector2(x, notch.anchorMin.y);
        notch.anchorMax = new Vector2(x, notch.anchorMax.y);
      }
    }
  }
}

function setRight(rt: RectTransform | null, ratio: number): void {
  if (!rt) return;
  const r = Math.max(0, Math.min(1, ratio));
  if (rt.anchorMax.x !== r) rt.anchorMax = new Vector2(r, rt.anchorMax.y);
}
