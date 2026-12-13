// Phase 1 "done" check: a simple bot plays the Oakwood level with the real content, from the new-game start to the
// boss arena (gate → hollow → ridge → arena; the boss fight itself is boss.test.ts), through the Sim only. It runs toward the next exit, jumps walls and gaps (air jump
// when still blocked, ledge grabs climb by holding forward), dashes over hazards and slashes enemies in its way.
// A layout change that makes the level impossible (or a controller regression) fails here.
import { EnemyActor } from '../Assets/Scripts/Sim/actors/EnemyActor';
import type { PlayerActor } from '../Assets/Scripts/Sim/actors/PlayerActor';
import type { SimEvent } from '../Assets/Scripts/Sim/core/events';
import { BTN_ATTACK, BTN_DASH, BTN_JUMP, BTN_LEFT, BTN_RIGHT } from '../Assets/Scripts/Sim/core/input';
import { Profile } from '../Assets/Scripts/Sim/rpg/Profile';
import { LocalSession } from '../Assets/Scripts/Sim/session/LocalSession';
import { CELL_HAZARD, CELL_PLATFORM, CELL_SOLID } from '../Assets/Scripts/Sim/world/TileGrid';
import { assert, done, loadContent, test } from './harness';

console.log('playthrough');

/** Where the bot heads in each room: an exit digit, or 'goal'. */
const ROUTE: Record<string, string> = { 'oakwood.gate': '1', 'oakwood.hollow': '2', 'oakwood.ridge': '2' };
/** Reaching this room ends the run. */
const END_ROOM = 'oakwood.arena';

class Bot {
  private prev = 0;
  private jumpHold = 0;
  private airJumped = false;
  private tick = 0;

  constructor(private readonly s: LocalSession) {}

  private get p(): PlayerActor {
    return this.s.world.actor(this.s.playerId(0)) as PlayerActor;
  }

  /** Target x of the current room. */
  targetX(): number {
    const room = this.s.world.room;
    const key = ROUTE[room.id];
    assert(key, `the route doesn't know room ${room.id}`);
    if (key === 'goal') return room.goal.x + 0.5;
    const exit = room.exit(key);
    assert(exit, `room ${room.id} has no exit ${key}`);
    return exit.side > 0 ? room.width + 1 : exit.side < 0 ? -1 : exit.x;
  }

  input(): number {
    this.tick++;
    const w = this.s.world, p = this.p, g = w.room.grid;
    const dir = this.targetX() > p.x ? 1 : -1;
    let b = dir > 0 ? BTN_RIGHT : BTN_LEFT;
    // enemies in reach ahead: slash (pressed every few ticks so the combo chains)
    for (const a of w.actors) {
      if (!(a instanceof EnemyActor) || a.dead) continue;
      const dx = (a.x - p.x) * dir;
      if (dx > -0.4 && dx < 1.9 && Math.abs(a.y - p.y) < 1.6 && this.tick % 8 < 4) b |= BTN_ATTACK;
    }
    const cy = Math.floor(p.y + 0.01);
    const ax = Math.floor(p.x + dir * 0.9);
    const solid = (x: number, y: number): boolean => g.get(x, y) === CELL_SOLID;
    const wallAhead = solid(ax, cy) || solid(ax, cy + 1);
    const floor = (x: number): boolean => {
      const c = g.get(x, cy - 1);
      return c === CELL_SOLID || c === CELL_PLATFORM;
    };
    const hazardBelow = (x: number): boolean => {
      for (let y = cy - 1; y >= Math.max(0, cy - 4); y--) {
        const c = g.get(x, y);
        if (c === CELL_HAZARD) return true;
        if (c === CELL_SOLID) return false;
      }
      return false;
    };
    const gapAhead = !floor(ax) || !floor(Math.floor(p.x + dir * 1.6));
    if (p.grounded) {
      this.airJumped = false;
      if (this.jumpHold === 0 && (wallAhead || gapAhead) && !(this.prev & BTN_JUMP)) this.jumpHold = 22;
    } else if (p.vy < 0 && !this.airJumped && (wallAhead || hazardBelow(Math.floor(p.x)) || hazardBelow(ax))) {
      // falling while still blocked: air jump (a fresh press), dash if hazards are under us
      if (this.prev & BTN_JUMP) this.jumpHold = 0;
      else {
        this.airJumped = true;
        this.jumpHold = 18;
        if (hazardBelow(ax)) b |= BTN_DASH;
      }
    }
    if (this.jumpHold > 0) {
      this.jumpHold--;
      b |= BTN_JUMP;
    }
    this.prev = b;
    return b;
  }
}

test('the bot plays Oakwood from the start to the boss arena', () => {
  const content = loadContent();
  // Thornridge's exit to the arena opens with the main quest (quest.test.ts plays that part)
  const profile = Profile.newGame(content);
  profile.setFlag('wardenPath');
  const s = new LocalSession(content, 7, [profile]);
  const bot = new Bot(s);
  const visited: string[] = [s.world.room.id];
  let completed = false;
  let deaths = 0;
  let best = -Infinity, bestAt = 0, room = s.world.room.id;
  const limit = 60 * 180;
  for (let t = 0; t < limit && !completed; t++) {
    s.setInput(0, bot.input());
    s.step();
    const events: SimEvent[] = s.drainEvents();
    for (const e of events) {
      if (e.type === 'levelComplete') completed = true;
      // a fallen member is replaced by the next one: only a wiped party counts
      if (e.type === 'death' && e.actor === s.playerId(0) && s.party(0).allDead) deaths++;
      if (e.type === 'room') visited.push(s.world.room.id);
      if (e.type === 'room' && s.world.room.id === END_ROOM) completed = true;
    }
    if (completed) break;
    // progress watchdog: distance to the target must shrink at least every 20 s
    const p = s.world.actor(s.playerId(0)) as PlayerActor;
    if (s.world.room.id !== room) {
      room = s.world.room.id;
      best = -Infinity;
      bestAt = t;
    }
    const d = -Math.abs(bot.targetX() - p.x);
    if (d > best + 0.5) {
      best = d;
      bestAt = t;
    }
    assert(t - bestAt < 60 * 20, `stuck in ${room} at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}) state ${p.state} after ${(t / 60).toFixed(1)} s`);
  }
  console.log(`    rooms ${visited.join(' → ')}, deaths ${deaths}`);
  assert(completed, `the arena was not reached (rooms ${visited.join(' → ')})`);
  assert(deaths === 0, `the party was wiped ${deaths} time(s) — the level got harsher`);
});

done();
