// The reference co-op server (Docs/Protocol.md): WebSockets on ws://<host>:<port>/ wired to the Sim's Lobby, every
// room stepped at 60 Hz. The backend (phase 6) hosts the same Lobby / ServerRoom behind accounts and tickets.
// Run: node DevServer~/run.mjs [--port 5190]
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { ContentDB } from '../Assets/Scripts/Sim/content/ContentDB';
import { SIM_DT } from '../Assets/Scripts/Sim/core/math';
import { Lobby } from '../Assets/Scripts/Sim/net/Lobby';

const ROOT = process.env.LUMERA_ROOT ?? process.cwd();
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1] || process.env.LUMERA_PORT || 5190);

/** The game's content, the same files the game loads. */
function loadContent(): ContentDB {
  const db = new ContentDB();
  const walk = (dir: string): void => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.json')) db.add(JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')), path.relative(ROOT, p));
    }
  };
  walk(path.join(ROOT, 'Assets/Data'));
  return db.finish();
}

const content = loadContent();
const lobby = new Lobby(content, Date.now() & 0x7fffffff);
const wss = new WebSocketServer({ port, perMessageDeflate: false });

wss.on('connection', (ws, req) => {
  ws.binaryType = 'nodebuffer';
  const who = `${req.socket.remoteAddress}:${req.socket.remotePort}`;
  const conn = lobby.connect(
    {
      send: (data) => {
        if (ws.readyState === ws.OPEN) ws.send(data);
      },
    },
    () => ws.close(),
  );
  ws.on('message', (data: Buffer) => {
    lobby.message(conn, new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    if (conn.room && conn.client && !(conn as { logged?: boolean }).logged) {
      (conn as { logged?: boolean }).logged = true;
      console.log(`[lumera] ${who} → room ${conn.room.code} slot ${conn.client.slot} (${conn.room.clients.length} player(s))`);
    }
  });
  ws.on('close', () => {
    const room = conn.room;
    lobby.disconnect(conn);
    if (room) console.log(`[lumera] ${who} left room ${room.code} (${room.clients.length} left)`);
  });
  ws.on('error', () => ws.close());
});

// fixed 60 Hz steps from a monotonic clock (setInterval alone drifts)
let last = performance.now();
let acc = 0;
setInterval(() => {
  const now = performance.now();
  acc += (now - last) / 1000;
  last = now;
  let n = 0;
  while (acc >= SIM_DT && n < 8) {
    lobby.tick();
    acc -= SIM_DT;
    n++;
  }
  if (n === 8) acc = 0;
}, 4);

console.log(`[lumera] co-op dev server on ws://localhost:${port}/ (${content.rooms.size} rooms)`);
