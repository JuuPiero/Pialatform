import { Color, GameObject, MonoBehaviour, ParticleSystem, SpriteRenderer, Time, Vector3, field, instantiate } from '@pia/core';
import { HIT_CRIT, HIT_KILL, type SimEvent } from '../../Sim/core/events';
import type { GameRoot } from '../GameRoot';
import { Afterimages } from './Afterimages';
import { DamageNumber } from './DamageNumber';

/**
 * Turns Sim events into feedback: hit flash, sparks, damage numbers, dust, camera shake (stronger on crits / kills
 * / the player being hit). Every effect of the game hangs off here, so presentation can grow (sounds, lights)
 * without touching gameplay. Effects are pooled or emitted from long-lived particle systems: nothing is created
 * per hit.
 */
export class FxDirector extends MonoBehaviour {
  /** Shake per landed hit / when the player is hit / on a kill. */
  hitShake = 0.25;
  hurtShake = 0.6;
  /** Height above the hit point (actor feet) where damage numbers appear. */
  numberHeight = 1.7;
  killShake = 0.5;

  /** Sparks at hit points (a world-space ParticleSystem; moved to the point, then emitted). */
  @field(ParticleSystem) hitSparks: ParticleSystem | null = null;
  /** Dust at the feet on jumps, landings and dashes. */
  @field(ParticleSystem) dust: ParticleSystem | null = null;
  /** Prefab with a TextMeshPro + DamageNumber. */
  @field('gameObject') damageNumberPrefab: GameObject | null = null;
  /** Ghost trail of dashing actors. */
  @field(Afterimages) afterimages: Afterimages | null = null;
  /** Seconds between two afterimages. */
  afterimageInterval = 0.035;

  /** Sparks per hit (crits × 2). */
  sparkCount = 7;
  /** Landings slower than this (units / s) raise no dust. */
  landDustSpeed = 9;

  damageColor = new Color(1, 0.95, 0.85, 1);
  critColor = new Color(1, 0.75, 0.2, 1);
  hurtColor = new Color(1, 0.35, 0.35, 1);

  private readonly _numbers: DamageNumber[] = [];
  private _drift = 1;
  private readonly _at = new Vector3();
  private _ghostTimer = 0;

  play(events: SimEvent[], root: GameRoot): void {
    const playerId = root.localPlayer?.id ?? -1;
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          root.viewOf(e.target)?.flash();
          const hurt = e.target === playerId;
          const crit = (e.flags & HIT_CRIT) !== 0;
          let shake = hurt ? this.hurtShake : this.hitShake;
          if (e.flags & HIT_KILL) shake = Math.max(shake, this.killShake);
          if (crit) shake *= 1.5;
          root.cameraRig?.shake(shake);
          // actor 0 = the environment (spikes, falls): no sparks
          if (e.actor !== 0) this.emitAt(this.hitSparks, e.x, e.y, crit ? this.sparkCount * 2 : this.sparkCount);
          if (e.amount > 0) this.number(e.x, e.y + this.numberHeight, e.amount, hurt ? this.hurtColor : crit ? this.critColor : this.damageColor, crit);
          break;
        }
        case 'dash': {
          // the first ghost right away (a short dash may span few frames at a low frame rate)
          const sprite = root.viewOf(e.actor)?.getComponent(SpriteRenderer);
          if (sprite) this.afterimages?.spawn(sprite);
          this._ghostTimer = this.afterimageInterval;
          this.emitAt(this.dust, e.x, e.y, 5);
          break;
        }
        case 'jump':
        case 'wallJump':
          this.emitAt(this.dust, e.x, e.y, 5);
          break;
        case 'land':
          if (e.amount >= this.landDustSpeed) this.emitAt(this.dust, e.x, e.y, Math.min(12, Math.round(e.amount / 2)));
          break;
      }
    }
    this.trail(root);
  }

  /** Afterimages behind every dashing actor, one every `afterimageInterval` seconds. */
  private trail(root: GameRoot): void {
    const world = root.session?.world;
    if (!this.afterimages || !world) return;
    this._ghostTimer -= Time.deltaTime;
    if (this._ghostTimer > 0) return;
    this._ghostTimer = Math.max(0, this._ghostTimer + this.afterimageInterval);
    for (const a of world.actors) {
      if (a.state !== 'dash') continue;
      const sprite = root.viewOf(a.id)?.getComponent(SpriteRenderer);
      if (sprite) this.afterimages.spawn(sprite);
    }
  }

  private emitAt(ps: ParticleSystem | null, x: number, y: number, count: number): void {
    if (!ps || count <= 0) return;
    this._at.set(x, y, 0);
    ps.transform.position = this._at;
    ps.emit(count);
  }

  private number(x: number, y: number, amount: number, color: Color, crit: boolean): void {
    const n = this.takeNumber();
    if (!n) return;
    this._drift = -this._drift;
    n.show(x, y, amount, color, crit, this._drift * 0.6);
  }

  private takeNumber(): DamageNumber | null {
    for (const n of this._numbers) if (!n.gameObject.activeSelf) return n;
    if (!this.damageNumberPrefab) return null;
    const go = instantiate(this.damageNumberPrefab, this.transform);
    const n = go.getComponent(DamageNumber) ?? go.addComponent(DamageNumber);
    this._numbers.push(n);
    return n;
  }
}
