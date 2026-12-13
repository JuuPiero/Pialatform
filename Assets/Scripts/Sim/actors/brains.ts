import { SIM_DT, approach, sign } from '../core/math';
import type { World } from '../world/World';
import type { EnemyActor } from './EnemyActor';

/** Decides what an enemy does when it is free to act (not hurt, attacking or dead). One instance per enemy. */
export interface Brain {
  think(e: EnemyActor, w: World): void;
}

/** Hops around; hops toward a player in range. Hurts by contact. */
export class SlimeBrain implements Brain {
  private _wait = 30;

  think(e: EnemyActor, w: World): void {
    const ai = e.def.ai;
    if (!e.grounded) {
      e.setState('hop');
      return;
    }
    e.vx = approach(e.vx, 0, 30 * SIM_DT);
    e.setState('idle');
    if (--this._wait > 0) return;
    const target = w.nearestPlayer(e.x, e.y, ai.aggroRange);
    let dir: number;
    let speed = ai.hopSpeedX;
    if (target) {
      dir = sign(target.x - e.x) || e.facing;
    } else {
      dir = w.rng.chance(0.5) ? 1 : -1;
      if (Math.abs(e.x + dir - e.homeX) > ai.patrolRange) dir = -dir;
      speed *= 0.5;
    }
    e.facing = dir;
    e.vx = dir * speed;
    e.vy = ai.hopSpeedY;
    e.grounded = false;
    e.setState('hop');
    this._wait = ai.hopInterval + w.rng.int(0, 20);
  }
}

/** Patrols around its spawn; chases a player in sight, stops in range and swings. */
export class SkeletonBrain implements Brain {
  think(e: EnemyActor, w: World): void {
    const ai = e.def.ai;
    const target = w.nearestPlayer(e.x, e.y, ai.aggroRange);
    if (target && Math.abs(target.y - e.y) < 2.5) {
      const dx = target.x - e.x;
      e.facing = sign(dx) || e.facing;
      if (Math.abs(dx) <= ai.attackRange) {
        e.vx = approach(e.vx, 0, 30 * SIM_DT);
        if (e.attackCooldown === 0 && e.grounded && ai.attackMove) e.attack(w, ai.attackMove);
        else e.setState('idle');
        return;
      }
      this.walk(e, w, e.def.moveSpeed * 1.6);
      return;
    }
    // patrol: turn at walls, ledges and the edge of the patrol range
    if ((e.facing > 0 && e.x > e.homeX + ai.patrolRange) || (e.facing < 0 && e.x < e.homeX - ai.patrolRange)) e.facing = -e.facing;
    this.walk(e, w, e.def.moveSpeed);
  }

  private walk(e: EnemyActor, w: World, speed: number): void {
    if (e.grounded && (!e.groundAhead(w) || e.wallDir === e.facing)) {
      e.vx = 0;
      e.setState('idle');
      if (!w.nearestPlayer(e.x, e.y, e.def.ai.aggroRange)) e.facing = -e.facing;
      return;
    }
    e.vx = e.facing * speed;
    e.setState('walk');
  }
}

export function createBrain(type: string): Brain {
  if (type === 'slime') return new SlimeBrain();
  if (type === 'skeleton') return new SkeletonBrain();
  throw new Error(`Unknown enemy ai '${type}'`);
}
