import type { Party } from '../actors/Party';
import type { ContentDB } from '../content/ContentDB';
import type { SimEvent } from '../core/events';
import type { Command } from '../rpg/Command';
import { Profile } from '../rpg/Profile';
import { World } from '../world/World';
import { ByteReader, ByteWriter, DeltaEncoder } from './codec';
import {
  MAX_PLAYERS,
  MSG_COMMAND,
  MSG_INPUT,
  MSG_PROFILE,
  MSG_SNAPSHOT,
  SNAPSHOT_EVERY,
  readCommand,
  writeEvent,
  writeText,
  writeWelcome,
} from './protocol';
import { writeWorld } from './snapshot';

/** How a room sends bytes to one connected client (WebSocket on the dev server, a loopback in tests). */
export interface NetPeer {
  send(data: Uint8Array): void;
}

/** Inputs a client may be ahead before the oldest are dropped (it runs faster than the server). */
const MAX_QUEUED_INPUTS = 12;
/** Inputs buffered before a client's queue starts draining (absorbs network jitter). */
const INPUT_BUFFER = 2;
/** A profile is re-sent at least this often (ticks) even when only its play time changed. */
const PROFILE_REFRESH_TICKS = 600;

export class SentBytes {
  total = 0;
  world = 0;
  events = 0;
  profile = 0;
}

/** One player of a room: its party and the inputs received but not applied yet. */
export class RoomClient {
  /** Queued (seq, buttons) pairs. */
  readonly inputs: number[] = [];
  /** Last input sequence applied (sent back as the snapshots' ack). */
  ack = 0;
  /** Waiting for INPUT_BUFFER inputs before draining (start, or after the queue ran dry). */
  buffering = true;
  readonly commands: Command[] = [];
  /** The profile JSON last sent (without play time), and when. */
  profileKey = '';
  profileTick = 0;
  /** Snapshot blobs as this client last received them. */
  readonly delta = new DeltaEncoder();

  constructor(
    readonly peer: NetPeer,
    readonly party: Party,
  ) {}

  get slot(): number {
    return this.party.slot;
  }
}

/**
 * The server side of a co-op room (Docs/Protocol.md): one authoritative World with a party per connected player,
 * fed by their inputs one tick at a time, with snapshots + events sent every SNAPSHOT_EVERY ticks and each player's
 * profile whenever it changes. Transport-agnostic: the dev server (DevServer~) wires WebSockets to `join` /
 * `receive` / `leave` and calls `tick()` 60 times a second; tests use a loopback. The backend will host the same
 * class.
 */
export class ServerRoom {
  readonly world: World;
  readonly clients: RoomClient[] = [];
  /** Bytes sent so far, by part (tuning: what the bandwidth goes to). */
  readonly sent = new SentBytes();
  private readonly _events: SimEvent[] = [];
  private readonly _eventTicks: number[] = [];
  private readonly _out = new ByteWriter(16384);
  private readonly _worldBytes = new ByteWriter(16384);

  constructor(
    readonly code: string,
    readonly content: ContentDB,
    seed: number,
    /** The world starts in the host's rest room. */
    room: string,
  ) {
    this.world = new World(content, seed, room);
  }

  get full(): boolean {
    return this.clients.length >= MAX_PLAYERS;
  }

  /** A player joins with its profile: its party enters the world at the respawn point. */
  join(peer: NetPeer, profile: Profile): RoomClient {
    let slot = 0;
    while (this.world.party(slot)) slot++;
    const party = this.world.spawnParty(profile, slot);
    const c = new RoomClient(peer, party);
    this.clients.push(c);
    const o = this._out;
    o.reset();
    writeWelcome(o, this.code, slot, this.world.tick);
    peer.send(o.toBytes());
    this.sendProfile(c, true);
    return c;
  }

  leave(c: RoomClient): void {
    const i = this.clients.indexOf(c);
    if (i < 0) return;
    this.clients.splice(i, 1);
    this.world.removeParty(c.party);
  }

  /** A message from client `c` (INPUT / COMMAND; anything else is ignored). */
  receive(c: RoomClient, data: Uint8Array): void {
    const r = new ByteReader(data);
    const type = r.u8();
    if (type === MSG_INPUT) {
      const n = r.u32();
      for (let k = 0; k < n; k++) {
        const seq = r.u32();
        const buttons = r.u32();
        const last = c.inputs.length > 0 ? c.inputs[c.inputs.length - 2] : c.ack;
        if (seq <= last) continue;
        c.inputs.push(seq, buttons);
      }
      while (c.inputs.length > MAX_QUEUED_INPUTS * 2) {
        c.ack = c.inputs[0];
        c.party.buttons = c.inputs[1];
        c.inputs.splice(0, 2);
      }
    } else if (type === MSG_COMMAND) c.commands.push(readCommand(r));
  }

  /** One server tick: inputs and commands in, the world steps, snapshots out when due. */
  tick(): void {
    const w = this.world;
    for (const c of this.clients) {
      for (const cmd of c.commands) w.applyCommand(c.slot, cmd);
      c.commands.length = 0;
      if (c.buffering && c.inputs.length >= INPUT_BUFFER * 2) c.buffering = false;
      if (!c.buffering && c.inputs.length > 0) {
        c.ack = c.inputs[0];
        c.party.buttons = c.inputs[1];
        c.inputs.splice(0, 2);
      } else if (c.inputs.length === 0) c.buffering = true;
    }
    w.step();
    for (const e of w.events.drain()) {
      this._events.push(e);
      this._eventTicks.push(w.tick);
    }
    if (w.tick % SNAPSHOT_EVERY === 0) this.broadcast();
  }

  private broadcast(): void {
    const w = this.world;
    const wb = this._worldBytes;
    const o = this._out;
    for (const c of this.clients) {
      this.sendProfile(c, false);
      wb.reset();
      writeWorld(wb, w, c.delta);
      o.reset();
      o.u8(MSG_SNAPSHOT);
      o.u32(w.tick);
      o.u32(c.ack);
      o.bytes(wb.toBytes());
      this.sent.world += wb.length;
      const before = o.length;
      o.u16(this._events.length);
      for (let k = 0; k < this._events.length; k++) writeEvent(o, this._eventTicks[k], this._events[k]);
      this.sent.events += o.length - before;
      this.sent.total += o.length;
      c.peer.send(o.toBytes());
    }
    this._events.length = 0;
    this._eventTicks.length = 0;
  }

  /** Sends the client its profile when it changed (play time alone: at most every PROFILE_REFRESH_TICKS). */
  private sendProfile(c: RoomClient, force: boolean): void {
    const rpg = c.party.rpg;
    if (!rpg) return;
    const json = rpg.profile.toJSON();
    const ticks = json.playTicks;
    json.playTicks = 0;
    const key = JSON.stringify(json);
    if (!force && key === c.profileKey && this.world.tick - c.profileTick < PROFILE_REFRESH_TICKS) return;
    c.profileKey = key;
    c.profileTick = this.world.tick;
    json.playTicks = ticks;
    const o = this._out;
    o.reset();
    writeText(o, MSG_PROFILE, JSON.stringify(json));
    this.sent.profile += o.length;
    this.sent.total += o.length;
    c.peer.send(o.toBytes());
  }
}

/** Reads a profile sent by a client (HELLO), or a new game when it can't be read. */
export function profileFromJSON(text: string, content: ContentDB): Profile {
  try {
    return text ? Profile.fromJSON(JSON.parse(text), content) : Profile.newGame(content);
  } catch {
    return Profile.newGame(content);
  }
}
