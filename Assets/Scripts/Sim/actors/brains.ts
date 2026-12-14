import type { BossAttackDef, PhaseDef } from '../content/types';
import { SimEvent } from '../core/events';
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

/**
 * Data-driven boss (enemy `phases`): enters the next phase when its health ratio drops to it (aura change + an
 * invulnerable enter move), walks toward its target and picks a weighted random attack among those whose range
 * covers the target's distance.
 */
export class BossBrain implements Brain {
  think(e: EnemyActor, w: World): void {
    const phases = e.def.phases!;
    const next = e.phase + 1;
    if (next < phases.length && e.hp <= phases[next].hpBelow * e.maxHp) {
      this.enterPhase(e, w, next);
      return;
    }
    const ph = phases[e.phase];
    const target = w.nearestPlayer(e.x, e.y, e.def.ai.aggroRange);
    if (!target) {
      e.vx = approach(e.vx, 0, 30 * SIM_DT);
      e.setState('idle');
      return;
    }
    const dx = target.x - e.x;
    const dist = Math.abs(dx);
    e.facing = sign(dx) || e.facing;
    if (e.attackCooldown === 0 && e.grounded) {
      const m = this.pick(ph, dist, w);
      if (m) {
        e.attack(w, m);
        e.attackCooldown = ph.attackCooldown;
        return;
      }
    }
    if (dist > e.def.ai.attackRange && e.rooted === 0) {
      e.vx = e.facing * ph.moveSpeed;
      e.setState('walk');
    } else {
      e.vx = approach(e.vx, 0, 30 * SIM_DT);
      e.setState('idle');
    }
  }

  private enterPhase(e: EnemyActor, w: World, i: number): void {
    const ph = e.def.phases![i];
    e.phase = i;
    e.aura = ph.aura;
    e.auraTicks = ph.aura ? -1 : 0;
    w.events.emit(new SimEvent('phase', e.id, 0, e.x, e.y, i, 0, ph.aura));
    if (ph.enterMove) {
      e.attack(w, ph.enterMove);
      e.attackCooldown = ph.attackCooldown;
    }
  }

  private pick(ph: PhaseDef, dist: number, w: World): string {
    return pickAttack(ph.attacks, dist, w);
  }
}

/** Weighted random attack whose range covers `dist`, or '' when none does. */
function pickAttack(attacks: BossAttackDef[], dist: number, w: World): string {
  let total = 0;
  for (const a of attacks) if (dist >= a.minRange && dist <= a.maxRange) total += a.weight;
  if (total <= 0) return '';
  let r = w.rng.range(0, total);
  for (const a of attacks) {
    if (dist < a.minRange || dist > a.maxRange) continue;
    r -= a.weight;
    if (r < 0) return a.move;
  }
  return '';
}

/**
 * A fighter with several attacks picked by distance (`ai.attacks`, weighted like boss phases) that keeps
 * `ai.keepAway` tiles from its target: archers back off (facing it) when it comes closer, brawlers walk in to
 * `ai.attackRange`. Without a target it patrols around its spawn like a skeleton.
 */
export class FighterBrain implements Brain {
  private readonly _patrol = new SkeletonBrain();

  think(e: EnemyActor, w: World): void {
    const ai = e.def.ai;
    const target = w.nearestPlayer(e.x, e.y, ai.aggroRange);
    if (!target || Math.abs(target.y - e.y) >= 3) {
      this._patrol.think(e, w);
      return;
    }
    const dx = target.x - e.x;
    const dist = Math.abs(dx);
    e.facing = sign(dx) || e.facing;
    if (e.attackCooldown === 0 && e.grounded && ai.attacks) {
      const m = pickAttack(ai.attacks, dist, w);
      if (m) {
        e.attack(w, m);
        return;
      }
    }
    const keep = ai.keepAway ?? 0;
    if (dist < keep && e.rooted === 0 && this.roomBehind(e, w)) {
      e.vx = -e.facing * e.def.moveSpeed * 1.4;
      e.setState('walk');
    } else if (dist > Math.max(ai.attackRange, keep + 0.5) && e.rooted === 0 && e.groundAhead(w) && e.wallDir !== e.facing) {
      e.vx = e.facing * e.def.moveSpeed * 1.6;
      e.setState('walk');
    } else {
      e.vx = approach(e.vx, 0, 30 * SIM_DT);
      e.setState('idle');
    }
  }

  /** Floor behind it and no wall: it can back off. */
  private roomBehind(e: EnemyActor, w: World): boolean {
    if (!e.grounded || e.wallDir === -e.facing) return false;
    e.facing = -e.facing;
    const ok = e.groundAhead(w);
    e.facing = -e.facing;
    return ok;
  }
}

export function createBrain(type: string): Brain {
  if (type === 'slime') return new SlimeBrain();
  if (type === 'skeleton') return new SkeletonBrain();
  if (type === 'boss') return new BossBrain();
  if (type === 'fighter') return new FighterBrain();
  throw new Error(`Unknown enemy ai '${type}'`);
}
