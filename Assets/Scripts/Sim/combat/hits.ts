import type { Actor } from '../actors/Actor';
import { EnemyActor } from '../actors/EnemyActor';
import { PlayerActor } from '../actors/PlayerActor';
import { Projectile } from '../actors/Projectile';
import type { MoveDef, ReactionDef } from '../content/types';
import { HIT_BREAK, HIT_CRIT, HIT_FINISH, HIT_FOCUS, HIT_GUARD_BREAK, HIT_REACTION, HIT_RIPOSTE, SimEvent } from '../core/events';
import { Box } from '../core/math';
import type { World } from '../world/World';
import { DamageRoll, rollDamage } from './damage';

const _hit = new Box();
const _hurt = new Box();
const _roll = new DamageRoll();

function moveTemplate(id: string): MoveDef {
  return {
    id,
    frames: 1,
    hitboxes: [],
    power: 0,
    knockbackX: 0,
    knockbackY: 0,
    hitstop: 0,
    hitstun: 0,
    poiseDamage: 0,
    cancelFrom: 0,
    next: '',
    lunge: 0,
    lungeFrames: 0,
  };
}

/** Contact damage of an enemy body, as a move (short stun). */
const _contact = moveTemplate('contact');
_contact.hitstop = 4;
_contact.hitstun = 18;
/** The area hit of a reaction (Overload blast, Conduct arc, Swirl gust). */
const _reactionHit = moveTemplate('reaction');
_reactionHit.hitstun = 20;
_reactionHit.poiseDamage = 15;

/**
 * Resolves the hits of this tick, after every actor moved: active move hitboxes (projectiles included) against the
 * hurtboxes of the other team (each target once per move), then enemy contact damage. Hitstop freezes attacker and
 * target. A player dashing into an attack in the first ticks of the dash makes a perfect dodge instead; one in a
 * parry stance facing it parries it (unless the move is unparryable), a guarding enemy facing it blocks it.
 */
export function resolveHits(w: World): void {
  const actors = w.actors;
  for (let i = 0; i < actors.length; i++) {
    const a = actors[i];
    if (a.dead || a.removed || a.freeze > 0) continue;
    const hb = a.activeHitbox();
    if (!hb || !a.move) continue;
    a.hitboxBox(hb, _hit);
    for (let j = 0; j < actors.length; j++) {
      const t = actors[j];
      if (t.team === a.team || t.dead || t.isProjectile || a.hitIds.indexOf(t.id) >= 0) continue;
      if (!_hit.overlaps(t.hurtbox(_hurt))) continue;
      if (t instanceof PlayerActor && t.parries(a.x, a.move)) {
        a.hitIds.push(t.id);
        parry(w, a, t);
        if (a.removed) break;
        continue;
      }
      if (t.iframes > 0) {
        if (t instanceof PlayerActor && t.tryPerfectDodge(w, a)) a.hitIds.push(t.id);
        continue;
      }
      a.hitIds.push(t.id);
      applyHit(w, a, t, a.move, a.move.power, a.facing);
      if (a.removed) break;
    }
  }
  for (let i = 0; i < actors.length; i++) {
    const e = actors[i];
    if (!(e instanceof EnemyActor) || e.dead || e.def.contactPower <= 0) continue;
    e.hurtbox(_hit);
    for (let j = 0; j < actors.length; j++) {
      const t = actors[j];
      if (t.team === e.team || t.dead || t.isProjectile) continue;
      if (!_hit.overlaps(t.hurtbox(_hurt))) continue;
      if (t instanceof PlayerActor && t.parries(e.x, null)) {
        parry(w, e, t);
        continue;
      }
      if (t.iframes > 0) {
        if (t instanceof PlayerActor) t.tryPerfectDodge(w, e);
        continue;
      }
      _contact.knockbackX = e.def.contactKnockbackX;
      _contact.knockbackY = e.def.contactKnockbackY;
      applyHit(w, e, t, _contact, e.def.contactPower, t.x >= e.x ? 1 : -1);
    }
  }
}

/** The actor a hit is credited to: a projectile's owner, else the attacker itself. */
function sourceOf(a: Actor): Actor {
  return a instanceof Projectile ? a.owner : a;
}

/** Middle of the overlap of the last hitbox / hurtbox pair (the contact point). */
function contactX(): number {
  return (Math.max(_hit.x, _hurt.x) + Math.min(_hit.x + _hit.w, _hurt.x + _hurt.w)) * 0.5;
}

function contactY(): number {
  return (Math.max(_hit.y, _hurt.y) + Math.min(_hit.y + _hit.h, _hurt.y + _hurt.h)) * 0.5;
}

/**
 * Player `p` parried attacker `a`: both freeze, a projectile is deflected (gone), an attacker in melee staggers
 * (bosses only lose poise unless it breaks); the parrier gets its riposte window.
 */
function parry(w: World, a: Actor, p: PlayerActor): void {
  const c = w.combat;
  const src = sourceOf(a);
  const x = contactX(), y = contactY();
  p.freeze = Math.max(p.freeze, c.parryHitstop);
  let deflected = 0;
  if (a instanceof Projectile) {
    a.removed = true;
    deflected = 1;
  } else if (!src.dead) {
    src.freeze = Math.max(src.freeze, c.parryHitstop);
    const dir = src.x >= p.x ? 1 : -1;
    if (src.stagger(w, dir, c.parryStun, c.parryPoise) & HIT_BREAK) w.events.emit(new SimEvent('poiseBreak', p.id, src.id, src.x, src.y + src.h));
  }
  p.onParry(w);
  w.events.emit(new SimEvent('parry', p.id, src.id, x, y, 0, deflected));
}

/**
 * A guarding enemy facing the hit blocks it: no damage, its poise wears down (a hit that would take the rest breaks
 * the guard: stunned and broken). Returns false when the hit isn't blocked. Guard-breaking moves never are.
 */
function block(w: World, a: Actor, src: Actor, t: EnemyActor, m: MoveDef, dir: number): boolean {
  if (!t.guarding || (a.x - t.x) * t.facing < 0 || m.guardBreak === true) return false;
  const c = w.combat;
  const loss = Math.max(c.guardMinPoise, m.poiseDamage * c.guardPoise);
  const x = contactX(), y = contactY();
  const freeze = Math.min(Math.max(m.hitstop, 3), 6);
  a.freeze = Math.max(a.freeze, freeze);
  t.freeze = Math.max(t.freeze, freeze);
  if (loss >= t.poise) {
    t.stagger(w, dir, m.hitstun, loss);
    w.events.emit(new SimEvent('hit', a.id, t.id, x, y, 0, HIT_BREAK | HIT_GUARD_BREAK, m.id));
    w.events.emit(new SimEvent('poiseBreak', src.id, t.id, t.x, t.y + t.h));
  } else {
    t.poise -= loss;
    w.events.emit(new SimEvent('block', src.id, t.id, x, y, loss));
  }
  if (a instanceof Projectile) a.onHit();
  return true;
}

function applyHit(w: World, a: Actor, t: Actor, m: MoveDef, power: number, dir: number): void {
  const src = sourceOf(a);
  if (t instanceof EnemyActor && block(w, a, src, t, m, dir)) return;
  const db = w.content;
  const c = w.combat;
  const el = m.element ?? '';
  let mult = 1;
  let poise = m.poiseDamage;
  let flags = 0;
  // elements: a different element on a marked target reacts; else the element marks it
  const aura = t.aura;
  let reaction: ReactionDef | null = null;
  if (el && el !== 'stone') {
    if (aura && aura !== el) reaction = db.reaction(aura, el);
    if (reaction) {
      mult *= reaction.multiplier;
      poise *= reaction.poiseMultiplier;
      flags |= HIT_REACTION;
    } else if (db.isAuraElement(el) && t.auraTicks !== -1) {
      const fresh = t.aura !== el;
      t.aura = el;
      t.auraTicks = db.reactions.auraTicks;
      if (fresh) w.events.emit(new SimEvent('aura', src.id, t.id, t.x, t.y + t.h, 0, 0, el));
    }
  }
  let bonus = 0;
  if (src instanceof PlayerActor && src.focus > 0) {
    bonus += w.rules.focusDamageBonus;
    flags |= HIT_FOCUS;
  }
  if (src instanceof PlayerActor && src.riposte > 0) {
    bonus += c.riposteBonus + src.talents.riposteDmg;
    flags |= HIT_RIPOSTE;
    src.riposte = 0;
  }
  // a guarding enemy hit by a guard breaker: the guard breaks along with the hit
  if (t instanceof EnemyActor && t.guarding && m.guardBreak === true) {
    poise = Math.max(poise, t.poise);
    flags |= HIT_GUARD_BREAK;
  }
  const finishing = m.finisher === true && t.broken > 0;
  if (finishing) {
    mult *= c.finisherBonus;
    flags |= HIT_FINISH;
  }
  if (t.broken > 0) mult *= w.rules.breakDamageBonus;
  if (src instanceof PlayerActor) {
    // talents: the kind of move (a projectile keeps the kind of the move that released it), reactions, broken foes
    const tm = src.talents;
    mult *= tm.kindMult(a instanceof Projectile ? a.kind : src.moveKind(m));
    if (reaction) mult *= 1 + tm.reactionDmg;
    if (t.broken > 0) mult *= 1 + tm.brokenDmg;
  }
  rollDamage(src.stats, power * mult, bonus, t.stats, w.rng, _roll, t.shred, t.critTaken);
  flags |= t.takeHit(w, _roll.amount, dir, m, poise) | (_roll.crit ? HIT_CRIT : 0);
  if (finishing && !t.dead) t.broken = 0;
  if (m.hitstop > 0) {
    a.freeze = Math.max(a.freeze, m.hitstop);
    t.freeze = Math.max(t.freeze, m.hitstop);
  }
  const x = contactX(), y = contactY();
  w.events.emit(new SimEvent('hit', a.id, t.id, x, y, _roll.amount, flags, m.id));
  if (flags & HIT_BREAK) w.events.emit(new SimEvent('poiseBreak', src.id, t.id, t.x, t.y + t.h));
  if (reaction) {
    if (t.auraTicks !== -1) {
      t.aura = '';
      t.auraTicks = 0;
    }
    w.events.emit(new SimEvent('reaction', src.id, t.id, x, y, 0, 0, reaction.id));
    react(w, reaction, src, t, aura, x, y);
  }
  if (src instanceof PlayerActor && src.party && t.team !== src.team) src.party.onHitLanded(w, src, finishing ? c.finisherEnergy : (m.energy ?? w.rules.energyPerHit));
  if (a instanceof Projectile) a.onHit();
}

/** The effects of a reaction beyond the triggering hit: debuffs on the target, then its area part. */
function react(w: World, r: ReactionDef, src: Actor, t: Actor, aura: string, x: number, y: number): void {
  if (r.debuffTicks > 0 && (r.shred > 0 || r.critTaken > 0)) {
    t.shred = r.shred;
    t.critTaken = r.critTaken;
    t.debuffTicks = r.debuffTicks;
  }
  if (r.rootTicks > 0 && !t.heavy) t.rooted = r.rootTicks;
  if (r.radius <= 0) return;
  const db = w.content;
  const r2 = r.radius * r.radius;
  // the target itself takes the blast only for plain explosions (Overload)
  const includeTarget = !r.spread && !r.chain;
  _reactionHit.id = r.id;
  _reactionHit.knockbackX = r.knockback;
  _reactionHit.knockbackY = r.knockback * 0.5;
  const actors = w.actors;
  for (let i = 0; i < actors.length; i++) {
    const e = actors[i];
    if (e.team === src.team || e.dead || e.isProjectile || (e === t && !includeTarget)) continue;
    const dx = e.x - x, dy = e.y + e.h * 0.5 - y;
    if (dx * dx + dy * dy > r2) continue;
    if (r.chain && e.aura !== aura) continue;
    if (r.spread && e !== t && db.isAuraElement(aura) && e.auraTicks !== -1 && e.aura === '') {
      e.aura = aura;
      e.auraTicks = db.reactions.auraTicks;
      w.events.emit(new SimEvent('aura', src.id, e.id, e.x, e.y + e.h, 0, 0, aura));
    }
    if (r.aoePower <= 0) continue;
    rollDamage(src.stats, r.aoePower, 0, e.stats, w.rng, _roll, e.shred, e.critTaken);
    const flags = e.takeHit(w, _roll.amount, dx >= 0 ? 1 : -1, _reactionHit) | (_roll.crit ? HIT_CRIT : 0) | HIT_REACTION;
    w.events.emit(new SimEvent('hit', src.id, e.id, e.x, e.y + e.h * 0.5, _roll.amount, flags, r.id));
  }
}
