import type { Actor } from '../actors/Actor';
import { EnemyActor } from '../actors/EnemyActor';
import { Party } from '../actors/Party';
import { PlayerActor } from '../actors/PlayerActor';
import { Projectile } from '../actors/Projectile';
import { resolveHits } from '../combat/hits';
import { CombatRules } from '../combat/tuning';
import type { ContentDB } from '../content/ContentDB';
import type { RulesDef } from '../content/types';
import { EventQueue, HIT_KILL, SimEvent } from '../core/events';
import { Box } from '../core/math';
import { BTN_INTERACT } from '../core/input';
import { Rng } from '../core/rng';
import type { Command } from '../rpg/Command';
import { PartyRpg } from '../rpg/PartyRpg';
import type { Profile } from '../rpg/Profile';
import { type Gate, Room, type Marker } from './Room';
import { CELL_CRATE, CELL_EMPTY, CELL_GATE, CELL_HAZARD, CELL_VINE, CELL_WATER } from './TileGrid';
import { Crate, WorldObject } from './WorldObject';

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
  /** NPCs, chests, waypoints, levers and pickups of the current room. */
  readonly objects: WorldObject[] = [];
  /** Crates of the current room (back at their start cells on every entry). */
  readonly crates: Crate[] = [];
  /** Which pressure plates of the room are down (same order as room.plates). */
  readonly platesDown: boolean[] = [];
  /** Every plate of the room is down (and the room has plates). */
  allPlatesDown = false;
  /** One party per player slot; its field character is in `actors`, the others wait off-field. */
  readonly parties: Party[] = [];
  readonly rng: Rng;
  readonly rules: RulesDef;
  /** Parry / charge / finisher / guard numbers (rules with defaults). */
  readonly combat: CombatRules;
  room: Room;
  tick = 0;
  /** Bumped on every room change (the presentation rebuilds the level when it differs). */
  roomVersion = 0;
  completed = false;
  /**
   * A client's copy of a server's world (RemoteSession): it only runs its own player's character ahead of the
   * server (prediction). Everything the server decides — projectiles, crates, respawns, rooms, enemies — arrives in
   * snapshots, so those calls do nothing here.
   */
  replica = false;
  readonly respawn: RespawnPoint;
  private _nextId = 1;
  private _pendingExit: Marker | null = null;
  private _blockedTick = -1000;
  /** Rooms whose clear was announced (complete()). */
  private readonly _clearedRooms: string[] = [];
  /** Last safe ground position per player id (after falling out). */
  private readonly _safe = new Map<number, number[]>();

  constructor(
    readonly content: ContentDB,
    seed: number,
    roomId = content.rules.startRoom,
  ) {
    this.rng = new Rng(seed);
    this.rules = content.rules;
    this.combat = new CombatRules(content.rules);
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
    if (profile.visit(this.room.id)) this.events.emit(new SimEvent('discover', 0, 0, 0, 0, 0, 0, this.room.id));
    const p = party.field;
    p.x = this.respawn.x;
    p.y = this.respawn.y;
    this.parties.push(party);
    this.add(p);
    return party;
  }

  /**
   * Rebuilds `party` from its profile's party list (a recruit, a new formation): members that stay keep their state,
   * new ones come in at full health; the field character stays out if it's still in the party, else the first one
   * takes its place.
   */
  reformParty(party: Party, profile: Profile): void {
    const old = party.members.slice();
    const field = party.field;
    const next: PlayerActor[] = [];
    for (const id of profile.party) {
      let m: PlayerActor | null = null;
      for (const o of old) if (o.def.id === id) m = o;
      if (!m) {
        m = new PlayerActor(this._nextId++, this.content.character(id), party.slot);
        m.party = party;
      }
      next.push(m);
    }
    party.members.length = 0;
    for (const m of next) party.members.push(m);
    party.refreshStats(this.content, profile);
    for (const m of next) if (old.indexOf(m) < 0) m.hp = m.maxHp;
    const keep = next.indexOf(field);
    if (keep >= 0) {
      party.active = keep;
      return;
    }
    party.active = 0;
    const inc = next[0];
    inc.takeOver(field);
    if (this.actors.indexOf(field) >= 0) this.replaceActor(field, inc);
  }

  /** Releases projectile `id` from `owner` at (x, y) (its center), turned by `angleOffset` degrees. */
  spawnProjectile(id: string, owner: Actor, x: number, y: number, angleOffset: number): Projectile | null {
    if (this.replica) return null;
    const p = new Projectile(this._nextId++, this.content.projectile(id), owner, x, y, owner.facing, angleOffset);
    if (owner instanceof PlayerActor) p.kind = owner.moveKind(owner.move);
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
    const rpg = this.party(slot)?.rpg;
    if (rpg) rpg.apply(this, c);
  }

  /** The party of player slot `slot`, or null. */
  party(slot: number): Party | null {
    for (const p of this.parties) if (p.slot === slot) return p;
    return null;
  }

  /** A player left (co-op): its party and field character leave the world. */
  removeParty(party: Party): void {
    const i = this.parties.indexOf(party);
    if (i < 0) return;
    this.parties.splice(i, 1);
    const f = this.actors.indexOf(party.field);
    if (f >= 0) {
      this.actors.splice(f, 1);
      this.events.emit(new SimEvent('despawn', party.field.id));
    }
    this._safe.delete(party.field.id);
  }

  /** The closest NPC / chest / lever that the party's field character can use, or null. */
  objectNear(party: Party): WorldObject | null {
    const rpg = party.rpg;
    const p = party.field;
    if (!rpg || p.dead) return null;
    let best: WorldObject | null = null;
    let bestD = this.rules.interactRange;
    for (const o of this.objects) {
      if (o.kind === 'waypoint' || o.kind === 'pickup') continue;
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
  /** The broken enemy nearest to `p` within finisher reach (rules), or null. */
  finisherTarget(p: PlayerActor): EnemyActor | null {
    const reach = this.combat.finisherRange;
    let best: EnemyActor | null = null;
    let bestD = reach;
    for (const a of this.actors) {
      if (!(a instanceof EnemyActor) || a.dead || a.removed || a.broken === 0) continue;
      if (Math.abs(a.y - p.y) > 1.5) continue;
      const d = Math.abs(a.x - p.x) - a.w * 0.5;
      if (d <= bestD) {
        best = a;
        bestD = d;
      }
    }
    return best;
  }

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
    if (this.replica) return;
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
    for (const party of this.parties) {
      const rpg = party.rpg;
      if (!rpg) continue;
      if (rpg.profile.visit(roomId)) this.events.emit(new SimEvent('discover', party.field.id, 0, 0, 0, 0, 0, roomId));
      rpg.progress(this, 'enter', roomId);
    }
  }

  /** Fast travel of a party (and so of the world: one room at a time) to an attuned waypoint. */
  travel(party: Party, waypoint: string): void {
    const place = this.content.waypointPlace(waypoint);
    if (place.room !== this.room.id) this.enterRoom(place.room, null);
    for (const p of this.parties) {
      const f = p.field;
      f.x = f.prevX = place.x;
      f.y = f.prevY = place.y;
      f.vx = f.vy = 0;
    }
    this.setRespawn(place.x, place.y);
    party.healAll();
    this.events.emit(new SimEvent('travel', party.field.id, 0, place.x, place.y, 0, 0, waypoint));
  }

  private spawnRoomEnemies(): void {
    const room = this.room;
    for (const m of room.enemies) this.spawnEnemy(m.key, m.x, m.y);
    this.objects.length = 0;
    for (const m of room.objects) {
      const place = `${room.id}@${Math.floor(m.x)},${m.y}`;
      this.objects.push(new WorldObject(this._nextId++, this.content.objectKind(m.key), m.key, m.x, m.y, place));
    }
    this.crates.length = 0;
    for (const m of room.crates) this.crates.push(new Crate(this._nextId++, Math.floor(m.x), m.y, CELL_EMPTY));
    this.platesDown.length = 0;
    for (let i = 0; i < room.plates.length; i++) this.platesDown.push(false);
    this.allPlatesDown = false;
    this.updatePlates(false);
    this.updateGates(false);
  }

  // ------------------------------------------------------------------ replica (client of a server)

  /**
   * Replica: replaces the room by `roomId` with the server's object and crate ids (same order as the room's
   * markers). Actors other than players leave (the snapshot brings the server's).
   */
  replicaEnterRoom(roomId: string, objectIds: number[], crateIds: number[]): void {
    for (let i = this.actors.length - 1; i >= 0; i--) {
      if (this.actors[i] instanceof PlayerActor) continue;
      this.events.emit(new SimEvent('despawn', this.actors[i].id));
      this.actors.splice(i, 1);
    }
    this.room = new Room(this.content.room(roomId));
    this.roomVersion++;
    this.events.emit(new SimEvent('room', 0, 0, 0, 0, 0, 0, roomId));
    const room = this.room;
    this.objects.length = 0;
    for (let i = 0; i < room.objects.length; i++) {
      const m = room.objects[i];
      const place = `${room.id}@${Math.floor(m.x)},${m.y}`;
      this.objects.push(new WorldObject(i < objectIds.length ? objectIds[i] : 0, this.content.objectKind(m.key), m.key, m.x, m.y, place));
    }
    this.crates.length = 0;
    for (let i = 0; i < room.crates.length; i++) {
      const m = room.crates[i];
      this.crates.push(new Crate(i < crateIds.length ? crateIds[i] : 0, Math.floor(m.x), m.y, CELL_EMPTY));
    }
    this.platesDown.length = 0;
    for (let i = 0; i < room.plates.length; i++) this.platesDown.push(false);
    this.allPlatesDown = false;
  }

  /** Replica: moves crate `i` to its server cell (the grid follows). */
  replicaCrate(i: number, cx: number, cy: number, under: number): void {
    const c = this.crates[i];
    if (!c || (c.cx === cx && c.cy === cy)) return;
    const grid = this.room.grid;
    if (grid.get(c.cx, c.cy) === CELL_CRATE) grid.set(c.cx, c.cy, c.under);
    c.cx = cx;
    c.cy = cy;
    c.under = under;
    grid.set(cx, cy, CELL_CRATE);
  }

  /** Replica: plate `i` down / up, gate `i` open / closed as the server has them (the grid follows the gates). */
  replicaPlate(i: number, down: boolean): void {
    if (i < this.platesDown.length) this.platesDown[i] = down;
  }

  replicaGate(i: number, open: boolean): void {
    const g = this.room.gates[i];
    if (!g || g.open === open) return;
    g.open = open;
    const grid = this.room.grid;
    for (let k = 0; k < g.cells.length; k += 2) {
      if (grid.get(g.cells[k], g.cells[k + 1]) === CELL_CRATE) continue;
      grid.set(g.cells[k], g.cells[k + 1], open ? CELL_EMPTY : CELL_GATE);
    }
  }

  // ------------------------------------------------------------------ puzzles

  /**
   * A player pushes the crate in cell (cx, cy) toward `dir`: it moves one cell if that cell is free (no wall, no
   * crate, no actor) and nothing stands on the crate's top... except players (they stay where they are).
   */
  pushCrate(cx: number, cy: number, dir: number): boolean {
    if (this.replica) return false;
    const c = this.crateAt(cx, cy);
    if (!c) return false;
    const tx = cx + dir;
    if (!crateCanEnter(this.room.grid.get(tx, cy)) || this.room.grid.get(cx, cy + 1) === CELL_CRATE) return false;
    if (this.actorIn(tx, cy)) return false;
    this.moveCrate(c, tx, cy, 0);
    return true;
  }

  crateAt(cx: number, cy: number): Crate | null {
    for (const c of this.crates) if (c.cx === cx && c.cy === cy) return c;
    return null;
  }

  private moveCrate(c: Crate, tx: number, ty: number, flags: number): void {
    const grid = this.room.grid;
    grid.set(c.cx, c.cy, c.under);
    c.under = grid.get(tx, ty);
    grid.set(tx, ty, CELL_CRATE);
    c.cx = tx;
    c.cy = ty;
    c.fall = 0;
    this.events.emit(new SimEvent('crate', 0, c.id, tx + 0.5, ty, 0, flags));
  }

  /** Unsupported crates drop one cell every `crateFallTicks` (never out of the room's bottom row). */
  private updateCrates(): void {
    const grid = this.room.grid;
    for (const c of this.crates) {
      const below = c.cy - 1;
      if (below < 0 || !crateCanEnter(grid.get(c.cx, below)) || this.actorIn(c.cx, below)) {
        c.fall = 0;
        continue;
      }
      if (++c.fall >= this.rules.crateFallTicks) this.moveCrate(c, c.cx, below, 1);
    }
  }

  /** True if a living non-projectile actor overlaps cell (cx, cy). */
  private actorIn(cx: number, cy: number): boolean {
    for (const a of this.actors) {
      if (a.dead || a.isProjectile) continue;
      if (a.right > cx && a.left < cx + 1 && a.top > cy && a.y < cy + 1) return true;
    }
    return false;
  }

  /** Plates are down while a crate sits in their cell or a living player stands in it. */
  private updatePlates(emit: boolean): void {
    const plates = this.room.plates;
    let all = plates.length > 0;
    for (let i = 0; i < plates.length; i++) {
      const m = plates[i];
      const cx = Math.floor(m.x), cy = m.y;
      let down = this.room.grid.get(cx, cy) === CELL_CRATE;
      if (!down) {
        for (const a of this.actors) {
          if (!(a instanceof PlayerActor) || a.dead) continue;
          if (a.right > cx && a.left < cx + 1 && a.y >= cy && a.y < cy + 0.5) {
            down = true;
            break;
          }
        }
      }
      if (down !== this.platesDown[i]) {
        this.platesDown[i] = down;
        if (emit) this.events.emit(new SimEvent('plate', 0, 0, m.x, m.y, 0, down ? 1 : 0));
      }
      if (!down) all = false;
    }
    this.allPlatesDown = all;
  }

  /** True if the gate's conditions hold: its plates, and its profile conditions for any party. */
  gateWanted(g: Gate): boolean {
    if (g.needsPlates && !this.allPlatesDown) return false;
    if (g.profileConds.length === 0) return true;
    for (const p of this.parties) if (p.rpg && p.rpg.test(g.profileConds, this.content)) return true;
    return false;
  }

  /** Opens / closes gates whose conditions changed (a gate never closes on someone: it waits). */
  private updateGates(emit: boolean): void {
    const grid = this.room.grid;
    for (const g of this.room.gates) {
      const want = this.gateWanted(g);
      if (want === g.open) continue;
      const cells = g.cells;
      if (!want) {
        let blocked = false;
        for (let i = 0; i < cells.length && !blocked; i += 2) blocked = this.actorIn(cells[i], cells[i + 1]) || grid.get(cells[i], cells[i + 1]) === CELL_CRATE;
        if (blocked) continue;
      }
      g.open = want;
      for (let i = 0; i < cells.length; i += 2) {
        if (grid.get(cells[i], cells[i + 1]) === CELL_CRATE) continue;
        grid.set(cells[i], cells[i + 1], want ? CELL_EMPTY : CELL_GATE);
      }
      if (emit) this.events.emit(new SimEvent('gate', 0, 0, g.area.x + g.area.w * 0.5, g.area.y, 0, want ? 1 : 0, g.key));
    }
  }

  /** Waypoints (attune + rest) and pickups (collect) touched by living players. */
  private touchObjects(p: PlayerActor): void {
    const rpg = p.party?.rpg;
    if (!rpg) return;
    for (const o of this.objects) {
      if (o.kind !== 'waypoint' && o.kind !== 'pickup') continue;
      if (Math.abs(p.x - o.x) > 0.8 || p.y > o.y + 1.2 || p.top < o.y) continue;
      if (o.kind === 'pickup') {
        rpg.pickUp(this, o);
        continue;
      }
      rpg.attune(this, o);
      if (!this.isRespawnAt(o.x, o.y)) this.rest(p, o.x, o.y);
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
    this.updateCrates();
    this.updatePlates(true);
    this.updateGates(true);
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

  /** The region is cleared (goal reached or its boss defeated): once per room and world. */
  complete(by: number): void {
    const id = this.room.id;
    for (const r of this._clearedRooms) if (r === id) return;
    this._clearedRooms.push(id);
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
      if (shrine && Math.abs(a.x - shrine.x) < 0.8 && Math.abs(a.y - shrine.y) < 1 && !this.isRespawnAt(shrine.x, shrine.y)) this.rest(a, shrine.x, shrine.y);
      this.touchObjects(a);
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

  private isRespawnAt(x: number, y: number): boolean {
    const r = this.respawn;
    return r.room === this.room.id && r.x === x && r.y === y;
  }

  /** A rest point (shrine, waypoint): respawn point + saved rest place, the party healed. */
  private rest(a: PlayerActor, x: number, y: number): void {
    this.setRespawn(x, y);
    a.hp = a.maxHp;
    a.party?.healAll();
    this.events.emit(new SimEvent('rest', a.id, 0, x, y));
  }

  private setRespawn(x: number, y: number): void {
    const room = this.room.id;
    this.respawn.room = room;
    this.respawn.x = x;
    this.respawn.y = y;
    for (const p of this.parties) {
      const prof = p.rpg?.profile;
      if (!prof) continue;
      prof.room = room;
      prof.x = x;
      prof.y = y;
    }
  }
}

/** Cells a crate may move into (it covers them; spikes and water come back when it leaves). */
function crateCanEnter(c: number): boolean {
  return c === CELL_EMPTY || c === CELL_WATER || c === CELL_VINE || c === CELL_HAZARD;
}

/** Puts a player just inside a room, next to the exit it arrives through, keeping its momentum. */
function placeAtExit(p: PlayerActor, e: Marker): void {
  p.x = e.x - e.side * ARRIVE_INSET;
  p.y = e.y - (e.vside > 0 ? ARRIVE_INSET : 0) + (e.vside < 0 ? ARRIVE_INSET : 0);
  if (e.vside < 0 && p.vy < p.jumpSpeed * 0.8) p.vy = p.jumpSpeed * 0.8; // coming up through a floor hole
  if (e.side !== 0) p.facing = -e.side;
}
