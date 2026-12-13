import type { Actor } from '../actors/Actor';
import { EnemyActor } from '../actors/EnemyActor';
import { Party } from '../actors/Party';
import { PlayerActor } from '../actors/PlayerActor';
import { Projectile } from '../actors/Projectile';
import { resolveHits } from '../combat/hits';
import type { ContentDB } from '../content/ContentDB';
import type { RulesDef } from '../content/types';
import { EventQueue, HIT_KILL, SimEvent } from '../core/events';
import { Box } from '../core/math';
import { BTN_INTERACT } from '../core/input';
import { Rng } from '../core/rng';
import type { Command } from '../rpg/Command';
import { PartyRpg } from '../rpg/PartyRpg';
import type { Profile } from '../rpg/Profile';
import { Room, type Marker } from './Room';
import { CELL_HAZARD } from './TileGrid';
import { WorldObject } from './WorldObject';

const _box = new Box();
/** Arrival position inside a room: this far in from the exit cell (tiles). */
const ARRIVE_INSET = 1.5;

/** Where players come back after dying (the last rest shrine touched, else the start). */
export class RespawnPoint {
  constructor(
    public room: string,
    public x: number,
    public y: number,
  ) {}
}

/**
 * The running world: the current room, its actors, rules. `step()` advances everything by one fixed tick in a
 * fixed order (input → actors in spawn order → hits → hazards → shrine / goal / exits → removals), so the same
 * inputs always give the same result. Players persist across rooms; a room's enemies are created when it is entered.
 */
export class World {
  readonly events = new EventQueue();
  readonly actors: Actor[] = [];
  /** NPCs and chests of the current room. */
  readonly objects: WorldObject[] = [];
  /** One party per player slot; its field character is in `actors`, the others wait off-field. */
  readonly parties: Party[] = [];
  readonly rng: Rng;
  readonly rules: RulesDef;
  room: Room;
  tick = 0;
  /** Bumped on every room change (the presentation rebuilds the level when it differs). */
  roomVersion = 0;
  completed = false;
  readonly respawn: RespawnPoint;
  private _nextId = 1;
  private _pendingExit: Marker | null = null;
  private _blockedTick = -1000;
  /** Last safe ground position per player id (after falling out). */
  private readonly _safe = new Map<number, number[]>();

  constructor(
    readonly content: ContentDB,
    seed: number,
    roomId = content.rules.startRoom,
  ) {
    this.rng = new Rng(seed);
    this.rules = content.rules;
    this.room = new Room(content.room(roomId));
    const start = this.room.start ?? this.room.shrine;
    this.respawn = new RespawnPoint(roomId, start ? start.x : 1.5, start ? start.y : 1);
    this.spawnRoomEnemies();
  }

  // ------------------------------------------------------------------ actors

  /**
   * A player's party (its profile's active party, stats from levels / weapons) at the respawn point, the first
   * character on the field. The first party's saved rest point becomes the world's respawn point.
   */
  spawnParty(profile: Profile, slot: number): Party {
    const members = profile.party.map((id) => new PlayerActor(this._nextId++, this.content.character(id), slot));
    const party = new Party(slot, members);
    party.rpg = new PartyRpg(party, profile);
    party.refreshStats(this.content, profile);
    for (const m of members) m.hp = m.maxHp;
    if (this.parties.length === 0 && profile.room === this.room.id && (profile.x !== 0 || profile.y !== 0)) {
      this.respawn.room = profile.room;
      this.respawn.x = profile.x;
      this.respawn.y = profile.y;
    }
    // a new game: its first quest
    if (profile.quests.length === 0 && this.rules.startQuest) party.rpg.startQuest(this, this.rules.startQuest);
    const p = party.field;
    p.x = this.respawn.x;
    p.y = this.respawn.y;
    this.parties.push(party);
    this.add(p);
    return party;
  }

  /** Releases projectile `id` from `owner` at (x, y) (its center), turned by `angleOffset` degrees. */
  spawnProjectile(id: string, owner: Actor, x: number, y: number, angleOffset: number): Projectile {
    const p = new Projectile(this._nextId++, this.content.projectile(id), owner, x, y, owner.facing, angleOffset);
    this.add(p);
    return p;
  }

  /** Puts `inc` where `out` is in the actor list (party switch); `out` leaves the world. */
  replaceActor(out: Actor, inc: Actor): void {
    const i = this.actors.indexOf(out);
    if (i < 0) throw new Error(`replaceActor: actor ${out.id} isn't in the world`);
    this.actors[i] = inc;
    const safe = this._safe.get(out.id);
    if (safe) this._safe.set(inc.id, safe);
    this._safe.delete(out.id);
    this.events.emit(new SimEvent('despawn', out.id));
    this.events.emit(new SimEvent('spawn', inc.id, 0, inc.x, inc.y));
  }

  spawnEnemy(enemyId: string, x: number, y: number): EnemyActor {
    const e = new EnemyActor(this._nextId++, this.content.enemy(enemyId), x, y);
    this.add(e);
    return e;
  }

  /** A command of player `slot` (dialogue, inventory, shop): applied right away. */
  applyCommand(slot: number, c: Command): void {
    const rpg = this.parties[slot]?.rpg;
    if (rpg) rpg.apply(this, c);
  }

  /** The closest NPC / chest that the party's field character can use, or null. */
  objectNear(party: Party): WorldObject | null {
    const rpg = party.rpg;
    const p = party.field;
    if (!rpg || p.dead) return null;
    let best: WorldObject | null = null;
    let bestD = this.rules.interactRange;
    for (const o of this.objects) {
      const d = Math.abs(o.x - p.x);
      if (d <= bestD && Math.abs(o.y - p.y) < 1.5 && rpg.objectVisible(o, this.content)) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** An enemy died: every party gets its experience, loot and quest credit. */
  enemyKilled(e: EnemyActor): void {
    const def = e.def;
    const loot = def.loot ? this.content.loot(def.loot) : null;
    for (const party of this.parties) {
      const rpg = party.rpg;
      if (!rpg) continue;
      rpg.progress(this, 'kill', def.id);
      if (def.exp) rpg.grantExp(this, def.exp);
      if (!loot) continue;
      if (loot.gold[1] > 0) rpg.addGold(this, this.rng.int(loot.gold[0], loot.gold[1]));
      for (const r of loot.rolls) if (this.rng.chance(r.chance)) rpg.give(this, r.item, this.rng.int(r.min, r.max));
    }
  }

  actor(id: number): Actor | null {
    for (const a of this.actors) if (a.id === id) return a;
    return null;
  }

  /** The closest living player within `range` (tiles), or null. */
  nearestPlayer(x: number, y: number, range: number): PlayerActor | null {
    let best: PlayerActor | null = null;
    let bestD = range * range;
    for (const a of this.actors) {
      if (!(a instanceof PlayerActor) || a.dead) continue;
      const dx = a.x - x, dy = a.y - y;
      const d = dx * dx + dy * dy;
      if (d <= bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  /** Remembers where a player last stood on solid ground (called by the player when grounded). */
  markSafe(p: PlayerActor): void {
    if (p.onPlatform) return;
    const s = this._safe.get(p.id);
    if (s) {
      s[0] = p.x;
      s[1] = p.y;
    } else this._safe.set(p.id, [p.x, p.y]);
  }

  /** Brings a fallen party back at the respawn point (changing room if needed), `p` on the field. */
  respawnPlayer(p: PlayerActor): void {
    const r = this.respawn;
    if (r.room !== this.room.id) this.enterRoom(r.room, null);
    if (p.party) for (const m of p.party.members) if (m !== p) m.revive(r.x, r.y);
    p.revive(r.x, r.y);
    this._safe.delete(p.id);
    this.events.emit(new SimEvent('spawn', p.id, 0, p.x, p.y));
  }

  // ------------------------------------------------------------------ rooms

  /**
   * Replaces the current room: enemies of the old room leave, the new room's enemies appear, players are placed at
   * the arrival exit (`exitKey`), or left where they are when null (respawn places them itself).
   */
  enterRoom(roomId: string, exitKey: string | null): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      const a = this.actors[i];
      if (a instanceof PlayerActor) continue;
      this.events.emit(new SimEvent('despawn', a.id));
      this.actors.splice(i, 1);
    }
    this.room = new Room(this.content.room(roomId));
    this.roomVersion++;
    this._safe.clear();
    this.events.emit(new SimEvent('room', 0, 0, 0, 0, 0, 0, roomId));
    const exit = exitKey ? this.room.exit(exitKey) : null;
    if (exit) {
      for (const a of this.actors) if (a instanceof PlayerActor) placeAtExit(a, exit);
    }
    this.spawnRoomEnemies();
    for (const party of this.parties) party.rpg?.progress(this, 'enter', roomId);
  }

  private spawnRoomEnemies(): void {
    for (const m of this.room.enemies) this.spawnEnemy(m.key, m.x, m.y);
    this.objects.length = 0;
    for (const m of this.room.objects) {
      const kind = this.content.npcs.has(m.key) ? 'npc' : 'chest';
      this.objects.push(new WorldObject(this._nextId++, kind, m.key, m.x, m.y));
    }
  }

  // ------------------------------------------------------------------ tick

  step(): void {
    this.tick++;
    const actors = this.actors;
    for (let i = 0; i < this.parties.length; i++) {
      const party = this.parties[i];
      party.preTick(this);
      if (party.rpg) party.rpg.profile.playTicks++;
      if (party.input.pressed(BTN_INTERACT) && party.rpg && !party.rpg.busy) {
        const o = this.objectNear(party);
        if (o) party.rpg.interact(this, o);
      }
    }
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      a.prevX = a.x;
      a.prevY = a.y;
      a.tickStatus();
      a.preTick(this);
    }
    for (let i = 0; i < actors.length; i++) {
      const a = actors[i];
      if (a.freeze > 0) a.freeze--;
      else a.tick(this);
    }
    resolveHits(this);
    for (let i = 0; i < actors.length; i++) this.applyHazards(actors[i]);
    this.checkMarkers();
    for (let i = actors.length - 1; i >= 0; i--) {
      if (!actors[i].removed) continue;
      this.events.emit(new SimEvent('despawn', actors[i].id));
      actors.splice(i, 1);
    }
    const exit = this._pendingExit;
    if (exit) {
      this._pendingExit = null;
      const to = this.room.def.exits[exit.key];
      this.enterRoom(to.room, to.exit);
    }
  }

  private add(a: Actor): void {
    this.actors.push(a);
    this.events.emit(new SimEvent('spawn', a.id, 0, a.x, a.y));
  }

  /** Spikes and falling out of the room. */
  private applyHazards(a: Actor): void {
    if (a.dead || a.isProjectile) return;
    const out = a.y < this.rules.killPlaneY;
    const spikes = !out && a.iframes === 0 && this.room.grid.boxTouches(CELL_HAZARD, a.left, a.y, a.right, a.top);
    if (!out && !spikes) return;
    if (!(a instanceof PlayerActor)) {
      if (out) {
        a.die(this);
        a.removed = true;
      }
      return;
    }
    const dmg = Math.max(1, Math.round(a.maxHp * this.rules.hazardDamage));
    a.hp = Math.max(0, a.hp - dmg);
    this.events.emit(new SimEvent('hit', 0, a.id, a.x, a.y, dmg, a.hp === 0 ? HIT_KILL : 0, out ? 'fall' : 'spikes'));
    if (a.hp === 0) {
      a.die(this);
      return;
    }
    if (out) {
      const s = this._safe.get(a.id);
      const hp = a.hp;
      a.revive(s ? s[0] : this.respawn.x, s ? s[1] : this.respawn.y);
      a.hp = hp;
    } else {
      a.vy = 10;
      a.iframes = 60;
    }
  }

  /** The region is cleared (goal reached or its boss defeated): once per world. */
  complete(by: number): void {
    if (this.completed) return;
    this.completed = true;
    this.events.emit(new SimEvent('levelComplete', by));
  }

  /** Rest shrine, goal and exits touched by living players. */
  private checkMarkers(): void {
    const room = this.room;
    for (const a of this.actors) {
      if (!(a instanceof PlayerActor) || a.dead) continue;
      a.hurtbox(_box);
      const shrine = room.shrine;
      if (shrine && Math.abs(a.x - shrine.x) < 0.8 && Math.abs(a.y - shrine.y) < 1 && !this.isRespawnAt(shrine)) {
        this.respawn.room = room.id;
        this.respawn.x = shrine.x;
        this.respawn.y = shrine.y;
        const prof = a.party?.rpg?.profile;
        if (prof) {
          prof.room = room.id;
          prof.x = shrine.x;
          prof.y = shrine.y;
        }
        a.hp = a.maxHp;
        a.party?.healAll();
        this.events.emit(new SimEvent('rest', a.id, 0, shrine.x, shrine.y));
      }
      if (room.goal.w > 0 && room.goal.overlaps(_box)) this.complete(a.id);
      if (!this._pendingExit) {
        const exit = room.exitAt(_box.x, _box.y, _box.x + _box.w, _box.y + _box.h);
        if (exit && !this.exitOpen(a, exit)) this.blockExit(a, exit);
        else this._pendingExit = exit;
      }
    }
  }

  private exitOpen(p: PlayerActor, exit: Marker): boolean {
    const req = this.room.def.exits[exit.key].requires;
    return !req || !p.party?.rpg || p.party.rpg.test(req, this.content);
  }

  /** A closed exit: the player is put back inside (like a wall) and told why, at most once a second. */
  private blockExit(p: PlayerActor, exit: Marker): void {
    placeAtExit(p, exit);
    p.vx = 0;
    if (this.tick - this._blockedTick < 60) return;
    this._blockedTick = this.tick;
    this.events.emit(new SimEvent('blocked', p.id, 0, p.x, p.y, 0, 0, this.room.def.exits[exit.key].blocked ?? ''));
  }

  private isRespawnAt(m: Marker): boolean {
    const r = this.respawn;
    return r.room === this.room.id && r.x === m.x && r.y === m.y;
  }
}

/** Puts a player just inside a room, next to the exit it arrives through, keeping its momentum. */
function placeAtExit(p: PlayerActor, e: Marker): void {
  p.x = e.x - e.side * ARRIVE_INSET;
  p.y = e.y - (e.vside > 0 ? ARRIVE_INSET : 0) + (e.vside < 0 ? ARRIVE_INSET : 0);
  if (e.vside < 0 && p.vy < p.jumpSpeed * 0.8) p.vy = p.jumpSpeed * 0.8; // coming up through a floor hole
  if (e.side !== 0) p.facing = -e.side;
}
