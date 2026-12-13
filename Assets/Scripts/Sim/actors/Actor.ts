import type { HitboxDef, MoveDef, StatsDef } from '../content/types';
import { HIT_BREAK, HIT_KILL, SimEvent } from '../core/events';
import { Box } from '../core/math';
import { Body } from '../world/Body';
import type { World } from '../world/World';

export type Team = 'players' | 'enemies';

/**
 * Something that lives in the world, moves against the grid and takes part in combat. Subclasses implement the
 * per-tick behaviour (`tick`) and their reactions (`enterHurt`, `enterDead`); everything shared — health, poise,
 * move frames, hitboxes — is here.
 */
export abstract class Actor extends Body {
  facing = 1;
  /** Position at the start of the last tick (views interpolate between it and x / y). */
  prevX = 0;
  prevY = 0;
  hp: number;
  poise: number;
  /** State name (the presentation maps it to an animation). */
  state = 'idle';
  /** Ticks since the state was entered. */
  stateTick = 0;
  /** Hitstop: the actor is frozen while > 0. */
  freeze = 0;
  /** Invulnerable while > 0. */
  iframes = 0;
  /** Hitstun left (ticks). */
  stun = 0;
  /** Move being performed, its current frame (tick index) and the targets it already hit. */
  move: MoveDef | null = null;
  moveFrame = 0;
  readonly hitIds: number[] = [];
  dead = false;
  /** Set when the actor must leave the world at the end of the tick. */
  removed = false;
  private _moveStarted = false;

  constructor(
    readonly id: number,
    readonly team: Team,
    readonly stats: StatsDef,
  ) {
    super();
    this.hp = stats.hp;
    this.poise = stats.poise;
  }

  get maxHp(): number {
    return this.stats.hp;
  }

  /** Called every tick before `tick`, even during hitstop (input sampling must not miss presses). */
  preTick(_w: World): void {}

  abstract tick(w: World): void;

  /** Reaction to a flinching hit: knockback velocity already set. */
  protected abstract enterHurt(w: World): void;

  protected abstract enterDead(w: World): void;

  setState(s: string): void {
    if (this.state !== s) {
      this.state = s;
      this.stateTick = 0;
    }
  }

  hurtbox(out: Box): Box {
    return out.set(this.left, this.y, this.w, this.h);
  }

  /** The hitbox of the current move active on this frame, or null. */
  activeHitbox(): HitboxDef | null {
    const m = this.move;
    if (!m) return null;
    for (const h of m.hitboxes) if (this.moveFrame >= h.from && this.moveFrame <= h.to) return h;
    return null;
  }

  /** World box of a hitbox (mirrored by facing). */
  hitboxBox(h: HitboxDef, out: Box): Box {
    const cx = this.x + this.facing * h.x;
    return out.set(cx - h.w * 0.5, this.y + h.y, h.w, h.h);
  }

  protected startMove(w: World, m: MoveDef): void {
    this.move = m;
    this.moveFrame = 0;
    this._moveStarted = true;
    this.hitIds.length = 0;
    this.setState('attack');
    this.stateTick = 0;
    w.events.emit(new SimEvent('attack', this.id, 0, this.x, this.y, 0, 0, m.id));
  }

  /** Advances the current move by one frame; returns true when it has ended (move cleared). */
  protected advanceMove(): boolean {
    const m = this.move;
    if (!m) return true;
    if (this._moveStarted) this._moveStarted = false;
    else this.moveFrame++;
    if (this.moveFrame >= m.frames) {
      this.move = null;
      return true;
    }
    return false;
  }

  /**
   * Applies a hit: damage, poise, knockback (toward `dir`), hitstun. Returns HIT_* flags. Callers have already
   * checked team and invulnerability.
   */
  takeHit(w: World, damage: number, dir: number, m: MoveDef): number {
    let flags = 0;
    this.hp = Math.max(0, this.hp - damage);
    if (this.hp === 0) {
      this.die(w);
      return HIT_KILL;
    }
    let flinch = this.stats.poise === 0;
    if (!flinch) {
      this.poise -= m.poiseDamage;
      if (this.poise <= 0) {
        this.poise = this.stats.poise;
        flinch = true;
        flags |= HIT_BREAK;
      }
    }
    if (flinch && m.hitstun > 0) {
      this.move = null;
      this.stun = m.hitstun;
      this.vx = dir * m.knockbackX;
      this.vy = m.knockbackY;
      this.setState('hurt');
      this.stateTick = 0;
      this.enterHurt(w);
    }
    return flags;
  }

  die(w: World): void {
    if (this.dead) return;
    this.dead = true;
    this.hp = 0;
    this.move = null;
    this.vx = 0;
    this.setState('dead');
    w.events.emit(new SimEvent('death', this.id, 0, this.x, this.y));
    this.enterDead(w);
  }

  /** Gravity step shared by every actor. */
  protected fall(gravity: number, maxFall: number, dt: number): void {
    this.vy -= gravity * dt;
    if (this.vy < -maxFall) this.vy = -maxFall;
  }
}
