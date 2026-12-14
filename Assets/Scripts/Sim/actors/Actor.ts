import type { HitboxDef, MoveDef, StatsDef } from '../content/types';
import { HIT_BREAK, HIT_KILL, SimEvent } from '../core/events';
import { Box } from '../core/math';
import type { ByteReader, ByteWriter } from '../net/codec';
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
  /** Element mark left by elemental hits ('' = none) and its ticks left (-1 = innate, never fades). */
  aura = '';
  auraTicks = 0;
  /** Reaction debuffs: defense lowered by `shred`, extra crit damage taken, for `debuffTicks`. */
  shred = 0;
  critTaken = 0;
  debuffTicks = 0;
  /** Ticks it can't walk (Undertow). */
  rooted = 0;
  /** Ticks left of a poise break (stunned, takes more damage). */
  broken = 0;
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

  netWrite(o: ByteWriter): void {
    super.netWrite(o);
    o.f64(this.facing);
    o.f64(this.prevX);
    o.f64(this.prevY);
    o.f64(this.hp);
    o.f64(this.poise);
    o.str(this.state);
    o.f64(this.stateTick);
    o.f64(this.freeze);
    o.f64(this.iframes);
    o.f64(this.stun);
    o.str(this.move ? this.move.id : '');
    o.f64(this.moveFrame);
    o.u16(this.hitIds.length);
    for (const id of this.hitIds) o.u32(id);
    o.u8((this.dead ? 1 : 0) | (this.removed ? 2 : 0) | (this._moveStarted ? 4 : 0));
    o.str(this.aura);
    o.f64(this.auraTicks);
    o.f64(this.shred);
    o.f64(this.critTaken);
    o.f64(this.debuffTicks);
    o.f64(this.rooted);
    o.f64(this.broken);
  }

  netRead(i: ByteReader): void {
    super.netRead(i);
    this.facing = i.f64();
    this.prevX = i.f64();
    this.prevY = i.f64();
    this.hp = i.f64();
    this.poise = i.f64();
    this.state = i.str();
    this.stateTick = i.f64();
    this.freeze = i.f64();
    this.iframes = i.f64();
    this.stun = i.f64();
    const move = i.str();
    this.move = move ? this.netMove(move) : null;
    this.moveFrame = i.f64();
    const n = i.u16();
    this.hitIds.length = 0;
    for (let k = 0; k < n; k++) this.hitIds.push(i.u32());
    const b = i.u8();
    this.dead = (b & 1) !== 0;
    this.removed = (b & 2) !== 0;
    this._moveStarted = (b & 4) !== 0;
    this.aura = i.str();
    this.auraTicks = i.f64();
    this.shred = i.f64();
    this.critTaken = i.f64();
    this.debuffTicks = i.f64();
    this.rooted = i.f64();
    this.broken = i.f64();
  }

  /** The move of this actor called `id` (network state names moves by id). */
  protected netMove(_id: string): MoveDef | null {
    return null;
  }

  get maxHp(): number {
    return this.stats.hp;
  }

  /** Projectiles hit but are never hit. */
  get isProjectile(): boolean {
    return false;
  }

  /** Bosses ignore knockback, pulls and roots. */
  get heavy(): boolean {
    return false;
  }

  /** Counts down marks, debuffs and breaks (every tick, even during hitstop). */
  tickStatus(): void {
    if (this.auraTicks > 0 && --this.auraTicks === 0) this.aura = '';
    if (this.debuffTicks > 0 && --this.debuffTicks === 0) {
      this.shred = 0;
      this.critTaken = 0;
    }
    if (this.rooted > 0) this.rooted--;
    if (this.broken > 0) this.broken--;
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
    if (m.iframes) this.iframes = Math.max(this.iframes, m.iframes);
    this.setState('attack');
    this.stateTick = 0;
    w.events.emit(new SimEvent('attack', this.id, 0, this.x, this.y, 0, 0, m.id));
  }

  /**
   * Advances the current move by one frame — releasing its projectiles and teleports of that frame — and returns
   * true when it has ended (move cleared).
   */
  protected advanceMove(w: World): boolean {
    const m = this.move;
    if (!m) return true;
    if (this._moveStarted) this._moveStarted = false;
    else this.moveFrame++;
    if (this.moveFrame >= m.frames) {
      this.move = null;
      return true;
    }
    const f = this.moveFrame;
    if (m.spawns) {
      for (const s of m.spawns) {
        if (s.frame !== f) continue;
        const n = s.count ?? 1;
        const spread = s.spread ?? 0;
        for (let i = 0; i < n; i++) w.spawnProjectile(s.projectile, this, this.x + this.facing * s.x, this.y + s.y, (i - (n - 1) * 0.5) * spread);
      }
    }
    if (m.blink && m.blink.frame === f) this.blink(w, m.blink.distance);
    return false;
  }

  /** Teleports up to `distance` tiles forward, in small steps that stop before a wall. */
  private blink(w: World, distance: number): void {
    const grid = w.room.grid;
    const fromX = this.x;
    const step = 0.25 * this.facing;
    for (let d = 0; d < distance; d += 0.25) {
      const nx = this.x + step;
      if (!this.fitsAt(grid, nx, this.y)) break;
      this.x = nx;
    }
    this.prevX = this.x;
    w.events.emit(new SimEvent('blink', this.id, 0, fromX, this.y));
  }

  /**
   * Applies a hit: damage, poise, knockback (toward `dir`), hitstun. Returns HIT_* flags. Callers have already
   * checked team and invulnerability.
   */
  takeHit(w: World, damage: number, dir: number, m: MoveDef, poiseDamage = m.poiseDamage): number {
    let flags = 0;
    this.hp = Math.max(0, this.hp - damage);
    if (this.hp === 0) {
      this.die(w);
      return HIT_KILL;
    }
    // super armor (charged attacks): the damage lands, the move goes on
    if (this.move && this.move.armor) return flags;
    let flinch = this.stats.poise === 0 || this.broken > 0;
    let stun = m.hitstun;
    if (this.stats.poise > 0 && this.broken === 0) {
      this.poise -= poiseDamage;
      if (this.poise <= 0) {
        this.poise = this.stats.poise;
        flinch = true;
        flags |= HIT_BREAK;
        this.broken = w.rules.breakTicks;
        stun = Math.max(stun, w.rules.breakTicks);
      }
    }
    if (flinch && stun > 0) {
      this.move = null;
      this.stun = Math.max(this.stun, stun);
      if (!this.heavy) {
        this.vx = dir * m.knockbackX;
        this.vy = m.knockbackY;
      }
      this.setState('hurt');
      this.stateTick = 0;
      this.enterHurt(w);
    }
    return flags;
  }

  /**
   * Knocked off balance without damage (a parried attack, a broken guard): poise damage (its break as in takeHit), then
   * `stun` ticks of hurt with a small push toward `dir` — for heavy actors only when the poise broke. HIT_* flags.
   */
  stagger(w: World, dir: number, stun: number, poiseDamage: number): number {
    let flags = 0;
    if (this.stats.poise > 0 && this.broken === 0) {
      this.poise -= poiseDamage;
      if (this.poise <= 0) {
        this.poise = this.stats.poise;
        flags |= HIT_BREAK;
        this.broken = w.rules.breakTicks;
        stun = Math.max(stun, w.rules.breakTicks);
      }
    }
    if (this.heavy && (flags & HIT_BREAK) === 0) return flags;
    this.move = null;
    this.stun = Math.max(this.stun, stun);
    if (!this.heavy) {
      this.vx = dir * 3;
      this.vy = 0;
    }
    this.setState('hurt');
    this.stateTick = 0;
    this.enterHurt(w);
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
