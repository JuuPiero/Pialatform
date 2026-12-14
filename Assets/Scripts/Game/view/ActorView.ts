import { AnimationClip, Animator, Color, MaterialPropertyBlock, MonoBehaviour, SpriteRenderer, Vector3 } from '@pia/core';
import type { AnimationEventData } from '@pia/core';
import type { Actor } from '../../Sim/actors/Actor';
import { EnemyActor } from '../../Sim/actors/EnemyActor';
import { PlayerActor } from '../../Sim/actors/PlayerActor';
import { Projectile } from '../../Sim/actors/Projectile';
import { findMove } from '../../Sim/content/ContentDB';
import type { MoveDef } from '../../Sim/content/types';
import { SIM_HZ, ticks } from '../../Sim/core/math';

/** States whose clip loops; every other state's clip plays once and holds its last frame. */
const LOOPING = new Set(['idle', 'run', 'walk', 'fall', 'wallSlide', 'ledgeHang', 'fly']);
/** Sim state → clip name, where the PascalCase rule doesn't fit. */
const CLIP_OF_STATE: Record<string, string> = { dead: 'Death' };
const NO_EVENTS: readonly AnimationEventData[] = [];

/**
 * Draws one Sim actor: position (interpolated between ticks), facing, the sprite clip of its state at the time the
 * Sim dictates (attacks are scrubbed by move frame, so animation never drifts from hitboxes), hit flash, i-frame
 * blink, corpse fade. Holds no game state of its own.
 *
 * Clip convention (Tools~/import-prototype.mjs): the clip of a state is the state's name in PascalCase; attack
 * clips are named after the move id's last part (aria.slash1 → Slash1). Missing clips fall back to Idle.
 */
export class ActorView extends MonoBehaviour {
  /** True when the art looks to the right (flipped when the actor faces left). */
  artFacesRight = true;
  /** Tint while flashing after a hit, for materials without a `_Flash` property (Lumera/Character flashes white). */
  flashColor = new Color(1, 0.4, 0.4, 1);
  /** Color multiplied into the sprite (elemental variants of an enemy, projectile colors). */
  tint = new Color(1, 1, 1, 1);
  /** 1 = show the Echo rim (in combat / ultimate ready; set by GameRoot each frame for players), 0 = hide it. */
  outlineTarget = 0;
  /** Seconds the rim takes to fade in / out. */
  outlineFade = 0.35;
  /** Clip used when the state has none (projectiles: their flight loop). */
  fallbackClip = 'Idle';
  /** Rotate the sprite along the velocity instead of flipping it (arrows). */
  alignToVelocity = false;
  /** Degrees per second the sprite turns (spinning blades, vortices); negative = clockwise when facing right. */
  spinSpeed = 0;
  /** Squash & stretch spring (jumps, landings, hits): stiffness and damping. 0 stiffness = off. */
  squashStiffness = 380;
  squashDamping = 16;
  /** Sideways jitter of a hit target during hitstop (units). */
  hitShakeAmount = 0.07;

  actorId = 0;
  private _anim: Animator | null = null;
  private _sprite: SpriteRenderer | null = null;
  private _flash = 0;
  /** Property block driving `_Flash` of the Character shader; null until the material is known to have it. */
  private _block: MaterialPropertyBlock | null = null;
  /** 0 = material not checked yet, 1 = has `_Flash`, 2 = doesn't (tint flash). */
  private _flashMode = 0;
  private _flashShown = -1;
  /** Rim amount the shader shows (eased toward `outlineTarget`). */
  private _outline = 0;
  private _outlineShown = -1;
  /** Seconds the rim stays after the reason for it ended. */
  private _outlineHold = 0;
  private readonly _pos = new Vector3();
  private readonly _color = new Color(1, 1, 1, 1);
  /** Clip events by clip name (sampleClip doesn't fire them: the view fires the ones its time crosses). */
  private readonly _events = new Map<string, readonly AnimationEventData[]>();
  private _lastClip = '';
  private _lastTime = -1;
  private _lastTick = -1;
  private _angle = 0;
  private readonly _euler = new Vector3();
  /** Squash & stretch: deviation of the x / y scale from 1 and its velocity. */
  private _sx = 0;
  private _sy = 0;
  private _svx = 0;
  private _svy = 0;
  private readonly _baseScale = new Vector3(1, 1, 1);
  private readonly _scale = new Vector3(1, 1, 1);
  private _scaled = false;
  /** Seconds of hit jitter left (only shown while the actor is frozen by hitstop). */
  private _shake = 0;
  private _shakeSign = 1;

  awake(): void {
    this._anim = this.getComponent(Animator);
    this._sprite = this.getComponent(SpriteRenderer);
    const s = this.transform.localScale;
    this._baseScale.set(s.x, s.y, s.z);
    if (this._anim) {
      this._anim.playAutomatically = false;
      this._anim.speed = 0;
    }
  }

  /**
   * Squash & stretch kick: the x / y scale jumps by (dx, dy) and springs back to 1 (jump = thin and tall, landing =
   * wide and short). Kicks add up.
   */
  punch(dx: number, dy: number): void {
    this._sx += dx;
    this._sy += dy;
  }

  /** Sideways jitter while hitstop freezes the actor (the hit target). */
  hitShake(seconds = 0.12): void {
    this._shake = Math.max(this._shake, seconds);
  }

  /** Brief white flash (called by the Fx layer on hits). */
  flash(seconds = 0.12): void {
    this._flash = seconds;
  }

  /** Updates the view from the actor; `alpha` = fraction of the next tick already elapsed. */
  sync(a: Actor, alpha: number, dt: number): void {
    const frozen = a.freeze > 0;
    const t = frozen ? 1 : alpha;
    this._pos.set(a.prevX + (a.x - a.prevX) * t, a.prevY + (a.y - a.prevY) * t, 0);
    if (this._shake > 0) {
      this._shake -= dt;
      if (frozen) {
        this._shakeSign = -this._shakeSign;
        this._pos.x += this._shakeSign * this.hitShakeAmount;
      }
    }
    this.transform.position = this._pos;
    this.squash(dt);
    this.orient(a, dt);
    const sprite = this._sprite;
    if (sprite) {
      if (!this.alignToVelocity) sprite.flipX = (a.facing < 0) === this.artFacesRight;
      this._flash = Math.max(0, this._flash - dt);
      let f = this._flash > 0 ? 1 : 0;
      if (this._flashMode === 0) {
        const mat = sprite.sharedMaterial;
        // The shader loads after the material: decide once it is there.
        if (mat?.shader) this._flashMode = mat.hasProperty('_Flash') ? 1 : 2;
      }
      if (this._flashMode === 1) {
        if (this.outlineTarget > 0) this._outlineHold = 1.5;
        else if (this._outlineHold > 0) this._outlineHold -= dt;
        const goal = this._outlineHold > 0 ? 1 : 0;
        const step = this.outlineFade > 0 ? dt / this.outlineFade : 1;
        this._outline = goal > this._outline ? Math.min(goal, this._outline + step) : Math.max(goal, this._outline - step);
        const shown = Math.round(this._outline * 32) / 32;
        if (f !== this._flashShown || shown !== this._outlineShown) {
          this._flashShown = f;
          this._outlineShown = shown;
          const block = (this._block ??= new MaterialPropertyBlock());
          block.setFloat('_Flash', f * 0.85);
          block.setFloat('_Outline', shown);
          sprite.setPropertyBlock(block);
        }
        f = 0;
      }
      const tint = this.tint;
      this._color.r = f ? this.flashColor.r : tint.r;
      this._color.g = f ? this.flashColor.g : tint.g;
      this._color.b = f ? this.flashColor.b : tint.b;
      this._color.a = this.opacity(a) * tint.a;
      sprite.color = this._color;
    }
    this.animate(a, frozen ? 0 : alpha);
  }

  /** Springs the squash & stretch back to the base scale (a damped spring: one small overshoot). */
  private squash(dt: number): void {
    if (this.squashStiffness <= 0) return;
    if (this._sx === 0 && this._sy === 0 && this._svx === 0 && this._svy === 0) {
      if (this._scaled) {
        this._scaled = false;
        this.transform.localScale = this._baseScale;
      }
      return;
    }
    const h = Math.min(dt, 1 / 30);
    const k = this.squashStiffness;
    const c = this.squashDamping;
    this._svx += (-k * this._sx - c * this._svx) * h;
    this._svy += (-k * this._sy - c * this._svy) * h;
    this._sx += this._svx * h;
    this._sy += this._svy * h;
    if (Math.abs(this._sx) + Math.abs(this._sy) < 0.002 && Math.abs(this._svx) + Math.abs(this._svy) < 0.05) {
      this._sx = this._sy = this._svx = this._svy = 0;
    }
    const b = this._baseScale;
    this._scale.set(b.x * (1 + this._sx), b.y * (1 + this._sy), b.z);
    this.transform.localScale = this._scale;
    this._scaled = true;
  }

  /** Rotation of projectiles: along the velocity, or spinning. */
  private orient(a: Actor, dt: number): void {
    if (this.alignToVelocity) {
      if (a.vx !== 0 || a.vy !== 0) this._angle = (Math.atan2(a.vy, a.vx) * 180) / Math.PI;
    } else if (this.spinSpeed !== 0) {
      this._angle += this.spinSpeed * dt * (a.facing < 0 ? -1 : 1);
    } else return;
    this._euler.set(0, 0, this._angle);
    this.transform.eulerAngles = this._euler;
  }

  private opacity(a: Actor): number {
    if (a instanceof Projectile) return Math.min(1, (a.def.lifetime - a.life) / 8);
    if (a.dead && a instanceof EnemyActor) {
      const left = a.def.corpseTicks - a.stateTick;
      return Math.min(1, Math.max(0, left / 20));
    }
    if (a.iframes > 0 && a.state !== 'dash' && !a.dead) return (a.iframes >> 2) & 1 ? 0.35 : 1;
    return 1;
  }

  private animate(a: Actor, alpha: number): void {
    const anim = this._anim;
    if (!anim) return;
    let clip = clipName(a);
    if (!anim.hasClip(clip)) clip = this.fallbackClip;
    const len = anim.getClipLength(clip);
    if (len <= 0) return;
    let nt: number;
    const progress = scrubbedProgress(a);
    if (progress >= 0) nt = progress;
    else {
      const seconds = (a.stateTick + alpha) / SIM_HZ;
      nt = LOOPING.has(a.state) ? (seconds / len) % 1 : Math.min(seconds / len, 0.999);
    }
    const time = nt * len;
    anim.sampleClip(clip, time);
    this.fireEvents(anim, clip, time, len, a.stateTick);
  }

  /**
   * Fires the clip events in (last time, time] like Unity's Animator does while a clip plays forward. A new clip
   * (or the state starting over) begins at its own start, so an event at 0 fires; a looping clip that wrapped fires
   * the tail and the head. Time standing still (hit-stop) fires nothing.
   */
  private fireEvents(anim: Animator, clip: string, time: number, len: number, tick: number): void {
    const events = this.eventsOf(anim, clip);
    const restarted = clip !== this._lastClip || tick < this._lastTick;
    const from = restarted ? -1e-6 : this._lastTime;
    this._lastClip = clip;
    this._lastTime = time;
    this._lastTick = tick;
    if (events.length === 0 || time === from) return;
    if (time > from) this.fireRange(events, from, time);
    else {
      this.fireRange(events, from, len);
      this.fireRange(events, -1e-6, time);
    }
  }

  private fireRange(events: readonly AnimationEventData[], from: number, to: number): void {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.time > from && e.time <= to) this.gameObject.sendMessage(e.function, e.argument);
    }
  }

  private eventsOf(anim: Animator, clip: string): readonly AnimationEventData[] {
    const known = this._events.get(clip);
    if (known) return known;
    for (const ref of anim.clips) {
      const c = AnimationClip.fromRef(ref);
      if (c && c.name === clip) {
        this._events.set(clip, c.events);
        return c.events;
      }
    }
    return NO_EVENTS; // not cached: the clip may still be loading
  }
}

/** The clip name of an actor's current state (see the convention above). */
export function clipName(a: Actor): string {
  if (a.state === 'attack' && a.move) return moveClip(a.move);
  // charging: held in the wind-up pose of the charged move
  if (a.state === 'charge' && a instanceof PlayerActor && a.def.charge) {
    const m = findMove(a.def.moves, a.def.charge);
    if (m) return moveClip(m);
  }
  return CLIP_OF_STATE[a.state] ?? pascal(a.state);
}

/** The clip of a move: its `clip`, else the id's last part in PascalCase (aria.slash1 → Slash1). */
function moveClip(m: MoveDef): string {
  if (m.clip) return m.clip;
  return pascal(m.id.slice(m.id.lastIndexOf('.') + 1));
}

/** Wind-up pose shown while charging (fraction of the charged move's clip). */
const CHARGE_POSE = 0.12;

/** 0..1 progress of states timed by the Sim (attacks, ledge climb, dash), or -1 for clock-driven ones. */
function scrubbedProgress(a: Actor): number {
  if (a.state === 'attack' && a.move) return Math.min(a.moveFrame / a.move.frames, 0.999);
  if (a.state === 'charge') return CHARGE_POSE;
  if (a instanceof PlayerActor) {
    if (a.state === 'ledgeClimb') return Math.min(a.stateTick / ticks(a.def.movement.ledgeClimbTime), 0.999);
    if (a.state === 'dash') return Math.min(a.stateTick / ticks(a.def.movement.dashTime), 0.999);
  }
  return -1;
}

function pascal(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
