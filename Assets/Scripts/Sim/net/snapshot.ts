import type { Actor } from '../actors/Actor';
import { EnemyActor } from '../actors/EnemyActor';
import { Party } from '../actors/Party';
import { PlayerActor } from '../actors/PlayerActor';
import { Projectile } from '../actors/Projectile';
import type { ContentDB } from '../content/ContentDB';
import { SimEvent } from '../core/events';
import { DialogueState, PartyRpg, findNode } from '../rpg/PartyRpg';
import type { Profile } from '../rpg/Profile';
import type { World } from '../world/World';
import { ByteReader, ByteWriter, type DeltaDecoder, type DeltaEncoder } from './codec';

const KIND_PLAYER = 0;
const KIND_ENEMY = 1;
const KIND_PROJECTILE = 2;

const _blob = new ByteWriter(4096);

/**
 * The world part of a snapshot, as the server sees it after a tick: room, puzzle state, every party (with all its
 * members' full state, so the owner can re-simulate from it) and the actor list (enemies / projectiles with their
 * full state, a "pose" of everyone for interpolation). Party / actor blobs go through the receiver's delta encoder
 * (one per client: only what changed since its previous snapshot costs bytes).
 */
export function writeWorld(o: ByteWriter, w: World, enc: DeltaEncoder): void {
  enc.begin();
  const room = w.room;
  o.str(room.id);
  o.u32(w.roomVersion);
  o.bool(w.completed);
  o.u16(w.objects.length);
  for (const ob of w.objects) o.u32(ob.id);
  o.u16(w.crates.length);
  for (const c of w.crates) {
    o.u32(c.id);
    o.i32(c.cx);
    o.i32(c.cy);
    o.u8(c.under);
  }
  o.u16(w.platesDown.length);
  for (const d of w.platesDown) o.bool(d);
  o.u16(room.gates.length);
  for (const g of room.gates) o.bool(g.open);
  o.u8(w.parties.length);
  for (const p of w.parties) {
    o.u8(p.slot);
    o.u8(p.members.length);
    for (const m of p.members) {
      o.u32(m.id);
      o.str(m.def.id);
    }
    _blob.reset();
    p.netWrite(_blob);
    writeRpg(_blob, p.rpg);
    enc.write(o, -1 - p.slot, _blob.toBytes());
  }
  o.u16(w.actors.length);
  for (const a of w.actors) {
    // everything in the blob (delta-encoded: an actor's kind and def cost bytes only when it appears)
    const b = _blob;
    b.reset();
    if (a instanceof PlayerActor) b.u8(KIND_PLAYER);
    else if (a instanceof EnemyActor) {
      b.u8(KIND_ENEMY);
      b.str(a.def.id);
    } else if (a instanceof Projectile) {
      b.u8(KIND_PROJECTILE);
      b.str(a.def.id);
      b.u32(a.owner.id);
    } else throw new Error(`snapshot: unknown actor kind (${a.id})`);
    o.u32(a.id);
    writePose(b, a);
    if (!(a instanceof PlayerActor)) a.netWrite(_blob);
    enc.write(o, a.id, _blob.toBytes());
  }
  enc.end();
}

/** What a view needs to interpolate an actor between two snapshots. */
export class Pose {
  x = 0;
  y = 0;
  facing = 1;
  state = '';
  stateTick = 0;
  move = '';
  moveFrame = 0;
}

function writePose(o: ByteWriter, a: Actor): void {
  o.f64(a.x);
  o.f64(a.y);
  o.f64(a.facing);
  o.str(a.state);
  o.f64(a.stateTick);
  o.str(a.move ? a.move.id : '');
  o.f64(a.moveFrame);
}

function readPose(i: ByteReader, p: Pose): void {
  p.x = i.f64();
  p.y = i.f64();
  p.facing = i.f64();
  p.state = i.str();
  p.stateTick = i.f64();
  p.move = i.str();
  p.moveFrame = i.f64();
}

/** The open dialogue / shop of a party (its profile travels separately, only to its owner). */
function writeRpg(o: ByteWriter, rpg: PartyRpg | null): void {
  const d = rpg ? rpg.dialogue : null;
  o.str(d ? d.def.id : '');
  if (d) {
    o.str(d.npc);
    o.u32(d.objectId);
    o.str(d.node.id);
    const all = d.node.choices ?? [];
    o.u8(d.choices.length);
    for (const c of d.choices) o.u8(all.indexOf(c));
  }
  o.str(rpg ? rpg.shop : '');
}

function readRpg(i: ByteReader, rpg: PartyRpg | null, content: ContentDB): void {
  const id = i.str();
  let dialogue: DialogueState | null = null;
  if (id) {
    const npc = i.str();
    const objectId = i.u32();
    const nodeId = i.str();
    const def = content.dialogue(id);
    const node = findNode(def, nodeId) ?? def.nodes[0];
    dialogue = new DialogueState(def, npc, objectId, node);
    const all = node.choices ?? [];
    const n = i.u8();
    for (let k = 0; k < n; k++) {
      const c = all[i.u8()];
      if (c) dialogue.choices.push(c);
    }
  }
  const shop = i.str();
  if (!rpg) return;
  // keep the same object while it shows the same line (screens compare by identity)
  const cur = rpg.dialogue;
  if (!dialogue || !cur || cur.def !== dialogue.def || cur.node !== dialogue.node || cur.objectId !== dialogue.objectId) rpg.dialogue = dialogue;
  rpg.shop = shop;
}

export class PartySnap {
  slot = 0;
  readonly ids: number[] = [];
  readonly chars: string[] = [];
  blob: Uint8Array = new Uint8Array(0);
}

export class ActorSnap {
  kind = 0;
  id = 0;
  def = '';
  owner = 0;
  readonly pose = new Pose();
  /** Full state (enemies, projectiles; players' state is in their party). */
  blob: Uint8Array | null = null;
}

/** A decoded snapshot (blobs are views into the message). */
export class WorldSnap {
  tick = 0;
  /** Last input sequence of the receiving client the server had applied. */
  ack = 0;
  room = '';
  roomVersion = 0;
  completed = false;
  readonly objectIds: number[] = [];
  readonly crateIds: number[] = [];
  readonly crateX: number[] = [];
  readonly crateY: number[] = [];
  readonly crateUnder: number[] = [];
  readonly plates: boolean[] = [];
  readonly gates: boolean[] = [];
  readonly parties: PartySnap[] = [];
  readonly actors: ActorSnap[] = [];

  static read(i: ByteReader, dec: DeltaDecoder): WorldSnap {
    const s = new WorldSnap();
    dec.begin();
    s.room = i.str();
    s.roomVersion = i.u32();
    s.completed = i.bool();
    let n = i.u16();
    for (let k = 0; k < n; k++) s.objectIds.push(i.u32());
    n = i.u16();
    for (let k = 0; k < n; k++) {
      s.crateIds.push(i.u32());
      s.crateX.push(i.i32());
      s.crateY.push(i.i32());
      s.crateUnder.push(i.u8());
    }
    n = i.u16();
    for (let k = 0; k < n; k++) s.plates.push(i.bool());
    n = i.u16();
    for (let k = 0; k < n; k++) s.gates.push(i.bool());
    n = i.u8();
    for (let k = 0; k < n; k++) {
      const p = new PartySnap();
      p.slot = i.u8();
      const m = i.u8();
      for (let j = 0; j < m; j++) {
        p.ids.push(i.u32());
        p.chars.push(i.str());
      }
      p.blob = dec.read(i, -1 - p.slot);
      s.parties.push(p);
    }
    n = i.u16();
    for (let k = 0; k < n; k++) {
      const a = new ActorSnap();
      a.id = i.u32();
      const b = dec.read(i, a.id);
      const r = new ByteReader(b);
      a.kind = r.u8();
      if (a.kind !== KIND_PLAYER) a.def = r.str();
      if (a.kind === KIND_PROJECTILE) a.owner = r.u32();
      readPose(r, a.pose);
      if (a.kind !== KIND_PLAYER) a.blob = b.subarray(r.pos);
      s.actors.push(a);
    }
    dec.end();
    return s;
  }

  party(slot: number): PartySnap | null {
    for (const p of this.parties) if (p.slot === slot) return p;
    return null;
  }

  actor(id: number): ActorSnap | null {
    for (const a of this.actors) if (a.id === id) return a;
    return null;
  }
}

/**
 * Keeps a client's World (a replica) in step with the server's snapshots:
 *   - `applyState(s)` (newest snapshot): room, crates, plates, gates, party compositions;
 *   - `reconcile(s)` (newest snapshot): the own party's exact state — RemoteSession then re-runs the inputs the
 *     server hadn't applied yet;
 *   - `applyOthers(s0, s1, t)` (every frame): everything else as it was between two older snapshots (positions
 *     and animation times interpolated), so other players and enemies move smoothly ~100 ms in the past.
 * Actors that leave get a 'despawn' event (views are removed by it).
 */
export class WorldReplica {
  private _roomVersion = -1;
  private readonly _others = new Map<number, Actor>();

  constructor(
    readonly world: World,
    readonly ownSlot: number,
    /** The local player's profile (kept up to date by the session). */
    readonly profile: Profile,
  ) {}

  get roomVersion(): number {
    return this._roomVersion;
  }

  /** The own party (null before the first snapshot). */
  get own(): Party | null {
    return this.partyOf(this.ownSlot);
  }

  partyOf(slot: number): Party | null {
    for (const p of this.world.parties) if (p.slot === slot) return p;
    return null;
  }

  applyState(s: WorldSnap): void {
    const w = this.world;
    if (s.roomVersion !== this._roomVersion) {
      for (const id of this._others.keys()) w.events.emit(new SimEvent('despawn', id));
      this._others.clear();
      w.replicaEnterRoom(s.room, s.objectIds, s.crateIds);
      this._roomVersion = s.roomVersion;
    }
    for (let k = 0; k < s.crateIds.length; k++) w.replicaCrate(k, s.crateX[k], s.crateY[k], s.crateUnder[k]);
    for (let k = 0; k < s.plates.length; k++) w.replicaPlate(k, s.plates[k]);
    let all = s.plates.length > 0;
    for (const d of s.plates) if (!d) all = false;
    w.allPlatesDown = all;
    for (let k = 0; k < s.gates.length; k++) w.replicaGate(k, s.gates[k]);
    w.completed = s.completed;
    // parties: same members (ids) or rebuilt; gone ones removed
    const list = w.parties;
    for (let k = list.length - 1; k >= 0; k--) {
      const p = list[k];
      if (s.party(p.slot)) continue;
      for (const m of p.members) w.events.emit(new SimEvent('despawn', m.id));
      const fi = w.actors.indexOf(p.field);
      if (fi >= 0) w.actors.splice(fi, 1);
      list.splice(k, 1);
    }
    for (const ps of s.parties) {
      const cur = this.partyOf(ps.slot);
      if (cur && sameMembers(cur, ps)) continue;
      const members: PlayerActor[] = [];
      for (let k = 0; k < ps.ids.length; k++) members.push(new PlayerActor(ps.ids[k], w.content.character(ps.chars[k]), ps.slot));
      const party = new Party(ps.slot, members);
      if (ps.slot === this.ownSlot) party.rpg = new PartyRpg(party, this.profile);
      this.readParty(party, ps);
      if (cur) {
        for (const m of cur.members) w.events.emit(new SimEvent('despawn', m.id));
        const fi = w.actors.indexOf(cur.field);
        if (fi >= 0) w.actors[fi] = party.field;
        list[list.indexOf(cur)] = party;
      } else {
        list.push(party);
        w.actors.push(party.field);
      }
    }
  }

  /** The own party back to the server's state of snapshot `s`. */
  reconcile(s: WorldSnap): void {
    const ps = s.party(this.ownSlot);
    const p = this.own;
    if (!ps || !p || !sameMembers(p, ps)) return;
    const before = p.field;
    this.readParty(p, ps);
    if (p.field !== before) {
      const fi = this.world.actors.indexOf(before);
      if (fi >= 0) this.world.actors[fi] = p.field;
    }
  }

  /**
   * Other parties, enemies and projectiles as they were at t (0..1) between snapshots s0 and s1 (s1 may be null:
   * s0 as is). The actor list follows s0, the own field character in its place.
   */
  applyOthers(s0: WorldSnap, s1: WorldSnap | null, t: number): void {
    const w = this.world;
    const content = w.content;
    if (s0.roomVersion !== this._roomVersion) return;
    for (const ps of s0.parties) {
      if (ps.slot === this.ownSlot) continue;
      const p = this.partyOf(ps.slot);
      if (p && sameMembers(p, ps)) this.readParty(p, ps);
    }
    const own = this.own;
    const next: Actor[] = [];
    for (const as of s0.actors) {
      let a: Actor | null = null;
      if (as.kind === KIND_PLAYER) {
        a = this.member(as.id);
        if (own && a && own.members.indexOf(a as PlayerActor) >= 0) a = own.field;
      } else {
        a = this._others.get(as.id) ?? null;
        if (!a) {
          if (as.kind === KIND_ENEMY) a = new EnemyActor(as.id, content.enemy(as.def), 0, 0);
          else {
            const owner = this.member(as.owner) ?? this._others.get(as.owner) ?? null;
            if (!owner) continue;
            a = new Projectile(as.id, content.projectile(as.def), owner, 0, 0, 1, 0);
          }
          this._others.set(as.id, a);
        }
        a.netRead(new ByteReader(as.blob!));
      }
      if (!a || next.indexOf(a) >= 0) continue;
      next.push(a);
      if (own && a === own.field) continue;
      // interpolation toward s1
      const b = s1 ? s1.actor(as.id) : null;
      if (b) lerpPose(a, as.pose, b.pose, t);
      a.prevX = a.x;
      a.prevY = a.y;
    }
    if (own && next.indexOf(own.field) < 0) next.push(own.field);
    for (const a of w.actors) {
      if (next.indexOf(a) >= 0) continue;
      w.events.emit(new SimEvent('despawn', a.id));
      if (!(a instanceof PlayerActor)) this._others.delete(a.id);
    }
    w.actors.length = 0;
    for (const a of next) w.actors.push(a);
  }

  private member(id: number): PlayerActor | null {
    for (const p of this.world.parties) for (const m of p.members) if (m.id === id) return m;
    return null;
  }

  private readParty(p: Party, ps: PartySnap): void {
    const r = new ByteReader(ps.blob);
    p.netRead(r);
    readRpg(r, p.rpg, this.world.content);
  }
}

function sameMembers(p: Party, ps: PartySnap): boolean {
  if (p.members.length !== ps.ids.length) return false;
  for (let k = 0; k < ps.ids.length; k++) if (p.members[k].id !== ps.ids[k]) return false;
  return true;
}

/** Position, and animation time while the state / move stays the same, between two poses. */
function lerpPose(a: Actor, p0: Pose, p1: Pose, t: number): void {
  a.x = p0.x + (p1.x - p0.x) * t;
  a.y = p0.y + (p1.y - p0.y) * t;
  if (p1.state === p0.state && p1.stateTick >= p0.stateTick) a.stateTick = p0.stateTick + (p1.stateTick - p0.stateTick) * t;
  if (a.move && p1.move === p0.move && p1.moveFrame >= p0.moveFrame) a.moveFrame = p0.moveFrame + (p1.moveFrame - p0.moveFrame) * t;
}
