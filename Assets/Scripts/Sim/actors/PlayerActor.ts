import { findMove } from '../content/ContentDB';
import type { CharacterDef, MoveDef } from '../content/types';
import { SimEvent } from '../core/events';
import { BTN_ATTACK, BTN_DASH, BTN_DOWN, BTN_JUMP, BTN_UP, InputState } from '../core/input';
import { SIM_DT, approach, ticks } from '../core/math';
import { CELL_SOLID } from '../world/TileGrid';
import type { World } from '../world/World';
import { Actor } from './Actor';

/** How far below a ledge's top the body's top may be for a grab (tiles). */
const LEDGE_REACH = 0.5;
/** The hanging body's top sits this far below the ledge top. */
const HANG_DROP = 0.1;

/**
 * A player-controlled character: a platformer controller (run, variable jump with coyote time and buffering, air
 * jumps, dash with i-frames, wall slide / jump, ledge grab / climb, one-way platform drop) plus the combo state
 * machine. Every number comes from its CharacterDef.
 *
 * States: idle, run, jump, fall, wallSlide, dash, ledgeHang, ledgeClimb, attack, hurt, dead.
 */
export class PlayerActor extends Actor {
  readonly input = new InputState();
  /** Held buttons for the next tick (written by the Session). */
  buttons = 0;
  readonly gravity: number;
  readonly jumpSpeed: number;

  private _coyote = 0;
  private _jumpBuf = 0;
  private _attackBuf = 0;
  private _dashCd = 0;
  private _dashDir = 1;
  private _airJumps = 0;
  private _airDashes = 0;
  private _wallLock = 0;
  private _ledgeCd = 0;
  private _climbX = 0;
  private _climbY = 0;
  private _wasGrounded = false;

  constructor(
    id: number,
    readonly def: CharacterDef,
    /** Player slot (0 = first player of the session). */
    readonly slot: number,
  ) {
    super(id, 'players', def.stats);
    this.w = def.body.w;
    this.h = def.body.h;
    const m = def.movement;
    this.gravity = (2 * m.jumpHeight) / (m.timeToApex * m.timeToApex);
    // take-off speed whose apex under the per-tick integration (velocity first, then position) is exactly jumpHeight
    const half = this.gravity * SIM_DT * 0.5;
    this.jumpSpeed = half + Math.sqrt(half * half + 2 * this.gravity * m.jumpHeight);
    this._airJumps = m.airJumps;
    this._airDashes = m.airDashes;
  }

  // ------------------------------------------------------------------ input

  preTick(w: World): void {
    this.input.feed(this.buttons);
    if (this.input.pressed(BTN_JUMP)) this._jumpBuf = ticks(this.def.movement.jumpBuffer) + 1;
    if (this.input.pressed(BTN_ATTACK)) this._attackBuf = w.rules.attackBuffer + 1;
  }

  // ------------------------------------------------------------------ tick

  tick(w: World): void {
    this.countDown();
    switch (this.state) {
      case 'dead':
        this.tickDead(w);
        break;
      case 'hurt':
        this.tickHurt(w);
        break;
      case 'dash':
        this.tickDash(w);
        break;
      case 'ledgeHang':
        this.tickLedgeHang(w);
        break;
      case 'ledgeClimb':
        this.tickLedgeClimb(w);
        break;
      case 'attack':
        this.tickAttack(w);
        break;
      default:
        this.tickFree(w);
    }
    this.stateTick++;
  }

  private countDown(): void {
    if (this._jumpBuf > 0) this._jumpBuf--;
    if (this._attackBuf > 0) this._attackBuf--;
    if (this._dashCd > 0) this._dashCd--;
    if (this._wallLock > 0) this._wallLock--;
    if (this._ledgeCd > 0) this._ledgeCd--;
    if (this.iframes > 0) this.iframes--;
    if (this.grounded) this._coyote = ticks(this.def.movement.coyoteTime);
    else if (this._coyote > 0) this._coyote--;
  }

  /** idle / run / jump / fall / wallSlide: the free-movement states. */
  private tickFree(w: World): void {
    const m = this.def.movement;
    const dir = this._wallLock > 0 ? 0 : this.input.moveX;
    if (dir !== 0) this.facing = dir;

    if (this.grounded && this.onPlatform && this.input.down(BTN_DOWN) && this._jumpBuf > 0) {
      this._jumpBuf = 0;
      this.dropThrough = 10;
    }
    if (this.tryDash(w) || this.tryAttack(w)) return;
    this.tryJump(w);

    if (this._wallLock === 0) this.vx = approach(this.vx, dir * m.runSpeed, (this.grounded ? m.groundAccel : m.airAccel) * SIM_DT);
    this.applyGravity(this.state === 'wallSlide');
    this.moveAndLand(w);
    if (this.grounded) {
      this.setState(dir !== 0 ? 'run' : 'idle');
    } else if (this.tryLedgeGrab(w)) {
      return;
    } else if (this.vy <= 0 && this.wallDir !== 0 && dir === this.wallDir) {
      this.setState('wallSlide');
    } else {
      this.setState(this.vy > 0 ? 'jump' : 'fall');
    }
  }

  private tickAttack(w: World): void {
    const mv = this.move;
    if (!mv) return this.toNeutral();
    const m = this.def.movement;
    if (this.moveFrame >= mv.cancelFrom) {
      if (this._attackBuf > 0 && mv.next) {
        this._attackBuf = 0;
        this.faceInput();
        this.startMove(w, this.moveOf(mv.next));
      } else if (this.tryDash(w)) {
        return;
      }
    }
    const cur = this.move as MoveDef;
    if (this.grounded) {
      this.vx = this.moveFrame < cur.lungeFrames ? this.facing * cur.lunge : approach(this.vx, 0, m.groundAccel * SIM_DT);
    } else {
      this.vx = approach(this.vx, this.input.moveX * m.runSpeed, m.airAccel * 0.5 * SIM_DT);
    }
    this.applyGravity(false);
    this.moveAndLand(w);
    if (this.advanceMove()) this.toNeutral();
  }

  private tickDash(w: World): void {
    const m = this.def.movement;
    this.vx = this._dashDir * m.dashSpeed;
    this.vy = 0;
    this.moveAndLand(w);
    if (this.stateTick + 1 >= ticks(m.dashTime) || this.wallDir === this._dashDir) {
      this.vx = this._dashDir * m.runSpeed;
      this.toNeutral();
    }
  }

  private tickHurt(w: World): void {
    if (this.stun > 0) this.stun--;
    if (this.grounded) this.vx = approach(this.vx, 0, this.def.movement.groundAccel * 0.5 * SIM_DT);
    this.applyGravity(false);
    this.moveAndLand(w);
    if (this.stun === 0) this.toNeutral();
  }

  private tickDead(w: World): void {
    this.applyGravity(false);
    this.moveAndLand(w);
    if (this.stateTick >= this.def.respawnDelay) w.respawnPlayer(this);
  }

  private tickLedgeHang(w: World): void {
    const away = this.input.moveX === -this.facing && this.input.moveX !== 0;
    if (this._jumpBuf > 0 && away) {
      this._jumpBuf = 0;
      this.wallJump(w, this.facing);
    } else if (this._jumpBuf > 0 || this.input.pressed(BTN_UP) || (this.input.moveX === this.facing && this.stateTick > 8)) {
      this._jumpBuf = 0;
      this.setState('ledgeClimb');
    } else if (this.input.pressed(BTN_DOWN) || away) {
      this._ledgeCd = 15;
      this.setState('fall');
    }
  }

  private tickLedgeClimb(_w: World): void {
    if (this.stateTick + 1 >= ticks(this.def.movement.ledgeClimbTime)) {
      this.x = this._climbX;
      this.y = this._climbY;
      this.vx = 0;
      this.vy = 0;
      this.grounded = true;
      this.setState('idle');
    }
  }

  // ------------------------------------------------------------------ actions

  private tryJump(w: World): boolean {
    if (this._jumpBuf === 0) return false;
    if (this.grounded || this._coyote > 0) {
      this.vy = this.jumpSpeed;
      this._coyote = 0;
      this._jumpBuf = 0;
      this.grounded = false;
      w.events.emit(new SimEvent('jump', this.id, 0, this.x, this.y));
      return true;
    }
    if (this.wallDir !== 0) {
      this._jumpBuf = 0;
      this.wallJump(w, this.wallDir);
      return true;
    }
    if (this._airJumps > 0) {
      this._airJumps--;
      this._jumpBuf = 0;
      this.vy = this.jumpSpeed * 0.9;
      w.events.emit(new SimEvent('jump', this.id, 0, this.x, this.y, 0, 1));
      return true;
    }
    return false;
  }

  /** Jumps away from a wall on side `wallDir`. */
  private wallJump(w: World, wallDir: number): void {
    const m = this.def.movement;
    this.vx = -wallDir * m.wallJumpSpeedX;
    this.vy = this.jumpSpeed;
    this.facing = -wallDir;
    this._wallLock = ticks(m.wallJumpLock);
    this.setState('jump');
    w.events.emit(new SimEvent('wallJump', this.id, 0, this.x, this.y));
  }

  private tryDash(w: World): boolean {
    if (!this.input.pressed(BTN_DASH) || this._dashCd > 0) return false;
    if (!this.grounded) {
      if (this._airDashes === 0) return false;
      this._airDashes--;
    }
    const m = this.def.movement;
    this.faceInput();
    this._dashDir = this.facing;
    this._dashCd = ticks(m.dashCooldown);
    this.iframes = Math.max(this.iframes, ticks(m.dashTime));
    this.move = null;
    this.setState('dash');
    this.stateTick = 0;
    w.events.emit(new SimEvent('dash', this.id, 0, this.x, this.y));
    return true;
  }

  private tryAttack(w: World): boolean {
    if (this._attackBuf === 0) return false;
    const id = this.grounded ? this.def.groundCombo : this.def.airAttack;
    if (!id) return false;
    this._attackBuf = 0;
    this.faceInput();
    this.startMove(w, this.moveOf(id));
    return true;
  }

  /** Grabs a ledge in front of a falling body touching a wall while holding toward it. */
  private tryLedgeGrab(w: World): boolean {
    if (this.vy > 0 || this._ledgeCd > 0 || this.wallDir === 0 || this.input.moveX !== this.wallDir) return false;
    const grid = w.room.grid;
    const dir = this.wallDir;
    const col = dir > 0 ? Math.round(this.right) : Math.round(this.left) - 1;
    const row = Math.floor(this.top - 0.01);
    if (grid.get(col, row) !== CELL_SOLID || grid.get(col, row + 1) === CELL_SOLID) return false;
    const ledgeTop = row + 1;
    if (ledgeTop - this.top > LEDGE_REACH) return false;
    const tx = dir > 0 ? col + this.w * 0.5 + 0.05 : col + 1 - this.w * 0.5 - 0.05;
    if (!this.fitsAt(grid, tx, ledgeTop)) return false;
    this._climbX = tx;
    this._climbY = ledgeTop;
    this.y = ledgeTop - this.h + HANG_DROP;
    this.vx = 0;
    this.vy = 0;
    this.facing = dir;
    this._airJumps = this.def.movement.airJumps;
    this._airDashes = this.def.movement.airDashes;
    this.setState('ledgeHang');
    w.events.emit(new SimEvent('ledgeGrab', this.id, 0, this.x, ledgeTop));
    return true;
  }

  // ------------------------------------------------------------------ helpers

  private applyGravity(wallSlide: boolean): void {
    const m = this.def.movement;
    let g = this.gravity;
    if (this.vy < 0) g *= m.fallGravityScale;
    else if (!this.input.down(BTN_JUMP)) g *= m.jumpCutGravityScale;
    this.fall(g, wallSlide ? m.wallSlideSpeed : m.maxFallSpeed, SIM_DT);
  }

  /** Moves; on touching ground after being airborne: landing event + air resources back. */
  private moveAndLand(w: World): void {
    const fallSpeed = -this.vy;
    this.sweep(w.room.grid, SIM_DT);
    if (this.grounded) {
      this._airJumps = this.def.movement.airJumps;
      this._airDashes = this.def.movement.airDashes;
      if (!this._wasGrounded) w.events.emit(new SimEvent('land', this.id, 0, this.x, this.y, fallSpeed));
      w.markSafe(this);
    }
    this._wasGrounded = this.grounded;
  }

  private faceInput(): void {
    const d = this.input.moveX;
    if (d !== 0) this.facing = d;
  }

  private toNeutral(): void {
    this.move = null;
    this.setState(this.grounded ? (this.input.moveX !== 0 ? 'run' : 'idle') : this.vy > 0 ? 'jump' : 'fall');
  }

  private moveOf(id: string): MoveDef {
    const m = findMove(this.def.moves, id);
    if (!m) throw new Error(`${this.def.id}: no move '${id}'`);
    return m;
  }

  // ------------------------------------------------------------------ reactions

  protected enterHurt(_w: World): void {
    this.iframes = this.def.hurtIframes;
  }

  protected enterDead(_w: World): void {}

  /** Back to life at (x, y) with full health (the World picks the place). */
  revive(x: number, y: number): void {
    this.dead = false;
    this.hp = this.maxHp;
    this.poise = this.stats.poise;
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.move = null;
    this.iframes = 90;
    this.setState('idle');
  }
}
