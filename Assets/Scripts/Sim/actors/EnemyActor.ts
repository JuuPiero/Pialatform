import { findMove } from '../content/ContentDB';
import type { EnemyDef, MoveDef } from '../content/types';
import { SIM_DT, approach } from '../core/math';
import type { ByteReader, ByteWriter } from '../net/codec';
import type { World } from '../world/World';
import { Actor } from './Actor';
import { createBrain, type Brain } from './brains';

/**
 * A computer-controlled enemy. The shared states (hurt, attack frames, dead) are handled here; what it decides to
 * do in between comes from its Brain (chosen by `def.ai.type`).
 *
 * States: idle, walk, hop, attack, hurt, dead.
 */
export class EnemyActor extends Actor {
  readonly brain: Brain;
  /** Spawn point (patrols are centered on it). */
  readonly homeX: number;
  /** Ticks before the next attack is allowed. */
  attackCooldown = 0;
  /** Boss phase index (def.phases). */
  phase = 0;

  constructor(
    id: number,
    readonly def: EnemyDef,
    x: number,
    y: number,
  ) {
    super(id, 'enemies', def.stats);
    this.w = def.body.w;
    this.h = def.body.h;
    this.x = x;
    this.y = y;
    this.homeX = x;
    this.facing = -1;
    // no attack the instant a player shows up: the first one comes after a full cooldown
    this.attackCooldown = def.ai.attackCooldown;
    this.brain = createBrain(def.ai.type);
    const aura = def.phases?.length ? def.phases[0].aura : def.aura;
    if (aura) {
      this.aura = aura;
      this.auraTicks = -1;
    }
  }

  netWrite(o: ByteWriter): void {
    super.netWrite(o);
    o.f64(this.attackCooldown);
    o.f64(this.phase);
  }

  netRead(i: ByteReader): void {
    super.netRead(i);
    this.attackCooldown = i.f64();
    this.phase = i.f64();
  }

  protected netMove(id: string): MoveDef | null {
    return (findMove(this.def.moves, id) as MoveDef | undefined) ?? null;
  }

  get heavy(): boolean {
    return this.def.boss === true;
  }

  /** Blocking hits from the front (def.guard): not while attacking, hurt, broken or dead. */
  get guarding(): boolean {
    return this.def.guard === true && this.broken === 0 && !this.dead && this.state !== 'attack' && this.state !== 'hurt';
  }

  tick(w: World): void {
    if (this.attackCooldown > 0) this.attackCooldown--;
    if (this.iframes > 0) this.iframes--;
    switch (this.state) {
      case 'dead':
        if (this.stateTick >= this.def.corpseTicks) this.removed = true;
        this.friction();
        break;
      case 'hurt':
        if (this.stun > 0) this.stun--;
        if (this.grounded) this.friction();
        if (this.stun === 0) this.setState('idle');
        break;
      case 'attack': {
        // lunging attacks dash forward during their first frames, stopping in front of the player they reach
        const m = this.move;
        if (m && m.lungeFrames > 0 && this.grounded) {
          if (this.moveFrame < m.lungeFrames && !this.reached(w)) this.vx = this.facing * m.lunge;
          else this.vx = approach(this.vx, 0, 150 * SIM_DT);
        } else this.friction();
        if (this.advanceMove(w)) this.setState('idle');
        break;
      }
      default:
        this.brain.think(this, w);
        if (this.rooted > 0 && this.grounded) this.vx = 0;
    }
    this.fall(this.def.gravity, this.def.maxFallSpeed, SIM_DT);
    this.sweep(w.room.grid, SIM_DT);
    this.stateTick++;
  }

  /** Starts a move by id (brains call it to attack). */
  attack(w: World, id: string): void {
    const m = findMove(this.def.moves, id);
    if (!m) throw new Error(`${this.def.id}: no move '${id}'`);
    this.vx = 0;
    this.attackCooldown = this.def.ai.attackCooldown;
    this.startMove(w, m as MoveDef);
  }

  /** A player stands right in front (a lunge stops there). */
  private reached(w: World): boolean {
    const p = w.nearestPlayer(this.x, this.y, 3);
    return p !== null && (p.x - this.x) * this.facing < this.w * 0.5 + p.w * 0.5 + 0.35;
  }

  /** True if there is floor under the cell just ahead in the facing direction (no walking off ledges). */
  groundAhead(w: World): boolean {
    const grid = w.room.grid;
    const cx = Math.floor(this.x + this.facing * (this.w * 0.5 + 0.1));
    return grid.get(cx, Math.round(this.y) - 1) !== 0 && !grid.isSolid(cx, Math.round(this.y));
  }

  private friction(): void {
    if (this.grounded) this.vx = approach(this.vx, 0, 30 * SIM_DT);
  }

  protected enterHurt(_w: World): void {}

  protected enterDead(w: World): void {
    w.enemyKilled(this);
    // the region's boss down: cleared (unless another boss of the room still stands)
    if (!this.def.boss) return;
    for (const a of w.actors) if (a !== this && a instanceof EnemyActor && a.def.boss && !a.dead) return;
    w.complete(this.id);
  }
}
