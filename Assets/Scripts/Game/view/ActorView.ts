import { AnimationClip, Animator, Color, MonoBehaviour, SpriteRenderer, Vector3 } from '@pia/core';
import type { AnimationEventData } from '@pia/core';
import type { Actor } from '../../Sim/actors/Actor';
import { EnemyActor } from '../../Sim/actors/EnemyActor';
import { PlayerActor } from '../../Sim/actors/PlayerActor';
import { SIM_HZ, ticks } from '../../Sim/core/math';

/** States whose clip loops; every other state's clip plays once and holds its last frame. */
const LOOPING = new Set(['idle', 'run', 'walk', 'fall', 'wallSlide', 'ledgeHang']);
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
  /** Tint while flashing after a hit (a white flash shader comes with the effects pass). */
  flashColor = new Color(1, 0.4, 0.4, 1);

  actorId = 0;
  private _anim: Animator | null = null;
  private _sprite: SpriteRenderer | null = null;
  private _flash = 0;
  private readonly _pos = new Vector3();
  private readonly _color = new Color(1, 1, 1, 1);
  /** Clip events by clip name (sampleClip doesn't fire them: the view fires the ones its time crosses). */
  private readonly _events = new Map<string, readonly AnimationEventData[]>();
  private _lastClip = '';
  private _lastTime = -1;
  private _lastTick = -1;

  awake(): void {
    this._anim = this.getComponent(Animator);
    this._sprite = this.getComponent(SpriteRenderer);
    if (this._anim) {
      this._anim.playAutomatically = false;
      this._anim.speed = 0;
    }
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
    this.transform.position = this._pos;
    const sprite = this._sprite;
    if (sprite) {
      sprite.flipX = (a.facing < 0) === this.artFacesRight;
      this._flash = Math.max(0, this._flash - dt);
      const f = this._flash > 0 ? 1 : 0;
      const c = this._color;
      c.r = f ? this.flashColor.r : 1;
      c.g = f ? this.flashColor.g : 1;
      c.b = f ? this.flashColor.b : 1;
      c.a = this.opacity(a);
      sprite.color = c;
    }
    this.animate(a, frozen ? 0 : alpha);
  }

  private opacity(a: Actor): number {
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
    if (!anim.hasClip(clip)) clip = 'Idle';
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
  if (a.state === 'attack' && a.move) {
    const id = a.move.id;
    return pascal(id.slice(id.lastIndexOf('.') + 1));
  }
  return CLIP_OF_STATE[a.state] ?? pascal(a.state);
}

/** 0..1 progress of states timed by the Sim (attacks, ledge climb, dash), or -1 for clock-driven ones. */
function scrubbedProgress(a: Actor): number {
  if (a.state === 'attack' && a.move) return Math.min(a.moveFrame / a.move.frames, 0.999);
  if (a instanceof PlayerActor) {
    if (a.state === 'ledgeClimb') return Math.min(a.stateTick / ticks(a.def.movement.ledgeClimbTime), 0.999);
    if (a.state === 'dash') return Math.min(a.stateTick / ticks(a.def.movement.dashTime), 0.999);
  }
  return -1;
}

function pascal(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
