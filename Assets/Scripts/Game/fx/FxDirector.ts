import { Color, GameObject, MonoBehaviour, ParticleSystem, SpriteRenderer, Time, Vector3, field, instantiate, serializable } from '@pia/core';
import { HIT_CRIT, HIT_KILL, SWITCH_RESONANCE, type SimEvent } from '../../Sim/core/events';
import type { GameRoot } from '../GameRoot';
import { Afterimages } from './Afterimages';
import { DamageNumber } from './DamageNumber';
import { FxShape, ShaderFx } from './ShaderFx';
import { VfxPool } from './VfxPool';

/** How a reaction looks: a VfxPool effect, its size and color, and the color of its name. */
@serializable
export class ReactionLook {
  reaction = '';
  vfx = '';
  scale = 1;
  color = new Color(1, 1, 1, 1);
}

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

  /** Procedural shader effects (world features: water, waypoints, gates, pickups). */
  @field(ShaderFx) shaderFx: ShaderFx | null = null;
  /** One-shot sprite effects (reactions, switches, blinks). */
  @field(VfxPool) vfx: VfxPool | null = null;
  @field({ type: ReactionLook, array: true }) reactions: ReactionLook[] = [];
  /** Smoke puff effect key (switches, blinks, breaks). */
  puffVfx = 'smoke';
  /** Big flash of a Resonance switch / an ultimate. */
  burstVfx = 'windSlash';
  ultimateShake = 0.7;
  perfectColor = new Color(0.55, 0.95, 1, 1);
  breakColor = new Color(1, 0.6, 0.25, 1);
  /** Water splashes, waypoints. */
  waterColor = new Color(0.55, 0.85, 1, 0.9);
  attuneColor = new Color(0.6, 1, 0.9, 1);
  gateColor = new Color(1, 0.75, 0.4, 1);
  pickupColor = new Color(1, 0.95, 0.55, 1);
  /** Shake when a gate moves / a crate lands. */
  gateShake = 0.35;
  /** Boss phase change: shake + the strike effect in the new aura's colour. */
  phaseShake = 0.9;
  phaseVfx = 'strike';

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
        case 'reaction': {
          const look = this.reactions.find((r) => r.reaction === e.text);
          const def = root.session?.content.reactions.reactions.find((r) => r.id === e.text);
          if (look?.vfx) this.vfx?.play(look.vfx, e.x, e.y, false, look.scale, look.color);
          this.label(e.x, e.y + this.numberHeight + 0.5, def?.name ?? e.text, look?.color ?? this.damageColor, 1.2);
          root.cameraRig?.shake(this.hitShake * 1.6);
          break;
        }
        case 'perfectDodge':
          this.vfx?.play(this.puffVfx, e.x, e.y + 0.6, false, 1.2, this.perfectColor);
          this.label(e.x, e.y + this.numberHeight + 0.4, 'Perfect!', this.perfectColor, 1.3);
          break;
        case 'poiseBreak':
          this.vfx?.play(this.puffVfx, e.x, e.y - 0.6, false, 1.4, this.breakColor);
          this.label(e.x, e.y + 0.6, 'Break!', this.breakColor, 1.3);
          root.cameraRig?.shake(this.killShake);
          break;
        case 'switch':
          this.vfx?.play(this.puffVfx, e.x, e.y + 0.7, false, 1.3, null);
          if (e.flags & SWITCH_RESONANCE) {
            this.vfx?.play(this.burstVfx, e.x, e.y + 0.8, false, 2.2, this.perfectColor);
            root.cameraRig?.shake(this.killShake);
          }
          break;
        case 'blink': {
          this.vfx?.play(this.puffVfx, e.x, e.y + 0.7, false, 1.1, null);
          const v = root.viewOf(e.actor);
          if (v) this.vfx?.play(this.puffVfx, v.transform.position.x, e.y + 0.7, false, 1.1, null);
          break;
        }
        case 'phase': {
          const c = root.auraMarkers ? root.auraMarkers.colorOf(e.text) : this.breakColor;
          this.vfx?.play(this.phaseVfx, e.x, e.y, false, 1.8, c);
          this.vfx?.play(this.puffVfx, e.x, e.y + 0.4, false, 2.4, c);
          this.label(e.x, e.y + 3.6, e.text ? e.text.charAt(0).toUpperCase() + e.text.slice(1) + ' awakens' : 'Enraged', c, 1.5);
          root.cameraRig?.shake(this.phaseShake);
          break;
        }
        case 'ultimate':
          this.vfx?.play(this.burstVfx, e.x, e.y + 0.8, false, 2.6, null);
          root.cameraRig?.shake(this.ultimateShake);
          break;
        // world features
        case 'splash': {
          // the ripple sits on the surface: the event is at the feet; the quad's surface line is 22 % up
          const big = (e.flags & 1) !== 0;
          const w = big ? 3.2 : 2, h = big ? 2.6 : 1.6;
          this.shaderFx?.play(FxShape.Splash, e.x, e.y + h * 0.28, w, h, big ? 0.75 : 0.5, this.waterColor);
          break;
        }
        case 'crate':
          if (e.flags & 1) root.cameraRig?.shake(this.gateShake * 0.5);
          this.emitAt(this.dust, e.x, e.y, e.flags & 1 ? 8 : 3);
          break;
        case 'plate':
          if (e.flags & 1) this.emitAt(this.dust, e.x, e.y, 4);
          break;
        case 'gate': {
          // a shockwave along the floor under the gate (event = bottom centre of its cells)
          const h = 2.4;
          this.shaderFx?.play(FxShape.Shockwave, e.x, e.y + h * 0.4, 6, h, 0.9, this.gateColor);
          root.cameraRig?.shake(this.gateShake);
          break;
        }
        case 'attune':
          this.shaderFx?.play(FxShape.Pillar, e.x, e.y + 3, 3, 6, 1.6, this.attuneColor);
          this.label(e.x, e.y + 2.6, 'Waypoint attuned', this.attuneColor, 1.3);
          break;
        case 'travel': {
          const me = root.localPlayer;
          if (me) this.shaderFx?.play(FxShape.Pillar, me.x, me.y + 3, 3, 6, 1.2, this.attuneColor);
          break;
        }
        case 'pickup':
          this.shaderFx?.play(FxShape.Sparkle, e.x, e.y + 0.5, 1.8, 1.8, 0.6, this.pickupColor);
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

  private label(x: number, y: number, text: string, color: Color, scale: number): void {
    const n = this.takeNumber();
    if (n) n.showText(x, y, text, color, scale, 0);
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
