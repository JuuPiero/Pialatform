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
  /** Room and character of a new game. */
  startRoom: string;
  startCharacter: string;
  /** Below this y an actor is out of the level. */
  killPlaneY: number;
  /** Fraction of max HP lost by falling out / touching spikes. */
  hazardDamage: number;
  /** Ticks of attack input buffering (pressed slightly early still chains). */
  attackBuffer: number;
}
