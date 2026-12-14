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
  energy?: number | null;
  /** Invulnerable for the first N ticks of the move (skills, intros). */
  iframes?: number;
  /** Projectiles released during the move. */
  spawns?: SpawnDef[];
  /** Instant forward teleport at a frame (stops at walls). */
  blink?: BlinkDef;
  /** The actor ignores gravity and keeps still in the air while the move lasts (aerial skills). */
  hover?: boolean;
  /** Clip the presentation plays for the move ('' / absent = the move id's last part in PascalCase). */
  clip?: string;
  /** Parry stance: an attack landing during its first `parry` ticks is parried instead (see rules.parry*). */
  parry?: number | null;
  /** Enemy attacks that can't be parried (shown with a red glint): dodge them. */
  unparryable?: boolean;
  /** Breaks a guarding enemy's guard at once (charged attacks). */
  guardBreak?: boolean;
  /** Super armor: the actor doesn't flinch while the move plays (still takes the damage). */
  armor?: boolean;
  /** Execution of a broken (staggered) target: extra damage (rules.finisherBonus), ends the break. */
  finisher?: boolean;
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
  /** Weapons it can hold (WeaponDef.type) and the one it starts with (item id). */
  weaponType: string;
  startWeapon: string;
  /** Combat depth (absent = none): Down + Attack = parry stance; holding Attack = charge, released = `charge`;
   * Attack next to a broken enemy = `finisher`. Move ids. */
  parry?: string;
  charge?: string;
  finisher?: string;
  /** Talent tree (absent = none): nodes bought with talent points (Sim/rpg/talents.ts). */
  talents?: TalentDef[];
}

/**
 * One talent node: `cost` points, unlocked once every `requires` node is (same character). `row` / `col` place it
 * in the tree screen (row 0 = top). Effects add to a TalentMods value (stat names in Sim/rpg/talents.ts TALENT_STATS).
 */
export interface TalentDef {
  id: string;
  name: string;
  description: string;
  cost: number;
  row: number;
  col: number;
  requires?: string[];
  effects: TalentEffectDef[];
}

export interface TalentEffectDef {
  stat: string;
  value: number;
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
  /** 'fighter' brains: the attacks they pick from by distance (like boss phases), and the distance they keep
   * from their target (archers back off below it; 0 = walk in to attackRange). */
  attacks?: BossAttackDef[];
  keepAway?: number | null;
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
  /** Blocks hits from the front while not attacking, hurt or broken (blocked hits only wear its poise down). */
  guard?: boolean;
  /** Experience each party member gets when it dies, and its loot table ('' = none). */
  exp?: number;
  loot?: string;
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
  /** The exit stays closed until these hold; `blocked` is the message shown meanwhile. */
  requires?: ConditionDef[];
  blocked?: string;
}

/**
 * One room of the world (metroidvania-style: rooms connected by exits on their borders), as text rows, top row
 * first. Fixed grammar:
 *   '#' ground   '=' one-way platform   '^' spikes   '.' or ' ' empty
 *   '~' water    '!' vine (climbable)   '_' pressure plate (lies on the floor below it)   '@' pushable crate
 *   'P' new-game start   'R' rest shrine (heal + respawn point)   'G' goal (completes the region)
 *   '1'..'9' exit cells (on the border; `exits` says where each leads)
 *   lowercase letters: enemies, mapped by `spawns` to enemy ids
 *   uppercase letters: `objects` (NPCs, chests, waypoints, levers, pickups)
 *   any key of `gates` (punctuation such as '%' '$' '&'): gate cells, solid while the gate is closed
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
  /** NPCs, chests, waypoints, levers and pickups by uppercase letter (not P / R / G) → their id. */
  objects?: Record<string, string>;
  /** Gates by cell character: closed (solid) until `if` holds; a closed gate can close again. */
  gates?: Record<string, GateDef>;
  /** Where the room sits on its region's map (tiles, bottom-left corner; y up). Rooms without it aren't drawn. */
  map?: number[];
  /** Hand-placed decoration; presentation only (the Sim ignores it, Game/ maps `key` to art). */
  props?: PropDef[];
  /** Tutorial hints shown while a player stands in their columns; presentation only (Game/ui/HintPanel). */
  hints?: HintDef[];
}

/**
 * A tutorial hint: shown once (per device, until a New Game) while the local player is within columns `x[0]..x[1]`.
 * `text` may name inputs as `{Action}` (HINT_ACTIONS): the presentation writes the key / button of the device in use.
 */
export interface HintDef {
  id: string;
  x: number[];
  text: string;
}

/** Input names a hint text may use in braces. */
export const HINT_ACTIONS = ['Move', 'Jump', 'Attack', 'Dash', 'Skill', 'Ultimate', 'Interact', 'Switch', 'Down', 'Up', 'Menu'];

/**
 * A gate of a room. Conditions are the profile ones (see ConditionDef) plus `plates` (every pressure plate of the
 * room is held down by a player or a crate). With several players a gate opens when any party satisfies it.
 */
export interface GateDef {
  if: ConditionDef[];
}

/** A region of the world: name, music, map frame (rooms name it in `region`). */
export interface RegionDef {
  kind: 'region';
  id: string;
  name: string;
  /** Presentation key of the music (Game/ maps it to a clip). */
  music: string;
  /** Presentation key of the ambience loop ('' = none). */
  ambience: string;
}

/** A waypoint (room `objects` letter): touching it attunes it (a respawn point that heals); fast travel targets it. */
export interface WaypointDef {
  kind: 'waypoint';
  id: string;
  name: string;
  art: string;
}

/**
 * A lever (room `objects` letter): interacting toggles the profile variable `var` between 0 and 1 (gates and
 * dialogues read it); `once` = stays at 1 after the first pull.
 */
export interface LeverDef {
  kind: 'lever';
  id: string;
  art: string;
  var: string;
  once: boolean;
}

/**
 * Something picked up by walking over it (room `objects` letter): herbs, ores, Lumen Seeds. Runs `actions`; comes
 * back `respawn` seconds of play later (0 = never: each placement is collected once per profile).
 */
export interface PickupDef {
  kind: 'pickup';
  id: string;
  art: string;
  actions: ActionDef[];
  respawn: number;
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
  /** Inventory and gold of a new game. */
  startItems: ItemCountDef[];
  startGold: number;
  /** Quest started with a new game ('' = none). */
  startQuest: string;
  /** Distance (tiles) at which the player can talk to an NPC / open a chest. */
  interactRange: number;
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
  /** Swimming: gravity and run speed multipliers, slowest sink speed (tiles / s), stroke speed (× jump speed). */
  waterGravity: number;
  waterSpeed: number;
  waterMaxFall: number;
  waterStroke: number;
  /** A stroke with the head out of the water: a hop out of the pool (× jump speed). */
  waterExitJump: number;
  /** Climbing vines (tiles / s). */
  climbSpeed: number;
  /** Ticks a player pushes against a crate before it moves one cell; ticks per cell of a falling crate. */
  cratePushTicks: number;
  crateFallTicks: number;
  /** Item whose count raises every member's max HP by `seedHpBonus` (fraction of their HP) each. */
  seedItem: string;
  seedHpBonus: number;
  // Combat depth: optional (content written before them gets the defaults of CombatRules, Sim/combat/tuning.ts).
  /** A parried attacker: hitstop of both, its stun (ticks), poise damage; the parrier's riposte window (ticks) and its
   * damage bonus (1 = +100 %), energy gained. */
  parryHitstop?: number | null;
  parryStun?: number | null;
  parryPoise?: number | null;
  riposteTicks?: number | null;
  riposteBonus?: number | null;
  parryEnergy?: number | null;
  /** Charging: ticks Attack must be held (counted from its press) before the stance starts, ticks to full charge,
   * walk speed while charging (× run speed). */
  chargeStart?: number | null;
  chargeTicks?: number | null;
  chargeWalk?: number | null;
  /** Finishers: reach (tiles) toward a broken enemy, damage multiplier, energy gained. */
  finisherRange?: number | null;
  finisherBonus?: number | null;
  finisherEnergy?: number | null;
  /** A blocked hit wears the guard's poise down by its poise damage × this (never less than guardMinPoise). */
  guardPoise?: number | null;
  guardMinPoise?: number | null;
}


// ====================================================================== RPG (phase 3)

/**
 * A test on the player's profile (dialogue branches, NPC dialogue choice, locked exits, chest visibility).
 *   questActive id      quest started and not finished      questDone id         quest finished
 *   questStep id value  quest active at step >= value       item id value        owns >= value (default 1)
 *   var id value        variable >= value                   flag id              flag set
 *   gold value          gold >= value                       level value          highest member level >= value
 * `not` inverts the result.
 */
export interface ConditionDef {
  type: string;
  id?: string;
  value?: number | null;
  not?: boolean;
}

/**
 * Something that changes the profile (dialogue nodes, quest steps / rewards, chests).
 *   give id value / take id value     items (value = count, default 1)       gold value      exp value (each member)
 *   setVar id value / addVar id value  setFlag id                             startQuest id   shop id (opens it)
 *   heal                               the whole party back to full health
 */
export interface ActionDef {
  type: string;
  id?: string;
  value?: number | null;
}

/** Restores health when used from the inventory (`heal` = fraction of max HP, plus `healFlat`). */
export interface ConsumableDef {
  heal: number;
  healFlat: number;
  /** Also works on a fallen member (brings it back with the heal). */
  revive: boolean;
}

export interface WeaponDef {
  /** Who can hold it: matches CharacterDef.weaponType. */
  type: string;
  /** ATK added at level 1, and per level after that. */
  atk: number;
  atkPerLevel: number;
  /** Second stat ('' = none): critRate / critDmg (added), atkPct / hpPct / defPct (fractions of the base). */
  substat: string;
  substatValue: number;
}

/**
 * Anything that goes into the inventory. Weapons are separate instances (Profile.weapons, own level), everything
 * else stacks by id.
 */
export interface ItemDef {
  kind: 'item';
  id: string;
  name: string;
  /** weapon / material / consumable / quest */
  category: string;
  /** 1..5 (stars). */
  rarity: number;
  description: string;
  /** Presentation key of the icon (Game/ maps it to a sprite). */
  icon: string;
  /** Gold received when sold (0 = can't be sold). */
  value: number;
  /** Experience given to a character when used as a book (materials). */
  exp?: number;
  consumable?: ConsumableDef;
  weapon?: WeaponDef;
}

export interface LootRollDef {
  item: string;
  /** 0..1 */
  chance: number;
  min: number;
  max: number;
}

/** What an enemy leaves when it dies (credited straight to every party in the world). */
export interface LootDef {
  kind: 'loot';
  id: string;
  gold: number[];
  rolls: LootRollDef[];
}

export interface AscensionDef {
  /** Level cap this ascension lifts (the character must have reached it). */
  level: number;
  gold: number;
  items: ItemCountDef[];
}

export interface ItemCountDef {
  item: string;
  count: number;
}

/** Character levels, experience curve, stat growth and ascensions (one file). */
export interface ProgressionDef {
  kind: 'progression';
  id: string;
  maxLevel: number;
  /** Experience from level L to L + 1 = round(expBase × expGrowth^(L - 1)). */
  expBase: number;
  expGrowth: number;
  /** HP / ATK / DEF multiplier gained per level and per ascension (of the level-1 stats). */
  statPerLevel: number;
  statPerAscension: number;
  ascensions: AscensionDef[];
  /** Talent points (absent = defaults of Sim/rpg/talents.ts): talentStart + floor(level / talentEvery) +
   * ascension × talentPerAscension; resetting a tree costs talentResetGold. */
  talentStart?: number | null;
  talentEvery?: number | null;
  talentPerAscension?: number | null;
  talentResetGold?: number | null;
  /** Weapon upgrades at the forge (absent = weapons can't be upgraded). */
  weaponUpgrade?: WeaponUpgradeDef;
}

/**
 * Weapon levels: the cap is `maxLevel[rarity - 1]` (the last entry for higher rarities); going from level L to L + 1
 * costs round(goldBase × goldGrowth^(L - 1)) gold and the items of the first band with L < upTo.
 */
export interface WeaponUpgradeDef {
  maxLevel: number[];
  goldBase: number;
  goldGrowth: number;
  bands: WeaponUpgradeBandDef[];
}

export interface WeaponUpgradeBandDef {
  upTo: number;
  items: ItemCountDef[];
}

/** A dialogue an NPC opens when its conditions hold (the first matching entry wins). */
export interface NpcDialogueDef {
  if: ConditionDef[];
  dialogue: string;
}

/** Someone the player can talk to (room `objects` letter). */
export interface NpcDef {
  kind: 'npc';
  id: string;
  name: string;
  /** Presentation key of its art. */
  art: string;
  dialogues: NpcDialogueDef[];
  /** Present only while these hold (e.g. a prisoner until recruited); always when absent. */
  if?: ConditionDef[];
}

/** A chest (room `objects` letter): opened once per profile, runs its actions. */
export interface ChestDef {
  kind: 'chest';
  id: string;
  art: string;
  /** Shown only while these hold (e.g. a quest step); always when empty. */
  if: ConditionDef[];
  actions: ActionDef[];
}

export interface DialogueChoiceDef {
  text: string;
  /** Node id to go to ('' = end the dialogue). */
  next: string;
  /** Offered only while these hold. */
  if?: ConditionDef[];
}

export interface DialogueBranchDef {
  if: ConditionDef[];
  next: string;
}

/**
 * One node of a dialogue. With text: a line said by `speaker` (the dialogue's default when ''), then its choices
 * (if any are offered) or `next`. Without text: a silent jump (first matching branch, else `next`). `actions` run
 * when the node is entered.
 */
export interface DialogueNodeDef {
  id: string;
  speaker?: string;
  text: string;
  next: string;
  choices?: DialogueChoiceDef[];
  branches?: DialogueBranchDef[];
  actions?: ActionDef[];
}

export interface DialogueDef {
  kind: 'dialogue';
  id: string;
  speaker: string;
  /** First node: nodes[0]. */
  nodes: DialogueNodeDef[];
}

/**
 * What finishes a quest step.
 *   talk     a dialogue with one of `targets` (NPC ids) ended        kill     `count` enemies of `targets` (enemy ids)
 *   collect  owns `count` of item targets[0]                         enter    entered one of `targets` (room ids)
 *   interact opened / used one of `targets` (chest ids)
 */
export interface ObjectiveDef {
  type: string;
  targets: string[];
  count: number;
}

export interface QuestStepDef {
  /** What the tracker shows. */
  text: string;
  objective: ObjectiveDef;
  onComplete?: ActionDef[];
}

export interface QuestDef {
  kind: 'quest';
  id: string;
  name: string;
  /** main / side */
  category: string;
  description: string;
  steps: QuestStepDef[];
  rewards: ActionDef[];
  /** Quest started when this one is finished ('' = none). */
  next: string;
}

export interface ShopItemDef {
  item: string;
  price: number;
}

export interface ShopDef {
  kind: 'shop';
  id: string;
  name: string;
  stock: ShopItemDef[];
}
