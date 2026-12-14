import { findMove } from '../content/ContentDB';
import type { CharacterDef, MoveDef } from '../content/types';
import { SimEvent } from '../core/events';
import { BTN_ATTACK, BTN_DASH, BTN_DOWN, BTN_JUMP, BTN_SKILL, BTN_ULTIMATE, BTN_UP, InputState } from '../core/input';
import { SIM_DT, approach, ticks } from '../core/math';
import { CELL_CRATE, CELL_SOLID, CELL_VINE, CELL_WATER, EPS } from '../world/TileGrid';
import type { ByteReader, ByteWriter } from '../net/codec';
import type { World } from '../world/World';
import { Actor } from './Actor';
import type { Party } from './Party';
import { MOVE_CHARGE, MOVE_FINISHER, MOVE_NORMAL, MOVE_OTHER, MOVE_SKILL, MOVE_ULTIMATE, TalentMods, isMove } from '../rpg/talents';

/** How far below a ledge's top the body's top may be for a grab (tiles). */
const LEDGE_REACH = 0.5;
/** The hanging body's top sits this far below the ledge top. */
const HANG_DROP = 0.1;

/**
 * A player-controlled character: a platformer controller (run, variable jump with coyote time and buffering, air
 * jumps, dash with i-frames, wall slide / jump, ledge grab / climb, one-way platform drop) plus the combo state
 * machine. Every number comes from its CharacterDef.
 *
 * States: idle, run, jump, fall, wallSlide, dash, ledgeHang, ledgeClimb, attack, hurt, dead, swim, climb, charge.
 *
 * Combat depth: Down + Attack = parry stance (`def.parry`: an attack landing in its first ticks is parried, the
 * next hit is a riposte); holding Attack past rules.chargeStart = charge stance, released when full = `def.charge`
 * (super armor, breaks guards); Attack next to a broken enemy = `def.finisher`.
 *
 * Phase 4: water ('swim': slow sinking, strokes instead of jumps), vines ('climb'), pushing crates.
 *
 * Phase 2: an elemental skill (cooldown), an ultimate (energy from hits), Focus after a perfect dodge, and the party
 * hooks (taking over the field from the previous character, intro move, off-field cooldowns).
 */
export class PlayerActor extends Actor {
  readonly input = new InputState();
  /** Held buttons for the next tick (written by the Session). */
  buttons = 0;
  readonly gravity: number;
  readonly jumpSpeed: number;
  /** The party it belongs to (set by Party). */
  party: Party | null = null;
  /** Energy toward the ultimate (0..def.energyCost). */
  energy = 0;
  /** Ticks before the skill is ready. */
  skillCooldown = 0;
  /** Focus left (ticks): after a perfect dodge, hits deal more damage. */
  focus = 0;
  /** Riposte window left (ticks): after a parry, the next hit deals more damage. */
  riposte = 0;
  /** Ticks Attack has been held (charging starts past rules.chargeStart). */
  private _hold = 0;
  /** Effects of the member's learned talents (rebuilt with its stats by Party.refreshStats). */
  readonly talents = new TalentMods();

  private _coyote = 0;
  private _jumpBuf = 0;
  private _attackBuf = 0;
  private _skillBuf = 0;
  private _ultBuf = 0;
  /** The current dash already earned a perfect dodge. */
  private _dodged = false;
  private _dashCd = 0;
  private _dashDir = 1;
  private _airJumps = 0;
  private _airDashes = 0;
  private _wallLock = 0;
  private _ledgeCd = 0;
  private _climbX = 0;
  private _climbY = 0;
  private _wasGrounded = false;
  /** In water last tick (splash events on change). */
  private _inWater = false;
  /** Ticks spent pushing against a crate. */
  private _push = 0;

  constructor(
    id: number,
    readonly def: CharacterDef,
    /** Player slot (0 = first player of the session). */
    readonly slot: number,
  ) {
    // own copy: levels and weapons change it (Party.refreshStats)
    super(id, 'players', { ...def.stats });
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
    this._hold = this.input.down(BTN_ATTACK) ? this._hold + 1 : 0;
    if (this.input.pressed(BTN_SKILL)) this._skillBuf = w.rules.attackBuffer + 1;
    if (this.input.pressed(BTN_ULTIMATE)) this._ultBuf = w.rules.attackBuffer + 1;
  }

  // ------------------------------------------------------------------ network state

  netWrite(o: ByteWriter): void {
    super.netWrite(o);
    const s = this.stats;
    o.f64(s.level);
    o.f64(s.hp);
    o.f64(s.atk);
    o.f64(s.def);
    o.f64(s.critRate);
    o.f64(s.critDmg);
    o.f64(s.poise);
    o.f64(this.input.held);
    o.f64(this.input.prev);
    o.f64(this._coyote);
    o.f64(this._jumpBuf);
    o.f64(this._attackBuf);
    o.f64(this._skillBuf);
    o.f64(this._ultBuf);
    o.f64(this._dashCd);
    o.f64(this._dashDir);
    o.f64(this._airJumps);
    o.f64(this._airDashes);
    o.f64(this._wallLock);
    o.f64(this._ledgeCd);
    o.f64(this._climbX);
    o.f64(this._climbY);
    o.f64(this._push);
    o.f64(this.energy);
    o.f64(this.skillCooldown);
    o.f64(this.focus);
    o.f64(this.riposte);
    o.f64(this._hold);
    o.f64(this.buttons);
    o.u8((this._dodged ? 1 : 0) | (this._wasGrounded ? 2 : 0) | (this._inWater ? 4 : 0));
  }

  netRead(i: ByteReader): void {
    super.netRead(i);
    const s = this.stats;
    s.level = i.f64();
    s.hp = i.f64();
    s.atk = i.f64();
    s.def = i.f64();
    s.critRate = i.f64();
    s.critDmg = i.f64();
    s.poise = i.f64();
    this.input.held = i.f64();
    this.input.prev = i.f64();
    this._coyote = i.f64();
    this._jumpBuf = i.f64();
    this._attackBuf = i.f64();
    this._skillBuf = i.f64();
    this._ultBuf = i.f64();
    this._dashCd = i.f64();
    this._dashDir = i.f64();
    this._airJumps = i.f64();
    this._airDashes = i.f64();
    this._wallLock = i.f64();
    this._ledgeCd = i.f64();
    this._climbX = i.f64();
    this._climbY = i.f64();
    this._push = i.f64();
    this.energy = i.f64();
    this.skillCooldown = i.f64();
    this.focus = i.f64();
    this.riposte = i.f64();
    this._hold = i.f64();
    this.buttons = i.f64();
    const b = i.u8();
    this._dodged = (b & 1) !== 0;
    this._wasGrounded = (b & 2) !== 0;
    this._inWater = (b & 4) !== 0;
  }

  protected netMove(id: string): MoveDef | null {
    return (findMove(this.def.moves, id) as MoveDef | undefined) ?? null;
  }

  get maxEnergy(): number {
    return this.def.energyCost;
  }

  get ultimateReady(): boolean {
    return this.def.ultimate !== '' && this.energy >= this.def.energyCost;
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
      case 'climb':
        this.tickClimb(w);
        break;
      case 'charge':
        this.tickCharge(w);
        break;
      default:
        this.tickFree(w);
    }
    this.stateTick++;
  }

  private countDown(): void {
    if (this._jumpBuf > 0) this._jumpBuf--;
    if (this._attackBuf > 0) this._attackBuf--;
    if (this._skillBuf > 0) this._skillBuf--;
    if (this._ultBuf > 0) this._ultBuf--;
    if (this.skillCooldown > 0) this.skillCooldown--;
    if (this.focus > 0) this.focus--;
    if (this.riposte > 0) this.riposte--;
    if (this._dashCd > 0) this._dashCd--;
    if (this._wallLock > 0) this._wallLock--;
    if (this._ledgeCd > 0) this._ledgeCd--;
    if (this.iframes > 0) this.iframes--;
    if (this.grounded) this._coyote = ticks(this.def.movement.coyoteTime);
    else if (this._coyote > 0) this._coyote--;
  }

  /** True if the body's middle is in a cell of `kind`. */
  private midIn(w: World, kind: number): boolean {
    return w.room.grid.get(Math.floor(this.x), Math.floor(this.y + this.h * 0.5)) === kind;
  }

  /** Water enter / leave: splash events, air resources back while swimming. */
  private updateWater(w: World): boolean {
    const inWater = this.midIn(w, CELL_WATER);
    if (inWater !== this._inWater) {
      this._inWater = inWater;
      w.events.emit(new SimEvent('splash', this.id, 0, this.x, this.y + this.h * 0.5, 0, inWater ? 1 : 0));
    }
    if (inWater) {
      this._airJumps = this.def.movement.airJumps;
      this._airDashes = this.def.movement.airDashes;
    }
    return inWater;
  }

  get inWater(): boolean {
    return this._inWater;
  }

  /** idle / run / jump / fall / wallSlide / swim: the free-movement states. */
  private tickFree(w: World): void {
    const m = this.def.movement;
    const dir = this._wallLock > 0 ? 0 : this.input.moveX;
    if (dir !== 0) this.facing = dir;
    const swim = this.updateWater(w);
    if (this.tryClimb(w)) return;

    if (this.grounded && this.onPlatform && this.input.down(BTN_DOWN) && this._jumpBuf > 0) {
      this._jumpBuf = 0;
      this.dropThrough = 10;
    }
    if (this.tryDash(w) || this.tryUltimate(w) || this.trySkill(w) || this.tryParry(w) || this.tryAttack(w) || this.tryCharge(w)) return;
    if (swim && !this.grounded && this._jumpBuf > 0) this.stroke(w);
    else this.tryJump(w);

    const speed = swim ? m.runSpeed * w.rules.waterSpeed : m.runSpeed;
    if (this._wallLock === 0) this.vx = approach(this.vx, dir * speed, (this.grounded ? m.groundAccel : m.airAccel) * SIM_DT);
    if (swim) this.fall(this.gravity * w.rules.waterGravity, w.rules.waterMaxFall, SIM_DT);
    else this.applyGravity(this.state === 'wallSlide');
    this.moveAndLand(w);
    this.tryPush(w, dir);
    if (this.grounded) {
      this.setState(dir !== 0 ? 'run' : 'idle');
    } else if (swim) {
      this.setState('swim');
    } else if (this.tryLedgeGrab(w)) {
      return;
    } else if (this.vy <= 0 && this.wallDir !== 0 && dir === this.wallDir) {
      this.setState('wallSlide');
    } else {
      this.setState(this.vy > 0 ? 'jump' : 'fall');
    }
  }

  /** A swim stroke: upward push; with the head out of the water, a hop that clears a one-tile bank. */
  private stroke(w: World): void {
    this._jumpBuf = 0;
    const headOut = w.room.grid.get(Math.floor(this.x), Math.floor(this.top - 0.05)) !== CELL_WATER;
    this.vy = this.jumpSpeed * (headOut ? w.rules.waterExitJump : w.rules.waterStroke);
    w.events.emit(new SimEvent('jump', this.id, 0, this.x, this.y, 0, 2));
  }

  /** Grabs a vine: up held (or down while airborne) with the body's middle on a vine cell. */
  private tryClimb(w: World): boolean {
    if (!this.midIn(w, CELL_VINE)) return false;
    const up = this.input.down(BTN_UP), downKey = this.input.down(BTN_DOWN);
    if (!up && !(downKey && !this.grounded)) return false;
    this.x = Math.floor(this.x) + 0.5;
    this.vx = 0;
    this.vy = 0;
    this._airJumps = this.def.movement.airJumps;
    this._airDashes = this.def.movement.airDashes;
    this.setState('climb');
    w.events.emit(new SimEvent('climb', this.id, 0, this.x, this.y));
    return true;
  }

  /** On a vine: up / down at climbSpeed, jump to let go (sideways with the stick), off the top = a hop up. */
  private tickClimb(w: World): void {
    if (this._jumpBuf > 0) {
      this._jumpBuf = 0;
      const dir = this.input.moveX;
      if (dir !== 0) this.facing = dir;
      this.vx = dir * this.def.movement.runSpeed;
      this.vy = this.jumpSpeed * 0.85;
      this.setState('jump');
      w.events.emit(new SimEvent('jump', this.id, 0, this.x, this.y));
      return;
    }
    if (this.tryDash(w)) return;
    const v = (this.input.down(BTN_UP) ? 1 : 0) - (this.input.down(BTN_DOWN) ? 1 : 0);
    this.vx = 0;
    this.vy = v * w.rules.climbSpeed;
    this.moveAndLand(w);
    // held while the middle or the feet are on the vine: the feet reach its top cell before letting go
    if (this.midIn(w, CELL_VINE) || w.room.grid.get(Math.floor(this.x), Math.floor(this.y + EPS)) === CELL_VINE) {
      if (this.grounded && v < 0) this.setState('idle');
      return;
    }
    // left the vine: over its top = a small hop onto what is above, below its bottom = falling
    if (v > 0) {
      this.vy = this.jumpSpeed * 0.8;
      const dir = this.input.moveX;
      if (dir !== 0) {
        this.facing = dir;
        this.vx = dir * this.def.movement.runSpeed;
      }
    }
    this.setState(this.grounded ? 'idle' : this.vy > 0 ? 'jump' : 'fall');
  }

  /** Walking into a crate on the ground for cratePushTicks moves it one cell. */
  private tryPush(w: World, dir: number): void {
    if (!this.grounded || dir === 0 || this.wallDir !== dir) {
      this._push = 0;
      return;
    }
    const col = dir > 0 ? Math.round(this.right) : Math.round(this.left) - 1;
    const row = Math.floor(this.y + EPS);
    if (w.room.grid.get(col, row) !== CELL_CRATE) {
      this._push = 0;
      return;
    }
    if (++this._push >= w.rules.cratePushTicks && w.pushCrate(col, row, dir)) this._push = 0;
  }

  private tickAttack(w: World): void {
    const mv = this.move;
    if (!mv) return this.toNeutral();
    const m = this.def.movement;
    if (this.moveFrame >= mv.cancelFrom) {
      if (this.tryUltimate(w) || this.trySkill(w) || this.tryParry(w) || (this.isCombo(mv) && this.tryCharge(w))) {
        if (this.state === 'charge') return;
      } else if (this._attackBuf > 0 && mv.next) {
        this._attackBuf = 0;
        this.faceInput();
        this.startMove(w, this.moveOf(mv.next));
      } else if (this.tryDash(w)) {
        return;
      }
    }
    const cur = this.move as MoveDef;
    if (cur.hover) {
      this.vx = this.moveFrame < cur.lungeFrames ? this.facing * cur.lunge : 0;
      this.vy = 0;
      this.moveAndLand(w);
      if (this.advanceMove(w)) this.toNeutral();
      return;
    }
    if (this.grounded) {
      this.vx = this.moveFrame < cur.lungeFrames ? this.facing * cur.lunge : approach(this.vx, 0, m.groundAccel * SIM_DT);
    } else {
      this.vx = approach(this.vx, this.input.moveX * m.runSpeed, m.airAccel * 0.5 * SIM_DT);
    }
    this.applyGravity(false);
    this.moveAndLand(w);
    if (this.advanceMove(w)) this.toNeutral();
  }

  /**
   * Charge stance: walks slowly; letting go when full releases the charged move, earlier = nothing; a dash cancels.
   */
  private tickCharge(w: World): void {
    const c = w.combat;
    const full = this.chargeTicks(w);
    if (this.stateTick === full) w.events.emit(new SimEvent('charge', this.id, 0, this.x, this.y, 0, 1));
    if (!this.input.down(BTN_ATTACK)) {
      if (this.stateTick >= full && this.def.charge) {
        this.faceInput();
        this.startMove(w, this.moveOf(this.def.charge));
      } else {
        w.events.emit(new SimEvent('charge', this.id, 0, this.x, this.y, 0, 2));
        this.toNeutral();
      }
      return;
    }
    if (this.tryDash(w)) return;
    const m = this.def.movement;
    const dir = this.input.moveX;
    if (dir !== 0) this.facing = dir;
    this.vx = approach(this.vx, dir * m.runSpeed * c.chargeWalk, m.groundAccel * SIM_DT);
    this.applyGravity(false);
    this.moveAndLand(w);
    if (!this.grounded) this.toNeutral();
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
    // the party brings the next character in; the respawn point only when everyone fell
    if (this.stateTick >= this.def.respawnDelay && (!this.party || this.party.allDead)) w.respawnPlayer(this);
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
    this._dodged = false;
    this.iframes = Math.max(this.iframes, ticks(m.dashTime));
    this.move = null;
    this.setState('dash');
    this.stateTick = 0;
    w.events.emit(new SimEvent('dash', this.id, 0, this.x, this.y));
    return true;
  }

  /** Down + Attack: the parry stance. */
  private tryParry(w: World): boolean {
    const id = this.def.parry ?? '';
    if (this._attackBuf === 0 || !id || !this.input.down(BTN_DOWN)) return false;
    this._attackBuf = 0;
    this.faceInput();
    this.startMove(w, this.moveOf(id));
    return true;
  }

  /** Attack held long enough on the ground: the charge stance. */
  private tryCharge(w: World): boolean {
    if (!this.def.charge || !this.grounded || this._hold < w.combat.chargeStart) return false;
    this.move = null;
    this.vx = 0;
    this.setState('charge');
    w.events.emit(new SimEvent('charge', this.id, 0, this.x, this.y));
    return true;
  }

  /** True for the moves of the ground combo (charging may cancel them). */
  private isCombo(m: MoveDef): boolean {
    let id = this.def.groundCombo;
    for (let n = 0; id && n < 8; n++) {
      if (id === m.id) return true;
      id = this.moveOf(id).next;
    }
    return false;
  }

  /** Ticks to a full charge (rules.chargeTicks shortened by talents, at least a quarter of it). */
  chargeTicks(w: World): number {
    return Math.round(w.combat.chargeTicks * (1 - Math.min(0.75, this.talents.chargeSpeed)));
  }

  /** What a move counts as for talents (MOVE_*). */
  moveKind(m: MoveDef | null): number {
    const d = this.def;
    if (m === null) return MOVE_OTHER;
    if (isMove(m, d.skill)) return MOVE_SKILL;
    if (isMove(m, d.ultimate)) return MOVE_ULTIMATE;
    if (isMove(m, d.charge)) return MOVE_CHARGE;
    if (isMove(m, d.finisher)) return MOVE_FINISHER;
    if (isMove(m, d.parry) || isMove(m, d.intro)) return MOVE_OTHER;
    return MOVE_NORMAL;
  }

  /** True while the parry stance would parry an attack coming from `fromX` with move `m` (null = contact). */
  parries(fromX: number, m: MoveDef | null): boolean {
    const mv = this.move;
    const win = mv ? mv.parry ?? 0 : 0;
    if (this.state !== 'attack' || !mv || win <= 0 || this.moveFrame >= win + this.talents.parryWindow) return false;
    if (m && m.unparryable === true) return false;
    // facing it (an attacker overlapping the body counts as in front)
    return (fromX - this.x) * this.facing > -0.3;
  }

  /** A parry landed: out of the stance at once (free to strike), riposte window, energy. */
  onParry(w: World): void {
    const c = w.combat;
    this.riposte = c.riposteTicks;
    this.move = null;
    this.iframes = Math.max(this.iframes, 20);
    if (this.party) {
      this.party.onHitLanded(w, this, c.parryEnergy);
      const heal = Math.round(this.maxHp * this.talents.parryHeal);
      if (heal > 0 && this.hp < this.maxHp) this.party.heal(w, this, heal);
    }
    this.toNeutral();
  }

  private tryAttack(w: World): boolean {
    if (this._attackBuf === 0) return false;
    const fin = this.def.finisher ?? '';
    if (fin && this.grounded) {
      const t = w.finisherTarget(this);
      if (t) {
        this._attackBuf = 0;
        this.facing = t.x >= this.x ? 1 : -1;
        this.startMove(w, this.moveOf(fin));
        return true;
      }
    }
    const id = this.grounded ? this.def.groundCombo : this.def.airAttack;
    if (!id) return false;
    this._attackBuf = 0;
    this.faceInput();
    this.startMove(w, this.moveOf(id));
    return true;
  }

  private trySkill(w: World): boolean {
    if (this._skillBuf === 0 || this.skillCooldown > 0 || !this.def.skill) return false;
    this._skillBuf = 0;
    this.skillCooldown = Math.round(this.def.skillCooldown * (1 - Math.min(0.75, this.talents.skillCooldown)));
    this.faceInput();
    this.startMove(w, this.moveOf(this.def.skill));
    w.events.emit(new SimEvent('skill', this.id, 0, this.x, this.y, 0, 0, this.def.skill));
    return true;
  }

  private tryUltimate(w: World): boolean {
    if (this._ultBuf === 0 || !this.ultimateReady) return false;
    this._ultBuf = 0;
    this.energy = 0;
    this.faceInput();
    this.startMove(w, this.moveOf(this.def.ultimate));
    w.events.emit(new SimEvent('ultimate', this.id, 0, this.x, this.y, 0, 0, this.def.ultimate));
    return true;
  }

  /** Adds energy toward the ultimate (announces when it becomes ready). */
  gainEnergy(w: World, amount: number): void {
    if (!this.def.ultimate || this.energy >= this.def.energyCost || this.dead) return;
    this.energy = Math.min(this.def.energyCost, this.energy + amount);
    if (this.energy >= this.def.energyCost) w.events.emit(new SimEvent('energyFull', this.id));
  }

  /**
   * An attack would have hit during the first ticks of a dash: Focus (once per dash). True if it counted.
   */
  tryPerfectDodge(w: World, attacker: Actor): boolean {
    if (this.state !== 'dash' || this._dodged || this.stateTick > w.rules.perfectDodgeWindow) return false;
    this._dodged = true;
    this.focus = w.rules.focusTicks;
    w.events.emit(new SimEvent('perfectDodge', this.id, attacker.id, this.x, this.y));
    return true;
  }

  // ------------------------------------------------------------------ party

  /** Off-field tick: cooldowns keep running, Focus ends. */
  tickOffField(): void {
    if (this.skillCooldown > 0) this.skillCooldown--;
    this.focus = 0;
  }

  /** Comes onto the field where `prev` stands, keeping its motion and held input (no phantom presses). */
  takeOver(prev: PlayerActor): void {
    this.x = prev.x;
    this.y = prev.y;
    this.prevX = prev.prevX;
    this.prevY = prev.prevY;
    this.vx = prev.vx;
    this.vy = prev.vy;
    this.facing = prev.facing;
    this.grounded = prev.grounded;
    this.onPlatform = prev.onPlatform;
    this.wallDir = prev.wallDir;
    this.dropThrough = prev.dropThrough;
    this.input.held = prev.input.held;
    this.input.prev = prev.input.held;
    this.buttons = prev.buttons;
    this.move = null;
    this.stun = 0;
    this.freeze = 0;
    this._attackBuf = this._skillBuf = this._ultBuf = this._jumpBuf = 0;
    this._wasGrounded = this.grounded;
    this.iframes = Math.max(this.iframes, 12);
    this.setState(this.grounded ? 'idle' : this.vy > 0 ? 'jump' : 'fall');
  }

  /** The intro move (switch at full Resonance). */
  playIntro(w: World): void {
    if (!this.def.intro) return;
    this.faceInput();
    this.startMove(w, this.moveOf(this.def.intro));
  }

  /** Grabs a ledge in front of a falling body touching a wall while holding toward it. */
  private tryLedgeGrab(w: World): boolean {
    if (this.vy > 0 || this._ledgeCd > 0 || this.wallDir === 0 || this.input.moveX !== this.wallDir) return false;
    const grid = w.room.grid;
    const dir = this.wallDir;
    const col = dir > 0 ? Math.round(this.right) : Math.round(this.left) - 1;
    const row = Math.floor(this.top - 0.01);
    if (grid.get(col, row) !== CELL_SOLID || grid.isSolid(col, row + 1)) return false;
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
    this.focus = 0;
    this.riposte = 0;
    this.iframes = 90;
    this.setState('idle');
  }
}
