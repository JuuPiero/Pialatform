import type { MoveDef, ProjectileDef } from '../content/types';
import { SIM_DT } from '../core/math';
import type { ByteReader, ByteWriter } from '../net/codec';
import type { World } from '../world/World';
import { Actor } from './Actor';

/** The hit move of each projectile def: its hitbox is the projectile's own box, active for its whole life. */
const _hitMoves = new Map<ProjectileDef, MoveDef>();

function hitMoveOf(def: ProjectileDef): MoveDef {
  let m = _hitMoves.get(def);
  if (!m) {
    m = { ...def.hit, frames: def.lifetime, cancelFrom: def.lifetime, next: '', hitboxes: [{ from: 0, to: def.lifetime - 1, x: 0, y: 0, w: def.w, h: def.h }] };
    _hitMoves.set(def, m);
  }
  return m;
}

/**
 * Something released by a move (arrow, knife, wind blade, quake, vortex, outro). An Actor so the views, the event
 * stream and hit resolution treat it like any other attacker: its "move" is always active, it hits with its owner's
 * stats for its owner's team, and nothing can hit it.
 */
export class Projectile extends Actor {
  /** Ticks lived. */
  life = 0;
  /** What the releasing move counts as for its owner's talents (MOVE_* of Sim/rpg/talents.ts; server side only). */
  kind = 5;

  constructor(
    id: number,
    readonly def: ProjectileDef,
    /** The actor that released it (stats, team, energy / resonance credit). */
    readonly owner: Actor,
    x: number,
    y: number,
    facing: number,
    angleOffset: number,
  ) {
    super(id, owner.team, owner.stats);
    this.w = def.w;
    this.h = def.h;
    this.x = x;
    this.y = y - def.h * 0.5;
    this.prevX = this.x;
    this.prevY = this.y;
    this.facing = facing;
    const rad = ((def.angle + angleOffset) * Math.PI) / 180;
    this.vx = facing * def.speed * Math.cos(rad);
    this.vy = def.speed * Math.sin(rad) + def.vy;
    this.move = hitMoveOf(def);
    this.setState('fly');
  }

  netWrite(o: ByteWriter): void {
    super.netWrite(o);
    o.f64(this.life);
  }

  netRead(i: ByteReader): void {
    super.netRead(i);
    this.life = i.f64();
  }

  protected netMove(_id: string): MoveDef | null {
    return hitMoveOf(this.def);
  }

  get isProjectile(): boolean {
    return true;
  }

  tick(w: World): void {
    const d = this.def;
    this.moveFrame = this.life;
    if (++this.life >= d.lifetime) {
      this.removed = true;
      return;
    }
    if (d.hitInterval > 0 && this.life % d.hitInterval === 0) this.hitIds.length = 0;
    if (d.follow) {
      this.x = this.owner.x;
      this.y = this.owner.y + this.owner.h * 0.5 - d.h * 0.5;
      this.facing = this.owner.facing;
    } else {
      this.vy -= d.gravity * SIM_DT;
      this.x += this.vx * SIM_DT;
      this.y += this.vy * SIM_DT;
      if (d.stopOnWall && w.room.grid.isSolid(Math.floor(this.x), Math.floor(this.y + d.h * 0.5))) {
        this.removed = true;
        return;
      }
      if (this.y < w.rules.killPlaneY) this.removed = true;
    }
    if (d.pull > 0) this.pullTargets(w);
  }

  /** Draws enemies around it toward its center (they still walk / fall themselves). */
  private pullTargets(w: World): void {
    const d = this.def;
    const cy = this.y + d.h * 0.5;
    const r2 = d.pullRadius * d.pullRadius;
    const grid = w.room.grid;
    for (const t of w.actors) {
      if (t.team === this.team || t.dead || t.isProjectile || t.heavy) continue;
      const dx = this.x - t.x, dy = cy - (t.y + t.h * 0.5);
      if (dx * dx + dy * dy > r2 || Math.abs(dx) < 0.15) continue;
      const nx = t.x + Math.sign(dx) * d.pull * SIM_DT;
      if (t.fitsAt(grid, nx, t.y)) t.x = nx;
    }
  }

  /** After a hit landed (hit resolution calls it). */
  onHit(): void {
    if (!this.def.pierce) this.removed = true;
  }

  protected enterHurt(_w: World): void {}

  protected enterDead(_w: World): void {}
}
