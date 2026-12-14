import type { ContentDB } from '../content/ContentDB';
import { SWITCH_DEATH, SWITCH_RESONANCE, SimEvent } from '../core/events';
import { BTN_SWAP1, InputState } from '../core/input';
import type { PartyRpg } from '../rpg/PartyRpg';
import type { Profile } from '../rpg/Profile';
import { computeStats, seedCount } from '../rpg/stats';
import { computeTalentMods } from '../rpg/talents';
import type { ByteReader, ByteWriter } from '../net/codec';
import type { World } from '../world/World';
import type { PlayerActor } from './PlayerActor';

/**
 * The Echoes one player carries (Docs/GameDesign.md §3.2): up to three characters, one on the field. Only the field
 * character is in the world's actor list; the others wait off-field (their skill cooldowns keep running, they get
 * a share of the energy). Owns the switch rules: cooldown, the Resonance bar (a switch at full plays the leaving
 * character's outro and the incoming one's intro), and the automatic switch when the field character falls.
 */
export class Party {
  /** Index of the field character in `members`. */
  active = 0;
  /** Held buttons of the player for the next tick (written by the Session). */
  buttons = 0;
  /** Ticks before the next switch is allowed. */
  switchCooldown = 0;
  resonance = 0;
  readonly input = new InputState();
  /** Profile, quests, dialogue, inventory (set by World.spawnParty). */
  rpg: PartyRpg | null = null;
  private _deadTicks = 0;

  constructor(
    /** Player slot (0 = first player of the session). */
    readonly slot: number,
    readonly members: PlayerActor[],
  ) {
    for (const m of members) m.party = this;
  }

  /** Party state + every member's state (network snapshots). */
  netWrite(o: ByteWriter): void {
    o.f64(this.active);
    o.f64(this.buttons);
    o.f64(this.switchCooldown);
    o.f64(this.resonance);
    o.f64(this.resonanceMax);
    o.f64(this.input.held);
    o.f64(this.input.prev);
    o.f64(this._deadTicks);
    for (const m of this.members) m.netWrite(o);
  }

  netRead(i: ByteReader): void {
    this.active = i.f64();
    this.buttons = i.f64();
    this.switchCooldown = i.f64();
    this.resonance = i.f64();
    this.resonanceMax = i.f64();
    this.input.held = i.f64();
    this.input.prev = i.f64();
    this._deadTicks = i.f64();
    for (const m of this.members) m.netRead(i);
  }

  /** The character on the field. */
  get field(): PlayerActor {
    return this.members[this.active];
  }

  get resonanceFull(): boolean {
    return this.resonance >= this.resonanceMax;
  }

  resonanceMax = 100;

  /** Before the actors tick: hands the input to the field character, runs switches and off-field cooldowns. */
  preTick(w: World): void {
    this.resonanceMax = w.rules.resonanceMax;
    // in a dialogue / shop: no control, no damage (the world keeps running in co-op)
    const busy = this.rpg?.busy === true;
    this.input.feed(busy ? 0 : this.buttons);
    if (busy) this.field.iframes = Math.max(this.field.iframes, 2);
    this.field.buttons = busy ? 0 : this.buttons;
    if (this.switchCooldown > 0) this.switchCooldown--;
    for (let i = 0; i < this.members.length; i++) if (i !== this.active) this.members[i].tickOffField();
    const f = this.field;
    if (f.dead) {
      if (++this._deadTicks >= w.rules.deathSwitchDelay) {
        const next = this.nextAlive();
        if (next >= 0) this.switchTo(w, next, SWITCH_DEATH);
      }
      return;
    }
    this._deadTicks = 0;
    for (let i = 0; i < 3; i++) if (this.input.pressed(BTN_SWAP1 << i)) this.trySwitch(w, i);
  }

  /** Switches to member `i` if the rules allow it now. */
  trySwitch(w: World, i: number): boolean {
    if (i === this.active || i >= this.members.length || this.switchCooldown > 0) return false;
    const f = this.field;
    if (f.dead || this.members[i].dead || f.state === 'ledgeClimb') return false;
    this.switchTo(w, i, this.resonanceFull ? SWITCH_RESONANCE : 0);
    return true;
  }

  /** Credits a hit landed by `by` (energy, Resonance). */
  onHitLanded(w: World, by: PlayerActor, energy: number): void {
    by.gainEnergy(w, energy * (1 + by.talents.energyGain));
    const share = energy * w.rules.benchEnergyShare;
    for (const m of this.members) if (m !== by) m.gainEnergy(w, share);
    if (this.resonance < this.resonanceMax) this.resonance = Math.min(this.resonanceMax, this.resonance + w.rules.resonancePerHit);
  }

  memberById(id: string): PlayerActor | null {
    for (const m of this.members) if (m.def.id === id) return m;
    return null;
  }

  /** Heals a member (a fallen off-field member comes back with that much health). */
  heal(w: World, m: PlayerActor, amount: number): void {
    if (m.dead) {
      if (m === this.field) return;
      m.dead = false;
      m.setState('idle');
      m.hp = 0;
    }
    const before = m.hp;
    m.hp = Math.min(m.maxHp, m.hp + amount);
    w.events.emit(new SimEvent('heal', m.id, 0, m.x, m.y, m.hp - before, 0, m.def.id));
  }

  /** Recomputes every member's stats from the profile (level / weapon changed); health keeps its ratio. */
  refreshStats(content: ContentDB, profile: Profile): void {
    for (const a of this.members) {
      const m = profile.member(a.def.id);
      if (!m) continue;
      const ratio = a.maxHp > 0 ? a.hp / a.maxHp : 1;
      computeTalentMods(content, m, a.talents);
      computeStats(content, m, profile.weapon(m.weapon), a.stats, seedCount(content, profile), a.talents);
      if (!a.dead) a.hp = Math.max(1, Math.round(a.stats.hp * ratio));
    }
  }

  /** Full health for everyone (rest shrines). */
  healAll(): void {
    for (const m of this.members) if (!m.dead) m.hp = m.maxHp;
  }

  get allDead(): boolean {
    for (const m of this.members) if (!m.dead) return false;
    return true;
  }

  private nextAlive(): number {
    const n = this.members.length;
    for (let k = 1; k < n; k++) {
      const i = (this.active + k) % n;
      if (!this.members[i].dead) return i;
    }
    return -1;
  }

  private switchTo(w: World, i: number, flags: number): void {
    const out = this.field;
    const inc = this.members[i];
    inc.takeOver(out);
    if (flags & SWITCH_RESONANCE) {
      if (out.def.outro) w.spawnProjectile(out.def.outro, out, out.x, out.y + out.h * 0.5, 0);
      this.resonance = 0;
    }
    this.active = i;
    this.switchCooldown = w.rules.switchCooldown;
    w.replaceActor(out, inc);
    w.events.emit(new SimEvent('switch', inc.id, out.id, inc.x, inc.y, 0, flags, inc.def.id));
    if (flags & SWITCH_RESONANCE) inc.playIntro(w);
  }
}
