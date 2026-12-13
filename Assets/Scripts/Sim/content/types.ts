/**
 * Content definitions: the JSON files of Assets/Data. Read-only at run time — state lives in Sim objects that
 * reference these (a PlayerActor holds its CharacterDef, never writes into it).
 *
 * Units: distances in tiles, speeds in tiles / second, combat timings in ticks (60 per second).
 */

export interface StatsDef {
  level: number;
  hp: number;
  atk: number;
  def: number;
  /** 0..1 */
  critRate: number;
  /** Bonus multiplier of a crit (0.5 = ×1.5). */
  critDmg: number;
  /** Damage an actor takes before flinching; 0 = always flinches. */
  poise: number;
}

export interface BodyDef {
  /** Collision box width / height (tiles), anchored at the feet center. */
  w: number;
  h: number;
}

export interface MovementDef {
  runSpeed: number;
  /** Speed change per second on ground / in the air. */
  groundAccel: number;
  airAccel: number;
  jumpHeight: number;
  /** Seconds from take-off to apex: with jumpHeight gives gravity and jump speed. */
  timeToApex: number;
  /** Gravity multiplier while falling (snappier falls). */
  fallGravityScale: number;
  /** Gravity multiplier while rising with the jump button released (variable jump height). */
  jumpCutGravityScale: number;
  maxFallSpeed: number;
  coyoteTime: number;
  jumpBuffer: number;
  airJumps: number;
  dashSpeed: number;
  dashTime: number;
  dashCooldown: number;
  /** Air dashes before landing. */
  airDashes: number;
  wallSlideSpeed: number;
  wallJumpSpeedX: number;
  /** Seconds the horizontal input is ignored after a wall jump. */
  wallJumpLock: number;
  ledgeClimbTime: number;
}

/** A box active during some ticks of a move, relative to the actor's feet center, x toward its facing. */
export interface HitboxDef {
  from: number;
  to: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MoveDef {
  id: string;
  /** Total length (ticks). */
  frames: number;
  hitboxes: HitboxDef[];
  /** Skill multiplier of ATK. */
  power: number;
  knockbackX: number;
  knockbackY: number;
  /** Freeze of attacker and target on hit (ticks). */
  hitstop: number;
  /** Stun of a flinching target (ticks). */
  hitstun: number;
  poiseDamage: number;
  /** From this tick the next move of the combo (or a dash) may cancel this one. */
  cancelFrom: number;
  /** Next move of the combo ('' = end). */
  next: string;
  /** Forward speed during the first `lungeFrames` ticks. */
  lunge: number;
  lungeFrames: number;
  /** Element the hits apply ('' / absent = physical). See ReactionsDef. */
  element?: string;
  /** Energy the attacker's party gains per target hit (absent = rules.energyPerHit). */
  energy?: number;
  /** Invulnerable for the first N ticks of the move (skills, intros). */
  iframes?: number;
  /** Projectiles released during the move. */
  spawns?: SpawnDef[];
  /** Instant forward teleport at a frame (stops at walls). */
  blink?: BlinkDef;
  /** The actor ignores gravity and keeps still in the air while the move lasts (aerial skills). */
  hover?: boolean;
}

/** A projectile released on frame `frame` of a move, at (x, y) from the feet center (x toward the facing). */
export interface SpawnDef {
  frame: number;
  projectile: string;
  x: number;
  y: number;
  /** Several projectiles fanned `spread` degrees apart around the projectile's own angle. */
  count?: number;
  spread?: number;
}

export interface BlinkDef {
  frame: number;
  /** Tiles forward. */
  distance: number;
}

/**
 * Something released by a move: an arrow, a thrown knife, a wind blade, an area that hits for a while (quakes,
 * vortices, outros). Hits like a move whose hitbox is the projectile's box, with its owner's stats.
 */
export interface ProjectileDef {
  kind: 'projectile';
  id: string;
  /** Box (tiles), centered on the projectile. */
  w: number;
  h: number;
  /** Speed along the shooter's facing (tiles / s) and upward. */
  speed: number;
  vy: number;
  /** Launch angle (degrees above the facing direction); fans add their spread to it. */
  angle: number;
  gravity: number;
  /** Ticks before it vanishes. */
  lifetime: number;
  /** Keeps flying after hitting (else it disappears on its first hit). */
  pierce: boolean;
  /** Ticks between two hits on the same target (0 = once per target). */
  hitInterval: number;
  /** Vanishes on touching solid ground / walls. */
  stopOnWall: boolean;
  /** Pull toward its center (tiles / s) on enemies within `pullRadius` (vortices). */
  pull: number;
  pullRadius: number;
  /** Stays where its owner is (moves with it): auras around the character. */
  follow: boolean;
  /** The hit, as a move (frames / hitboxes / cancelFrom / next are ignored). */
  hit: MoveDef;
}

/**
 * Elemental reactions (Docs/GameDesign.md §3.3): an element hitting a target marked by another element's aura.
 * `a` = the aura, `b` = the incoming element, or the reverse; '*' = any reactive element.
 */
export interface ReactionDef {
  id: string;
  name: string;
  a: string;
  b: string;
  /** Damage multiplier of the triggering hit. */
  multiplier: number;
  /** Extra hit on every enemy around the target (0 = none): radius (tiles), power (× ATK), knockback. */
  radius: number;
  aoePower: number;
  knockback: number;
  /** Swirl: spreads the aura on the target to the enemies in `radius`. */
  spread: boolean;
  /** Conduct: hits enemies in `radius` marked by the same aura. */
  chain: boolean;
  /** Defense lowered by this fraction for `debuffTicks`. */
  shred: number;
  /** Extra crit damage taken during `debuffTicks`. */
  critTaken: number;
  /** Can't walk for this many ticks. */
  rootTicks: number;
  debuffTicks: number;
  /** Poise damage multiplier of the triggering hit. */
  poiseMultiplier: number;
}

export interface ReactionsDef {
  kind: 'reactions';
  id: string;
  /** Elements that leave an aura and react (Stone and Gale don't leave one). */
  auraElements: string[];
  /** Ticks an aura lasts. */
  auraTicks: number;
  reactions: ReactionDef[];
}

export interface CharacterDef {
  kind: 'character';
  id: string;
  name: string;
  element: string;
  body: BodyDef;
  stats: StatsDef;
  movement: MovementDef;
  moves: MoveDef[];
  /** First move of the ground combo / the air attack. */
  groundCombo: string;
  airAttack: string;
  /** Invulnerability after being hit (ticks). */
  hurtIframes: number;
  /** Ticks from death to respawn. */
  respawnDelay: number;
  /** Elemental skill: move id and cooldown (ticks). */
  skill: string;
  skillCooldown: number;
  /** Ultimate: move id and the energy it needs (energy fills from hits). */
  ultimate: string;
  energyCost: number;
  /** Move played when the character comes in with a full Resonance bar ('' = none). */
  intro: string;
  /** Projectile left behind when the character leaves with a full Resonance bar ('' = none). */
  outro: string;
}

export interface AiDef {
  type: string;
  aggroRange: number;
  attackRange: number;
  /** Ticks between attacks. */
  attackCooldown: number;
  /** Ticks between hops (slime). */
  hopInterval: number;
  hopSpeedX: number;
  hopSpeedY: number;
  /** Half width of the patrol around the spawn point (skeleton). */
  patrolRange: number;
  /** Move used to attack ('' = contact damage only). */
  attackMove: string;
}

export interface EnemyDef {
  kind: 'enemy';
  id: string;
  name: string;
  body: BodyDef;
  stats: StatsDef;
  moveSpeed: number;
  gravity: number;
  maxFallSpeed: number;
  /** Power of touching the enemy (0 = harmless). */
  contactPower: number;
  contactKnockbackX: number;
  contactKnockbackY: number;
  ai: AiDef;
  moves: MoveDef[];
  /** Ticks the corpse stays before it is removed. */
  corpseTicks: number;
  /** Element the enemy always carries as an aura ('' = none): reactions trigger on it without consuming it. */
  aura?: string;
  /** A boss: its health bar shows on the HUD, it can't be pulled / rooted, it isn't knocked back by flinches. */
  boss?: boolean;
  /** Boss phases (ai type 'boss'), in order: the next one starts once the health ratio drops to its `hpBelow`. */
  phases?: PhaseDef[];
}

/** One phase of a boss: its aura, pace and the attacks it picks from. */
export interface PhaseDef {
  /** Health ratio at which the phase starts (the first phase: 1). */
  hpBelow: number;
  /** Innate aura during the phase ('' = none). */
  aura: string;
  /** Walk speed toward its target. */
  moveSpeed: number;
  /** Ticks between two attacks. */
  attackCooldown: number;
  /** Move played when the phase starts ('' = none): the boss is invulnerable while it plays. */
  enterMove: string;
  attacks: BossAttackDef[];
}

/** An attack a boss may pick when its target's distance is within [minRange, maxRange] (weighted random). */
export interface BossAttackDef {
  move: string;
  minRange: number;
  maxRange: number;
  weight: number;
}

/** Where an exit of a room leads: the exit with the same digit in another room. */
export interface ExitDef {
  room: string;
  exit: string;
}

/**
 * One room of the world (metroidvania-style: rooms connected by exits on their borders), as text rows, top row
 * first. Fixed grammar:
 *   '#' ground   '=' one-way platform   '^' spikes   '.' or ' ' empty
 *   'P' new-game start   'R' rest shrine (heal + respawn point)   'G' goal (completes the region)
 *   '1'..'9' exit cells (on the border; `exits` says where each leads)
 *   lowercase letters: enemies, mapped by `spawns` to enemy ids
 */
export interface RoomDef {
  kind: 'room';
  id: string;
  name: string;
  /** Region the room belongs to (map, music, art). */
  region: string;
  /** Presentation key of the tile art (Game/ maps it to sprites). */
  tileset: string;
  rows: string[];
  spawns: Record<string, string>;
  exits: Record<string, ExitDef>;
  /** Hand-placed decoration; presentation only (the Sim ignores it, Game/ maps `key` to art). */
  props?: PropDef[];
}

/**
 * A decoration standing on the bottom of the cell (`col`, `row`) of the room's text rows (row 0 = top line):
 * usually the empty cell right above the ground. `dx` shifts it sideways (cells), `flip` mirrors it.
 */
export interface PropDef {
  key: string;
  col: number;
  row: number;
  dx?: number;
  flip?: boolean;
}

/** Global rules of the Sim (one file). */
export interface RulesDef {
  kind: 'rules';
  id: string;
  /** Room and party (character ids, first = on the field) of a new game. */
  startRoom: string;
  startParty: string[];
  /** Ticks between two switches. */
  switchCooldown: number;
  /** Ticks after the field character dies before the next one comes in. */
  deathSwitchDelay: number;
  /** Share of the energy gained by the field character that goes to the others. */
  benchEnergyShare: number;
  energyPerHit: number;
  /** Resonance bar: full value, gain per hit landed. A switch at full plays the outro / intro. */
  resonanceMax: number;
  resonancePerHit: number;
  /** A dash whose i-frames start at most this many ticks before an attack would hit = perfect dodge → Focus. */
  perfectDodgeWindow: number;
  focusTicks: number;
  /** Damage bonus during Focus (0.3 = +30 %). */
  focusDamageBonus: number;
  /** Poise broken: stun (ticks) and damage taken multiplier while it lasts. */
  breakTicks: number;
  breakDamageBonus: number;
  /** Below this y an actor is out of the level. */
  killPlaneY: number;
  /** Fraction of max HP lost by falling out / touching spikes. */
  hazardDamage: number;
  /** Ticks of attack input buffering (pressed slightly early still chains). */
  attackBuffer: number;
}
