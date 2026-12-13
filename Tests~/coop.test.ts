// Phase 5 "done" check (Docs/GameDesign.md §9): 2-4 players fight a boss together over the network. Everything runs
// in this process — the dev server's Lobby / ServerRoom and one RemoteSession per player — joined by a loopback that
// delays every message like a real connection (40-55 ms each way, in order like TCP). Each player is a BossBot that
// only sees its own RemoteSession (its predicted character, the others interpolated in the past).
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { ContentDB } from '../Assets/Scripts/Sim/content/ContentDB';
import { SIM_DT } from '../Assets/Scripts/Sim/core/math';
import { BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { Lobby, type LobbyConnection } from '../Assets/Scripts/Sim/net/Lobby';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { RemoteSession } from '../Assets/Scripts/Sim/session/RemoteSession';
import { BossBot, arenaWithStart } from './bots';
import { assert, done, loadContent, near, test } from './harness';

console.log('coop');

/** Messages in flight, delivered in order once their time has come. */
class Pipe {
  private readonly _queue: { at: number; data: Uint8Array }[] = [];
  bytes = 0;

  constructor(
    private readonly _net: Net,
    private readonly _deliver: (data: Uint8Array) => void,
  ) {}

  send(data: Uint8Array): void {
    const last = this._queue.length ? this._queue[this._queue.length - 1].at : 0;
    this._queue.push({ at: Math.max(last, this._net.now + this._net.latency()), data: data.slice() });
    this.bytes += data.length;
  }

  pump(): void {
    while (this._queue.length && this._queue[0].at <= this._net.now) this._deliver(this._queue.shift()!.data);
  }
}

class Net {
  now = 0;
  private _seed = 7;
  readonly pipes: Pipe[] = [];

  /** 40-55 ms. */
  latency(): number {
    this._seed = (this._seed * 1103515245 + 12345) & 0x7fffffff;
    return 40 + (this._seed % 16);
  }

  pipe(deliver: (data: Uint8Array) => void): Pipe {
    const p = new Pipe(this, deliver);
    this.pipes.push(p);
    return p;
  }
}

class Player {
  readonly up: Pipe;
  readonly down: Pipe;
  readonly session: RemoteSession;
  conn: LobbyConnection | null = null;

  constructor(net: Net, lobby: Lobby, content: ContentDB, profile: Profile, mode: 'host' | 'join', code: string) {
    // the session's constructor sends HELLO: the upward pipe must exist first
    let session: RemoteSession | null = null;
    this.down = net.pipe((d) => session!.receive(d));
    this.up = net.pipe((d) => lobby.message(this.conn!, d));
    this.conn = lobby.connect({ send: (d) => this.down.send(d) }, () => session!.closed('closed by server'));
    session = new RemoteSession(content, { send: (d) => this.up.send(d) }, profile, mode, code);
    this.session = session;
  }
}

function startProfile(content: ContentDB, room: string): Profile {
  const p = Profile.newGame(content);
  p.room = room;
  return p;
}

/** One frame of everything: deliveries, server tick, every client. */
function frame(net: Net, lobby: Lobby, players: Player[], input: (p: Player) => number, onEvent?: (k: number, type: string) => void): void {
  net.now += 1000 / 60;
  for (const p of players) p.up.pump();
  lobby.tick();
  for (const p of players) p.down.pump();
  for (let k = 0; k < players.length; k++) {
    const s = players[k].session;
    s.setInput(0, input(players[k]));
    s.advance(SIM_DT);
    for (const e of s.drainEvents()) onEvent?.(k, e.type);
  }
}

test('lobby: host opens a room, two friends join with their own parties', () => {
  const content = loadContent([arenaWithStart()]);
  const net = new Net();
  const lobby = new Lobby(content, 3);
  const host = new Player(net, lobby, content, startProfile(content, 't.arena'), 'host', '');
  const players = [host];
  for (let k = 0; k < 10; k++) frame(net, lobby, players, () => 0);
  assert(host.session.status === 'playing' && host.session.code.length === 4, `host in a room (${host.session.status} ${host.session.error})`);
  for (let k = 0; k < 2; k++) players.push(new Player(net, lobby, content, startProfile(content, 'oakwood.gate'), 'join', host.session.code.toLowerCase()));
  for (let k = 0; k < 30; k++) frame(net, lobby, players, () => 0);
  const room = lobby.rooms.get(host.session.code)!;
  assert(room.world.parties.length === 3, `3 parties in the server world, got ${room.world.parties.length}`);
  for (let k = 0; k < 3; k++) {
    const s = players[k].session;
    assert(s.slot === k && s.ready, `player ${k}: slot ${s.slot}, ready ${s.ready}`);
    assert(s.world.room.id === 't.arena', `player ${k} sees the host's room, got ${s.world.room.id}`);
    assert(s.world.parties.length === 3, `player ${k} sees 3 parties, got ${s.world.parties.length}`);
  }
  const bad = new Player(net, lobby, content, startProfile(content, 'oakwood.gate'), 'join', 'ZZZZ');
  for (let k = 0; k < 10; k++) frame(net, lobby, [bad], () => 0);
  assert(bad.session.status === 'error' && bad.session.error.includes('ZZZZ'), `unknown code refused (${bad.session.status} '${bad.session.error}')`);
});

test('prediction: the own character moves at once and ends where the server has it', () => {
  const content = loadContent([arenaWithStart()]);
  const net = new Net();
  const lobby = new Lobby(content, 4);
  const a = new Player(net, lobby, content, startProfile(content, 't.arena'), 'host', '');
  const players = [a];
  for (let k = 0; k < 20; k++) frame(net, lobby, players, () => 0);
  const me = a.session.party(0)!.field;
  const x0 = me.x;
  frame(net, lobby, players, () => BTN_RIGHT);
  assert(me.x > x0, 'the first frame of input already moved the own character (no round trip)');
  for (let k = 0; k < 40; k++) frame(net, lobby, players, () => BTN_RIGHT);
  for (let k = 0; k < 40; k++) frame(net, lobby, players, () => 0);
  const server = lobby.rooms.get(a.session.code)!.world.actor(me.id)!;
  near(me.x, server.x, 1e-9, 'client x = server x after the inputs settled');
  near(me.y, server.y, 1e-9, 'client y = server y');
  assert(a.session.corrections === 0, `no corrections while walking alone, got ${a.session.corrections}`);
});

test('three players beat the Hollow Warden together over the network', () => {
  const content = loadContent([arenaWithStart()]);
  const net = new Net();
  const lobby = new Lobby(content, 5);
  const players = [new Player(net, lobby, content, startProfile(content, 't.arena'), 'host', '')];
  for (let k = 0; k < 10; k++) frame(net, lobby, players, () => 0);
  for (let k = 0; k < 2; k++) players.push(new Player(net, lobby, content, startProfile(content, 'oakwood.gate'), 'join', players[0].session.code));
  for (let k = 0; k < 30; k++) frame(net, lobby, players, () => 0);
  const room = lobby.rooms.get(players[0].session.code)!;
  const bots = new Map(players.map((p) => [p, new BossBot(p.session)]));
  const exp0 = players.map((p) => p.session.profile.members[0].exp);
  const seen = players.map(() => new Set<string>());
  let t = 0;
  const limit = 60 * 240;
  let ticks = 0;
  for (; t < limit && !room.world.completed; t++) {
    net.now += 1000 / 60;
    for (const p of players) p.up.pump();
    lobby.tick();
    for (const p of players) p.down.pump();
    for (let k = 0; k < players.length; k++) {
      const s = players[k].session;
      s.setInput(0, bots.get(players[k])!.input());
      ticks += s.advance(SIM_DT);
      for (const e of s.drainEvents()) seen[k].add(e.type);
    }
  }
  // let the last snapshots / profiles arrive
  for (let k = 0; k < 40; k++) frame(net, lobby, players, () => 0, (i, type) => seen[i].add(type));
  const boss = room.world.actors.find((a) => a instanceof EnemyActor && a.def.boss) as EnemyActor | undefined;
  const sec = t / 60;
  const down = net.pipes.filter((_, i) => i % 2 === 0).reduce((n, p) => n + p.bytes, 0);
  const up = net.pipes.filter((_, i) => i % 2 === 1).reduce((n, p) => n + p.bytes, 0);
  console.log(
    `    ${sec.toFixed(1)} s; corrections ${players.map((p) => p.session.corrections).join(' / ')} over ${ticks} predicted ticks; ` +
      `down ${(down / 3 / sec / 1024).toFixed(1)} KB/s per player, up ${(up / 3 / sec / 1024).toFixed(2)} KB/s`,
  );
  const sb = room.sent;
  console.log(`    sent: world ${(sb.world / sb.total * 100).toFixed(0)} %, events ${(sb.events / sb.total * 100).toFixed(0)} %, profiles ${(sb.profile / sb.total * 100).toFixed(0)} %`);
  assert(room.world.completed, `the boss is defeated (boss hp ${boss?.hp}/${boss?.maxHp})`);
  for (let k = 0; k < players.length; k++) {
    const s = players[k].session;
    assert(seen[k].has('levelComplete'), `player ${k} saw the region cleared`);
    assert(seen[k].has('hit') && seen[k].has('attack'), `player ${k} saw hits and attacks`);
    const exp = s.profile.members[0].exp;
    assert(exp > exp0[k] || s.profile.members[0].level > 1, `player ${k}'s profile got the boss experience (${exp0[k]} → ${exp})`);
    const replicaBoss = s.world.actors.find((a) => a instanceof EnemyActor && a.def.boss);
    assert(!replicaBoss || replicaBoss.dead, `player ${k} sees the boss dead`);
  }
});

test('a player leaving disappears from the others', () => {
  const content = loadContent([arenaWithStart()]);
  const net = new Net();
  const lobby = new Lobby(content, 6);
  const players = [new Player(net, lobby, content, startProfile(content, 't.arena'), 'host', '')];
  for (let k = 0; k < 10; k++) frame(net, lobby, players, () => 0);
  players.push(new Player(net, lobby, content, startProfile(content, 'oakwood.gate'), 'join', players[0].session.code));
  for (let k = 0; k < 30; k++) frame(net, lobby, players, () => 0);
  const gone = players[1].session.party(0)!.field.id;
  assert(players[0].session.world.actor(gone), 'the host sees the second player');
  lobby.disconnect(players[1].conn!);
  for (let k = 0; k < 30; k++) frame(net, lobby, [players[0]], () => 0);
  assert(players[0].session.world.parties.length === 1, 'one party left on the host');
  assert(!players[0].session.world.actor(gone), "the second player's character is gone");
  lobby.disconnect(players[0].conn!);
  assert(lobby.rooms.size === 0, 'the empty room closed');
});

done();
