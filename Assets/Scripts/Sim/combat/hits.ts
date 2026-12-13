import type { Actor } from '../actors/Actor';
import { EnemyActor } from '../actors/EnemyActor';
import type { MoveDef } from '../content/types';
import { HIT_CRIT, SimEvent } from '../core/events';
import { Box } from '../core/math';
import type { World } from '../world/World';
import { DamageRoll, rollDamage } from './damage';

const _hit = new Box();
const _hurt = new Box();
const _roll = new DamageRoll();
/** Contact damage of an enemy body, as a move (no hitstop, short stun). */
const _contact: MoveDef = {
  id: 'contact',
  frames: 1,
  hitboxes: [],
  power: 0,
  knockbackX: 0,
  knockbackY: 0,
  hitstop: 4,
  hitstun: 18,
  poiseDamage: 0,
  cancelFrom: 0,
  next: '',
  lunge: 0,
  lungeFrames: 0,
};

/**
 * Resolves the hits of this tick, after every actor moved: active move hitboxes against the hurtboxes of the other
 * team (each target once per move), then enemy contact damage. Hitstop freezes attacker and target.
 */
export function resolveHits(w: World): void {
  const actors = w.actors;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (a.dead || a.freeze > 0) continue;
    const hb = a.activeHitbox();
    if (!hb || !a.move) continue;
    a.hitboxBox(hb, _hit);
    for (let j = 0; j < actors.length; j++) {
      const t = actors[j];
      if (t.team === a.team || t.dead || t.iframes > 0 || a.hitIds.indexOf(t.id) >= 0) continue;
      if (!_hit.overlaps(t.hurtbox(_hurt))) continue;
      a.hitIds.push(t.id);
      applyHit(w, a, t, a.move, a.move.power, a.facing);
    }
  }
  for (let i = 0; i < actors.length; i++) {
    const e = actors[i];
    if (!(e instanceof EnemyActor) || e.dead || e.def.contactPower <= 0) continue;
    e.hurtbox(_hit);
    for (let j = 0; j < actors.length; j++) {
      const t = actors[j];
      if (t.team === e.team || t.dead || t.iframes > 0) continue;
      if (!_hit.overlaps(t.hurtbox(_hurt))) continue;
      _contact.knockbackX = e.def.contactKnockbackX;
      _contact.knockbackY = e.def.contactKnockbackY;
      applyHit(w, e, t, _contact, e.def.contactPower, t.x >= e.x ? 1 : -1);
    }
  }
}

function applyHit(w: World, a: Actor, t: Actor, m: MoveDef, power: number, dir: number): void {
  rollDamage(a.stats, power, 0, t.stats, w.rng, _roll);
  const flags = t.takeHit(w, _roll.amount, dir, m) | (_roll.crit ? HIT_CRIT : 0);
  if (m.hitstop > 0) {
    a.freeze = Math.max(a.freeze, m.hitstop);
    t.freeze = Math.max(t.freeze, m.hitstop);
  }
  // contact point: middle of the overlap
  const x = (Math.max(_hit.x, _hurt.x) + Math.min(_hit.x + _hit.w, _hurt.x + _hurt.w)) * 0.5;
  const y = (Math.max(_hit.y, _hurt.y) + Math.min(_hit.y + _hit.h, _hurt.y + _hurt.h)) * 0.5;
  w.events.emit(new SimEvent('hit', a.id, t.id, x, y, _roll.amount, flags, m.id));
}
