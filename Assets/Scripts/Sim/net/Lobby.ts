import type { ContentDB } from '../content/ContentDB';
import { Rng } from '../core/rng';
import { ByteReader, ByteWriter } from './codec';
import { MSG_ERROR, MSG_HELLO, PROTOCOL_VERSION, readHello, writeText } from './protocol';
import { type NetPeer, type RoomClient, ServerRoom, profileFromJSON } from './ServerRoom';

/** One connection to the lobby: not in a room until its HELLO was accepted. */
export class LobbyConnection {
  room: ServerRoom | null = null;
  client: RoomClient | null = null;
  closed = false;

  constructor(
    readonly peer: NetPeer,
    /** Closes the transport (after an ERROR). */
    readonly close: () => void,
  ) {}
}

/** Letters of room codes (no 0 / O / 1 / I: codes are read aloud and typed). */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * The temporary lobby of the dev server (the backend replaces it with accounts and tickets): a HELLO 'host' opens a
 * room with a fresh code (or the one asked for, when free) and the host's world, a HELLO 'join' enters the room of
 * that code. Rooms close when their last player leaves. `tick()` steps every room.
 */
export class Lobby {
  readonly rooms = new Map<string, ServerRoom>();
  private readonly _rng: Rng;
  private readonly _out = new ByteWriter(256);

  constructor(
    readonly content: ContentDB,
    seed: number,
  ) {
    this._rng = new Rng(seed);
  }

  connect(peer: NetPeer, close: () => void): LobbyConnection {
    return new LobbyConnection(peer, close);
  }

  message(c: LobbyConnection, data: Uint8Array): void {
    if (c.closed) return;
    if (c.room && c.client) {
      c.room.receive(c.client, data);
      return;
    }
    const r = new ByteReader(data);
    if (r.u8() !== MSG_HELLO) return;
    const h = readHello(r);
    if (h.version !== PROTOCOL_VERSION) return this.refuse(c, `protocol ${h.version} ≠ server ${PROTOCOL_VERSION}: update the game`);
    const profile = profileFromJSON(h.profile, this.content);
    let room: ServerRoom | null = null;
    if (h.mode === 'host') {
      const wanted = h.room.trim().toUpperCase();
      const code = wanted && !this.rooms.has(wanted) ? wanted : this.newCode();
      room = new ServerRoom(code, this.content, this._rng.int(1, 0x7ffffff), profile.room || this.content.rules.startRoom);
      this.rooms.set(room.code, room);
    } else {
      room = this.rooms.get(h.room.trim().toUpperCase()) ?? null;
      if (!room) return this.refuse(c, `No room with the code '${h.room.trim().toUpperCase()}'.`);
      if (room.full) return this.refuse(c, `Room ${room.code} is full (${room.clients.length} players).`);
    }
    c.room = room;
    c.client = room.join(c.peer, profile);
  }

  disconnect(c: LobbyConnection): void {
    c.closed = true;
    const room = c.room;
    if (!room || !c.client) return;
    room.leave(c.client);
    if (room.clients.length === 0) this.rooms.delete(room.code);
  }

  /** One tick of every room. */
  tick(): void {
    for (const room of this.rooms.values()) room.tick();
  }

  private refuse(c: LobbyConnection, message: string): void {
    const o = this._out;
    o.reset();
    writeText(o, MSG_ERROR, message);
    c.peer.send(o.toBytes());
    c.closed = true;
    c.close();
  }

  private newCode(): string {
    for (;;) {
      let s = '';
      for (let k = 0; k < 4; k++) s += CODE_LETTERS[this._rng.int(0, CODE_LETTERS.length - 1)];
      if (!this.rooms.has(s)) return s;
    }
  }
}
