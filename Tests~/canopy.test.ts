// The Canopy Rest (quest.shard's chest) is reached by climbing the Mossy Hollow's shaft with wall jumps. rpg.test.ts
// teleports there; this plays the climb with real inputs, so a layout or controller change that makes the shaft
// impossible fails here. The bot zig-zags: jump + air jump toward a wall, then from every wall contact jump off towards
// the other one.
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import { BTN_JUMP, BTN_LEFT, BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { CELL_SOLID } from '../Assets/Scripts/Sim/world/TileGrid';
import { assert, done, loadContent, test } from './harness';

console.log('canopy');

test('the Hollow shaft can be climbed to the Canopy Rest', () => {
  const content = loadContent();
  const s = new LocalSession(content, 5, [Profile.newGame(content)], 'oakwood.hollow');
  const w = s.world;
  const top = w.room.exit('3');
  assert(top, 'the Hollow has its shaft exit');
  const p = (): PlayerActor => w.actor(s.playerId(0)) as PlayerActor;
  // the shaft's floor: the first solid cell below the exit
  const start = p();
  let floor = Math.floor(top.y) - 1;
  while (floor > 0 && w.room.grid.get(Math.floor(top.x), floor) !== CELL_SOLID) floor--;
  start.x = start.prevX = top.x;
  start.y = start.prevY = floor + 1;
  start.vx = start.vy = 0;
  for (let t = 0; t < 60 && !start.grounded; t++) {
    s.setInput(0, 0);
    s.step();
  }
  s.drainEvents();

  let dir = 1, hold = 0, prev = 0, airJumped = false, y0 = start.y, highest = start.y, reached = false;
  let ticks = 0;
  for (let t = 0; t < 60 * 30 && !reached; t++, ticks++) {
    const a = p();
    let b = dir > 0 ? BTN_RIGHT : BTN_LEFT;
    if (a.grounded) airJumped = false;
    const airJump = !a.grounded && a.wallDir === 0 && a.vy < 0 && !airJumped;
    if (hold === 0 && !(prev & BTN_JUMP) && (a.grounded || a.wallDir !== 0 || airJump)) {
      if (airJump) airJumped = true;
      if (a.wallDir !== 0) dir = -a.wallDir;
      b = dir > 0 ? BTN_RIGHT : BTN_LEFT;
      hold = 16;
    }
    if (hold > 0) {
      hold--;
      b |= BTN_JUMP;
    }
    prev = b;
    s.setInput(0, b);
    s.step();
    for (const e of s.drainEvents()) if (e.type === 'room' && w.room.id === 'oakwood.canopy') reached = true;
    if (!reached) highest = Math.max(highest, p().y);
  }
  console.log(`    climbed from y ${y0.toFixed(1)}${reached ? ` into the canopy in ${(ticks / 60).toFixed(1)} s` : `, best y ${highest.toFixed(1)}`}`);
  assert(reached, `the climb stalled at y ${highest.toFixed(2)} (exit row at y ${top.y})`);
});

done();
