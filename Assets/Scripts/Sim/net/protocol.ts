import { SimEvent, type SimEventType } from '../core/events';
import { Command } from '../rpg/Command';
import { ByteReader, ByteWriter } from './codec';

/**
 * Messages between a client (RemoteSession) and a co-op server (ServerRoom), shared with the backend. Every
 * message is one binary frame starting with its type byte. Docs/Protocol.md describes the flow.
 *
 * Client → server:
 *   HELLO     u16 version, str mode ('host' | 'join'), str room code (join), str profile JSON (the player's save)
 *   INPUT     u32 count, then count × (u32 seq, u32 buttons): input of consecutive client ticks
 *   COMMAND   a Command (dialogue, inventory, shop, travel...)
 * Server → client:
 *   WELCOME   str room code, u8 slot, u32 server tick
 *   SNAPSHOT  u32 tick, u32 ack (last input seq applied), world (snapshot.ts), u16 events × (u32 tick, event)
 *   PROFILE   str profile JSON (the client's own profile changed: rewards, quests, purchases)
 *   ERROR     str message (the connection is then closed)
 */
export const PROTOCOL_VERSION = 1;

export const MSG_HELLO = 1;
export const MSG_INPUT = 2;
export const MSG_COMMAND = 3;
export const MSG_WELCOME = 10;
export const MSG_SNAPSHOT = 11;
export const MSG_PROFILE = 12;
export const MSG_ERROR = 13;

/** Server ticks between two snapshots (60 Hz Sim → 20 snapshots / s). */
export const SNAPSHOT_EVERY = 3;
/** Most players in one room. */
export const MAX_PLAYERS = 4;

export class Hello {
  constructor(
    public mode: string,
    public room: string,
    public profile: string,
    public version = PROTOCOL_VERSION,
  ) {}
}

export function writeHello(o: ByteWriter, h: Hello): void {
  o.u8(MSG_HELLO);
  o.u16(h.version);
  o.str(h.mode);
  o.str(h.room);
  o.str(h.profile);
}

export function readHello(i: ByteReader): Hello {
  const version = i.u16();
  const mode = i.str();
  const room = i.str();
  return new Hello(mode, room, i.str(), version);
}

export function writeCommand(o: ByteWriter, c: Command): void {
  o.u8(MSG_COMMAND);
  o.str(c.type);
  o.str(c.member);
  o.str(c.item);
  o.f64(c.a);
  o.u8(c.party.length);
  for (const id of c.party) o.str(id);
}

export function readCommand(i: ByteReader): Command {
  const type = i.str();
  const member = i.str();
  const item = i.str();
  const a = i.f64();
  const party: string[] = [];
  const n = i.u8();
  for (let k = 0; k < n; k++) party.push(i.str());
  return new Command(type, member, item, a, party);
}

export function writeEvent(o: ByteWriter, tick: number, e: SimEvent): void {
  o.u32(tick);
  o.str(e.type);
  o.u32(e.actor);
  o.u32(e.target);
  o.f64(e.x);
  o.f64(e.y);
  o.f64(e.amount);
  o.u32(e.flags);
  o.str(e.text);
}

/** Reads one event; its tick goes to `ticks`. */
export function readEvent(i: ByteReader, ticks: number[]): SimEvent {
  ticks.push(i.u32());
  const type = i.str() as SimEventType;
  const actor = i.u32();
  const target = i.u32();
  const x = i.f64();
  const y = i.f64();
  const amount = i.f64();
  const flags = i.u32();
  return new SimEvent(type, actor, target, x, y, amount, flags, i.str());
}

/** One-string messages (PROFILE, ERROR). */
export function writeText(o: ByteWriter, type: number, s: string): void {
  o.u8(type);
  o.str(s);
}

export function writeWelcome(o: ByteWriter, room: string, slot: number, tick: number): void {
  o.u8(MSG_WELCOME);
  o.str(room);
  o.u8(slot);
  o.u32(tick);
}
