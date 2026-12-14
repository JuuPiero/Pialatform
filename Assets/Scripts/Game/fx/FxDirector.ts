import { Color, GameObject, MonoBehaviour, ParticleSystem, SpriteRenderer, Time, Vector3, field, instantiate, serializable } from '@pia/core';
import { tr, trf } from '../i18n/Loc';
import type { Actor } from '../../Sim/actors/Actor';
import type { World } from '../../Sim/world/World';
import { EnemyActor } from '../../Sim/actors/EnemyActor';
import { PlayerActor } from '../../Sim/actors/PlayerActor';
import { Projectile } from '../../Sim/actors/Projectile';
import type { MoveDef } from '../../Sim/content/types';
import { HIT_CRIT, HIT_FINISH, HIT_GUARD_BREAK, HIT_KILL, HIT_RIPOSTE, SWITCH_RESONANCE, type SimEvent } from '../../Sim/core/events';
import { Box, SIM_HZ } from '../../Sim/core/math';
import type { GameRoot } from '../GameRoot';
import { Afterimages } from './Afterimages';
import { DamageNumber } from './DamageNumber';
import { Haptics } from './Haptics';
import { ScreenFlash } from './ScreenFlash';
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

/** The last swing drawn for an actor (one slash per hitbox window of a move). */
class SwingMark {
  move: MoveDef | null = null;
  index = -1;
  frame = 0;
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

  // game feel (squash & stretch kicks are scale deviations: +x = wider, +y = taller)
  /** Slash arcs on melee swings (World Fx shader), their size around the hitbox and enemy color. */
  slashes = true;
  slashScale = 1.6;
  enemySlashColor = new Color(1, 0.45, 0.3, 1);
  /** Impact flash at hit points: size in units (crits × 1.5). */
  impactSize = 1.5;
  /** Rising wisps where an enemy falls. */
  soulColor = new Color(0.75, 0.95, 1, 1);
  soulSize = 2.6;
  /** Screen flashes (ultimate, boss phase, player hurt, crit kill); peak alpha. */
  ultimateFlash = 0.32;
  phaseFlash = 0.28;
  hurtFlash = 0.14;
  killFlash = 0.1;
  jumpStretch = 0.22;
  landSquash = 0.3;
  hitSquash = 0.16;
  dashStretch = 0.22;

  // combat depth
  /** Enemy attack wind-ups: a glint at the head (red = can't be parried: dodge). */
  telegraphColor = new Color(1, 0.95, 0.75, 1);
  unparryableColor = new Color(1, 0.18, 0.12, 1);
  telegraphSize = 1.5;
  parryColor = new Color(1, 0.9, 0.55, 1);
  parryFlash = 0.22;
  parryShake = 0.55;
  blockColor = new Color(0.62, 0.8, 1, 1);
  finisherFlash = 0.3;
  finisherShake = 0.9;

  /** Settings ▸ Damage numbers. */
  showNumbers = true;

  /** Full-screen flashes (built at run time). */
  screenFlash: ScreenFlash | null = null;

  private readonly _numbers: DamageNumber[] = [];
  private _drift = 1;
  private readonly _at = new Vector3();
  private _ghostTimer = 0;
  private readonly _swings = new Map<number, SwingMark>();
  private readonly _box = new Box();
  private readonly _c = new Color(1, 1, 1, 1);

  awake(): void {
    this.screenFlash = this.gameObject.addComponent(ScreenFlash);
  }

  update(): void {
    Haptics.update(Time.unscaledDeltaTime);
  }

  play(events: SimEvent[], root: GameRoot): void {
    const playerId = root.localPlayer?.id ?? -1;
    const world = root.session ? root.session.world : null;
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          const target = root.viewOf(e.target);
          const hurt = e.target === playerId;
          const crit = (e.flags & HIT_CRIT) !== 0;
          const kill = (e.flags & HIT_KILL) !== 0;
          if (target) {
            target.flash();
            target.hitShake();
            const k = crit ? 1.5 : 1;
            target.punch(this.hitSquash * k, -this.hitSquash * 0.8 * k);
          }
          let shake = hurt ? this.hurtShake : this.hitShake;
          if (kill) shake = Math.max(shake, this.killShake);
          if (crit) shake *= 1.5;
          root.cameraRig?.shake(shake);
          // actor 0 = the environment (spikes, falls): no sparks
          if (e.actor !== 0) {
            this.emitAt(this.hitSparks, e.x, e.y, crit ? this.sparkCount * 2 : this.sparkCount);
            const size = this.impactSize * (crit ? 1.5 : 1) * (kill ? 1.25 : 1);
            const c = hurt ? this.hurtColor : this.colorOfAttacker(root, world ? world.actor(e.actor) : null);
            this.shaderFx?.play(FxShape.Impact, e.x, e.y, size, size, crit ? 0.32 : 0.24, c);
          }
          if (hurt) {
            this.screenFlash?.flash(this.hurtColor, this.hurtFlash, 0.3);
            Haptics.pulse(0.5, 0.3, 0.14);
          } else if (e.actor !== 0) {
            if (kill && crit) this.screenFlash?.flash(this.critColor, this.killFlash, 0.18);
            Haptics.pulse(kill ? 0.35 : 0.1, crit ? 0.6 : 0.3, kill ? 0.12 : 0.06);
          }
          if (e.flags & HIT_RIPOSTE) this.label(e.x, e.y + this.numberHeight + 0.6, 'Riposte!', this.parryColor, 1.25);
          if (e.flags & HIT_GUARD_BREAK) {
            const t = world ? world.actor(e.target) : null;
            const f = t ? t.facing : 1;
            this.shaderFx?.play(FxShape.Ward, e.x, e.y, 2.6 * f, 3, 0.5, this.breakColor);
            this.label(e.x, e.y + this.numberHeight + 1.25, 'Guard Break!', this.breakColor, 1.3);
          }
          if (e.flags & HIT_FINISH) {
            this.shaderFx?.play(FxShape.Clash, e.x, e.y, 4.5, 4.5, 0.6, this.critColor);
            this.label(e.x, e.y + this.numberHeight + 1.9, 'Finisher!', this.critColor, 1.5);
            this.screenFlash?.flash(this.critColor, this.finisherFlash, 0.35);
            root.cameraRig?.shake(this.finisherShake);
            Haptics.pulse(0.8, 0.8, 0.25);
          }
          if (e.amount > 0 && this.showNumbers) this.number(e.x, e.y + this.numberHeight, e.amount, hurt ? this.hurtColor : crit ? this.critColor : this.damageColor, crit);
          break;
        }
        case 'dash': {
          // the first ghost right away (a short dash may span few frames at a low frame rate)
          const view = root.viewOf(e.actor);
          const sprite = view?.getComponent(SpriteRenderer);
          if (sprite) this.afterimages?.spawn(sprite);
          view?.punch(this.dashStretch, -this.dashStretch * 0.6);
          this._ghostTimer = this.afterimageInterval;
          this.emitAt(this.dust, e.x, e.y, 5);
          break;
        }
        case 'jump':
        case 'wallJump':
          this.emitAt(this.dust, e.x, e.y, 5);
          root.viewOf(e.actor)?.punch(-this.jumpStretch * 0.7, this.jumpStretch);
          break;
        case 'land': {
          if (e.amount >= this.landDustSpeed) this.emitAt(this.dust, e.x, e.y, Math.min(12, Math.round(e.amount / 2)));
          // squash by the fall speed (a hop barely, a long drop a lot)
          const k = Math.min(1, e.amount / 22);
          if (k > 0.15) root.viewOf(e.actor)?.punch(this.landSquash * k, -this.landSquash * 0.85 * k);
          break;
        }
        case 'death': {
          const a = world ? world.actor(e.actor) : null;
          if (a instanceof EnemyActor) {
            const boss = a.def.phases !== undefined && a.def.phases.length > 0;
            const s = this.soulSize * (boss ? 2 : 1) * Math.max(0.8, a.h / 1.4);
            this.shaderFx?.play(FxShape.Soul, e.x, e.y + s * 0.4, s, s * 1.3, boss ? 1.6 : 0.9, this.soulColor);
            this.emitAt(this.hitSparks, e.x, e.y + a.h * 0.5, boss ? 30 : 12);
            if (boss) this.screenFlash?.flash(this.soulColor, this.phaseFlash, 0.6);
          }
          break;
        }
        case 'room':
          this._swings.clear();
          break;
        case 'attack': {
          // enemy wind-up: a glint at the head (red when the attack can't be parried)
          const a = world ? world.actor(e.actor) : null;
          if (a instanceof EnemyActor && a.move) {
            const red = a.move.unparryable === true;
            const s = this.telegraphSize * (red ? 1.45 : 1) * (a.heavy ? 1.6 : 1);
            this.shaderFx?.play(FxShape.Glint, e.x + a.facing * a.w * 0.4, e.y + a.h * 0.85, s, s, red ? 0.55 : 0.4, red ? this.unparryableColor : this.telegraphColor);
          }
          break;
        }
        case 'parry': {
          const deflect = (e.flags & 1) !== 0;
          this.shaderFx?.play(FxShape.Clash, e.x, e.y, deflect ? 2.4 : 3.4, deflect ? 2.4 : 3.4, 0.45, this.parryColor);
          this.emitAt(this.hitSparks, e.x, e.y, this.sparkCount * 2);
          this.label(e.x, e.y + this.numberHeight + 0.3, deflect ? 'Deflect!' : 'Parry!', this.parryColor, 1.35);
          this.screenFlash?.flash(this.parryColor, this.parryFlash * (deflect ? 0.6 : 1), 0.25);
          root.cameraRig?.shake(deflect ? this.hitShake : this.parryShake);
          root.viewOf(e.actor)?.punch(this.hitSquash, -this.hitSquash * 0.6);
          Haptics.pulse(0.4, 0.9, 0.12);
          break;
        }
        case 'block': {
          const t = world ? world.actor(e.target) : null;
          const f = t ? t.facing : 1;
          this.shaderFx?.play(FxShape.Ward, e.x, e.y, 2.2 * f, 2.6, 0.4, this.blockColor);
          this.emitAt(this.hitSparks, e.x, e.y, 4);
          this.label(e.x, e.y + this.numberHeight, 'Blocked', this.blockColor, 0.9);
          root.cameraRig?.shake(this.hitShake * 0.6);
          root.viewOf(e.target)?.hitShake(0.08);
          Haptics.pulse(0.15, 0.2, 0.05);
          break;
        }
        case 'charge': {
          const a = world ? world.actor(e.actor) : null;
          if (!a || e.flags === 2) break;
          const c = this.colorOfAttacker(root, a);
          if (e.flags === 0) {
            const ticks = world ? world.combat.chargeTicks : 36;
            this.shaderFx?.play(FxShape.Gather, e.x, e.y + a.h * 0.55, 2.6, 2.6, ticks / SIM_HZ, c);
          } else {
            this.shaderFx?.play(FxShape.Nova, e.x, e.y + a.h * 0.55, 3.2, 3.2, 0.35, c);
            this.shaderFx?.play(FxShape.Glint, e.x + a.facing * 0.3, e.y + a.h * 0.7, 1.8, 1.8, 0.4, c);
            root.viewOf(e.actor)?.flash(0.08);
            Haptics.pulse(0.2, 0.5, 0.08);
          }
          break;
        }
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
          this.label(e.x, e.y + 3.6, e.text ? trf('{0} awakens', tr(e.text.charAt(0).toUpperCase() + e.text.slice(1))) : 'Enraged', c, 1.5);
          root.cameraRig?.shake(this.phaseShake);
          this.screenFlash?.flash(c, this.phaseFlash, 0.5);
          Haptics.pulse(0.7, 0.4, 0.35);
          break;
        }
        case 'ultimate': {
          const c = this.colorOfAttacker(root, world ? world.actor(e.actor) : null);
          this.vfx?.play(this.burstVfx, e.x, e.y + 0.8, false, 2.6, null);
          this.shaderFx?.play(FxShape.Nova, e.x, e.y + 0.9, 8, 8, 0.7, c);
          this.screenFlash?.flash(c, this.ultimateFlash, 0.45);
          root.cameraRig?.shake(this.ultimateShake);
          Haptics.pulse(0.8, 0.6, 0.3);
          break;
        }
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
    if (world && this.slashes) this.swings(world, root);
  }

  /** Color of a hit / swing: the attacker's element (a projectile's owner), else the plain hit color. */
  private colorOfAttacker(root: GameRoot, a: Actor | null): Color {
    let src = a;
    if (src instanceof Projectile) src = src.owner;
    if (src instanceof PlayerActor) {
      const el = src.move && src.move.element ? src.move.element : src.def.element;
      if (root.auraMarkers) return root.auraMarkers.colorOf(el);
    }
    if (src instanceof EnemyActor) return this.enemySlashColor;
    return this._c.set(1, 0.95, 0.85, 1);
  }

  /** A slash arc when a melee move's hitbox window opens (once per window, sized to the hitbox, mirrored by facing). */
  private swings(world: World, root: GameRoot): void {
    const fx = this.shaderFx;
    if (!fx) return;
    for (const a of world.actors) {
      if (a.isProjectile || a.dead || a.state !== 'attack' || !a.move) continue;
      const hb = a.activeHitbox();
      if (!hb) continue;
      const index = a.move.hitboxes.indexOf(hb);
      let mark = this._swings.get(a.id);
      if (!mark) {
        mark = new SwingMark();
        this._swings.set(a.id, mark);
      }
      const fresh = mark.move !== a.move || mark.index !== index || a.moveFrame < mark.frame;
      mark.frame = a.moveFrame;
      if (!fresh) continue;
      mark.move = a.move;
      mark.index = index;
      const box = a.hitboxBox(hb, this._box);
      const w = (box.w * this.slashScale + 0.5) * (a.facing < 0 ? -1 : 1);
      const h = box.h * this.slashScale + 0.5;
      const life = Math.max(0.16, ((hb.to - hb.from + 6) / SIM_HZ) * 1.4);
      fx.play(FxShape.Slash, box.x + box.w * 0.5, box.y + box.h * 0.5, w, h, life, this.colorOfAttacker(root, a));
    }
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
    if (n) n.showText(x, y, tr(text), color, scale, 0);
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
