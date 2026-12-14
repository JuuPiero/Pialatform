import type { Party } from '../actors/Party';
import type { ContentDB } from '../content/ContentDB';
import { SIM_DT } from '../core/math';
import type { SimEvent } from '../core/events';
import { ByteReader, ByteWriter, DeltaDecoder } from '../net/codec';
import {
  Hello,
  MSG_ERROR,
  MSG_INPUT,
  MSG_PROFILE,
  MSG_SNAPSHOT,
  MSG_WELCOME,
  readEvent,
  writeCommand,
  writeHello,
} from '../net/protocol';
import { WorldReplica, WorldSnap } from '../net/snapshot';
import type { Command } from '../rpg/Command';
import { Profile } from '../rpg/Profile';
import { World } from '../world/World';
import type { Session } from './Session';

/** How a RemoteSession sends bytes to the server (a WebSocket in the game, a loopback in tests). */
export interface NetLink {
  send(data: Uint8Array): void;
}

/** Others are shown this many ticks in the past (two snapshot intervals: one may arrive late). */
const INTERP_TICKS = 6;
/** Inputs kept for re-simulation (ticks; a power of two). */
const HISTORY = 256;
const MAX_TICKS_PER_ADVANCE = 8;

/**
 * Event types the client already showed for its own characters while predicting them: the server's copies are
 * dropped (else every jump would sound twice). Spawns, despawns and room changes come from the replica itself.
 */
const PREDICTED = new Set<string>(['jump', 'wallJump', 'land', 'dash', 'ledgeGrab', 'attack', 'skill', 'ultimate', 'switch', 'blink', 'splash', 'climb', 'energyFull']);
const REPLICA = new Set<string>(['spawn', 'despawn', 'room']);
/** RPG events about one party's profile: only its owner shows them. */
const PERSONAL = new Set<string>(['heal', 'loot', 'itemLost', 'gold', 'exp', 'levelUp', 'quest', 'dialogue', 'chest', 'shop', 'denied', 'discover', 'pickup', 'attune', 'lever', 'blocked', 'recruit', 'formation']);

/**
 * Online play (Docs/Protocol.md): the server owns the world; this session keeps a replica of it.
 *   - The own field character is **predicted**: every tick its input runs through the same PlayerActor code as on
 *     the server (World.replica turns server-only effects off) and is sent with a sequence number. Each snapshot
 *     carries the last sequence the server applied: the own party is reset to the server's state and the newer
 *     inputs are re-simulated (silently), so corrections only show when the server disagreed (hits, knockback).
 *   - Everything else is **interpolated** INTERP_TICKS in the past between two snapshots, and the server's events
 *     are released when that past time reaches their tick (hits on the own party at once).
 * Same interface as LocalSession: the presentation can't tell them apart.
 */
export class RemoteSession implements Session {
  readonly world: World;
  /** Room code (after WELCOME). */
  code = '';
  /** Own player slot in the room (-1 before WELCOME). */
  slot = -1;
  /** 'connecting' → 'playing' → 'closed' | 'error'. */
  status = 'connecting';
  error = '';
  /** Server tick of the newest snapshot. */
  serverTick = 0;
  /** Corrections of the own character larger than 0.05 tiles (prediction quality; tests read it). */
  corrections = 0;
  private _replica: WorldReplica | null = null;
  private readonly _inbox: Uint8Array[] = [];
  private readonly _snaps: WorldSnap[] = [];
  private readonly _pending: SimEvent[] = [];
  private readonly _pendingTicks: number[] = [];
  private readonly _hist = new Array<number>(HISTORY).fill(0);
  private readonly _out = new ByteWriter(1024);
  private readonly _delta = new DeltaDecoder();
  private readonly _newInputs: number[] = [];
  private _seq = 0;
  private _buttons = 0;
  private _acc = 0;
  private _est = 0;
  private _reconciled = -1;

  constructor(
    readonly content: ContentDB,
    private readonly _link: NetLink,
    /** The player's profile: sent to the server, then replaced by the server's copy whenever it changes. */
    readonly profile: Profile,
    mode: 'host' | 'join',
    room = '',
  ) {
    this.world = new World(content, 1, profile.room || content.rules.startRoom);
    this.world.replica = true;
    // the World constructor spawned the room's enemies with local ids: the first snapshot replaces them
    const o = this._out;
    o.reset();
    writeHello(o, new Hello(mode, room, JSON.stringify(profile.toJSON())));
    this._link.send(o.toBytes());
  }

  /** The own party is known (first snapshot received). */
  get ready(): boolean {
    return this._replica !== null && this._replica.own !== null;
  }

  /** Called by the transport for every message from the server. */
  receive(data: Uint8Array): void {
    this._inbox.push(data);
  }

  /** Called by the transport when the connection ends. */
  closed(reason: string): void {
    // what arrived before the end first (an ERROR explains why the server closed)
    this.processInbox();
    if (this.status === 'error') return;
    this.status = 'closed';
    if (reason) this.error = reason;
  }

  playerId(slot: number): number {
    const p = this.party(slot);
    return p ? p.field.id : 0;
  }

  party(slot: number): Party | null {
    return slot === 0 && this._replica ? this._replica.own : null;
  }

  setInput(slot: number, buttons: number): void {
    if (slot === 0) this._buttons = buttons;
  }

  command(slot: number, c: Command): void {
    if (slot !== 0) return;
    const o = this._out;
    o.reset();
    writeCommand(o, c);
    this._link.send(o.toBytes());
  }

  get alpha(): number {
    return this._acc / SIM_DT;
  }

  advance(dt: number): number {
    this.processInbox();
    this._est += dt / SIM_DT;
    let n = 0;
    if (this.ready) {
      this._acc += dt;
      while (this._acc >= SIM_DT && n < MAX_TICKS_PER_ADVANCE) {
        this._acc -= SIM_DT;
        this._seq++;
        this._hist[this._seq & (HISTORY - 1)] = this._buttons;
        this._newInputs.push(this._seq, this._buttons);
        this.predict(this._buttons);
        n++;
      }
      if (n === MAX_TICKS_PER_ADVANCE && this._acc > SIM_DT) this._acc = 0;
      this.sendInputs();
    }
    this.showOthers();
    return n;
  }

  drainEvents(): SimEvent[] {
    const out = this.world.events.drain();
    const render = this._est - INTERP_TICKS;
    let keep = 0;
    for (let k = 0; k < this._pending.length; k++) {
      const e = this._pending[k];
      if (this._pendingTicks[k] <= render || this.isOwn(e.target)) out.push(e);
      else {
        this._pending[keep] = e;
        this._pendingTicks[keep] = this._pendingTicks[k];
        keep++;
      }
    }
    this._pending.length = keep;
    this._pendingTicks.length = keep;
    return out;
  }

  // ------------------------------------------------------------------ messages

  private processInbox(): void {
    let newest: WorldSnap | null = null;
    for (const data of this._inbox) {
      const r = new ByteReader(data);
      const type = r.u8();
      if (type === MSG_WELCOME) {
        this.code = r.str();
        this.slot = r.u8();
        this._est = r.u32();
        this._replica = new WorldReplica(this.world, this.slot, this.profile);
        this.status = 'playing';
      } else if (type === MSG_PROFILE) {
        this.profile.assign(Profile.fromJSON(JSON.parse(r.str()), this.content));
      } else if (type === MSG_ERROR) {
        this.status = 'error';
        this.error = r.str();
      } else if (type === MSG_SNAPSHOT) {
        const tick = r.u32();
        const ack = r.u32();
        const s = WorldSnap.read(new ByteReader(r.bytes()), this._delta);
        s.tick = tick;
        s.ack = ack;
        const n = r.u16();
        for (let k = 0; k < n; k++) this.queueEvent(readEvent(r, this._pendingTicks));
        this._snaps.push(s);
        if (!newest || s.tick > newest.tick) newest = s;
      }
    }
    this._inbox.length = 0;
    if (newest && this._replica && newest.tick > this._reconciled) this.reconcile(newest);
    // keep what interpolation may still need
    const render = this._est - INTERP_TICKS;
    while (this._snaps.length > 2 && this._snaps[1].tick <= render) this._snaps.shift();
  }

  private queueEvent(e: SimEvent): void {
    if (REPLICA.has(e.type) || (PREDICTED.has(e.type) && this.isOwn(e.actor)) || (PERSONAL.has(e.type) && !this.isOwn(e.actor))) {
      this._pendingTicks.pop();
      return;
    }
    this._pending.push(e);
  }

  /** True if `id` is a member of the own party. */
  private isOwn(id: number): boolean {
    const p = this._replica ? this._replica.own : null;
    if (!p || id === 0) return false;
    for (const m of p.members) if (m.id === id) return true;
    return false;
  }

  // ------------------------------------------------------------------ prediction

  private reconcile(s: WorldSnap): void {
    const replica = this._replica!;
    this._reconciled = s.tick;
    this.serverTick = s.tick;
    if (this._est < s.tick) this._est = s.tick;
    else if (this._est > s.tick + 2 * INTERP_TICKS) this._est = s.tick + INTERP_TICKS;
    replica.applyState(s);
    const own = replica.own;
    if (!own) return;
    const before = own.field;
    const bx = before.x, by = before.y;
    replica.reconcile(s);
    if (this._seq - s.ack >= HISTORY) return;
    const w = this.world;
    w.events.muted = true;
    for (let seq = s.ack + 1; seq <= this._seq; seq++) this.predict(this._hist[seq & (HISTORY - 1)]);
    w.events.muted = false;
    const f = own.field;
    if (f === before && Math.abs(f.x - bx) + Math.abs(f.y - by) > 0.05) this.corrections++;
  }

  /** One tick of the own party, exactly as the server's World.step runs it. */
  private predict(buttons: number): void {
    const p = this._replica ? this._replica.own : null;
    if (!p) return;
    const w = this.world;
    p.buttons = buttons;
    p.preTick(w);
    const a = p.field;
    a.prevX = a.x;
    a.prevY = a.y;
    a.tickStatus();
    a.preTick(w);
    if (a.freeze > 0) a.freeze--;
    else a.tick(w);
  }

  private sendInputs(): void {
    const list = this._newInputs;
    if (list.length === 0) return;
    const o = this._out;
    o.reset();
    o.u8(MSG_INPUT);
    o.u32(list.length / 2);
    for (const v of list) o.u32(v);
    this._link.send(o.toBytes());
    list.length = 0;
  }

  /** Others between the two snapshots around the render time. */
  private showOthers(): void {
    const replica = this._replica;
    const snaps = this._snaps;
    if (!replica || snaps.length === 0) return;
    const render = this._est - INTERP_TICKS;
    let i0 = 0;
    while (i0 + 1 < snaps.length && snaps[i0 + 1].tick <= render) i0++;
    const s0 = snaps[i0];
    const s1 = i0 + 1 < snaps.length ? snaps[i0 + 1] : null;
    const t = s1 && s1.tick > s0.tick ? Math.min(1, Math.max(0, (render - s0.tick) / (s1.tick - s0.tick))) : 0;
    replica.applyOthers(s0, s1, t);
  }
}
