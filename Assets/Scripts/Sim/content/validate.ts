/**
 * Load-time checks of content JSON against example shapes: every key of the shape must exist in the value with the
 * same JSON type (arrays: each element checked against the shape's first element). Extra keys are allowed (newer
 * content on older clients). Runs once per file at load, never per tick.
 */

const MOVE_SHAPE = {
  id: '',
  frames: 0,
  hitboxes: [{ from: 0, to: 0, x: 0, y: 0, w: 0, h: 0 }],
  power: 0,
  knockbackX: 0,
  knockbackY: 0,
  hitstop: 0,
  hitstun: 0,
  poiseDamage: 0,
  cancelFrom: 0,
  next: '',
  lunge: 0,
  lungeFrames: 0,
};
const STATS_SHAPE = { level: 0, hp: 0, atk: 0, def: 0, critRate: 0, critDmg: 0, poise: 0 };
const BODY_SHAPE = { w: 0, h: 0 };

const ITEM_COUNT_SHAPE = { item: '', count: 0 };
const CONDITION_SHAPE = { type: '' };
const ACTION_SHAPE = { type: '' };

export const SHAPES: Record<string, unknown> = {
  item: { kind: '', id: '', name: '', category: '', rarity: 0, description: '', icon: '', value: 0 },
  loot: { kind: '', id: '', gold: [0], rolls: [{ item: '', chance: 0, min: 0, max: 0 }] },
  progression: {
    kind: '',
    id: '',
    maxLevel: 0,
    expBase: 0,
    expGrowth: 0,
    statPerLevel: 0,
    statPerAscension: 0,
    ascensions: [{ level: 0, gold: 0, items: [ITEM_COUNT_SHAPE] }],
  },
  npc: { kind: '', id: '', name: '', art: '', dialogues: [{ if: [CONDITION_SHAPE], dialogue: '' }] },
  chest: { kind: '', id: '', art: '', if: [CONDITION_SHAPE], actions: [ACTION_SHAPE] },
  dialogue: { kind: '', id: '', speaker: '', nodes: [{ id: '', text: '', next: '' }] },
  quest: {
    kind: '',
    id: '',
    name: '',
    category: '',
    description: '',
    steps: [{ text: '', objective: { type: '', targets: [''], count: 0 } }],
    rewards: [ACTION_SHAPE],
    next: '',
  },
  shop: { kind: '', id: '', name: '', stock: [{ item: '', price: 0 }] },
  region: { kind: '', id: '', name: '', music: '', ambience: '' },
  waypoint: { kind: '', id: '', name: '', art: '' },
  lever: { kind: '', id: '', art: '', var: '', once: false },
  pickup: { kind: '', id: '', art: '', actions: [ACTION_SHAPE], respawn: 0 },
  character: {
    kind: '',
    id: '',
    name: '',
    element: '',
    body: BODY_SHAPE,
    stats: STATS_SHAPE,
    movement: {
      runSpeed: 0,
      groundAccel: 0,
      airAccel: 0,
      jumpHeight: 0,
      timeToApex: 0,
      fallGravityScale: 0,
      jumpCutGravityScale: 0,
      maxFallSpeed: 0,
      coyoteTime: 0,
      jumpBuffer: 0,
      airJumps: 0,
      dashSpeed: 0,
      dashTime: 0,
      dashCooldown: 0,
      airDashes: 0,
      wallSlideSpeed: 0,
      wallJumpSpeedX: 0,
      wallJumpLock: 0,
      ledgeClimbTime: 0,
    },
    moves: [MOVE_SHAPE],
    groundCombo: '',
    airAttack: '',
    hurtIframes: 0,
    respawnDelay: 0,
    skill: '',
    skillCooldown: 0,
    ultimate: '',
    energyCost: 0,
    intro: '',
    outro: '',
    weaponType: '',
    startWeapon: '',
  },
  enemy: {
    kind: '',
    id: '',
    name: '',
    body: BODY_SHAPE,
    stats: STATS_SHAPE,
    moveSpeed: 0,
    gravity: 0,
    maxFallSpeed: 0,
    contactPower: 0,
    contactKnockbackX: 0,
    contactKnockbackY: 0,
    ai: {
      type: '',
      aggroRange: 0,
      attackRange: 0,
      attackCooldown: 0,
      hopInterval: 0,
      hopSpeedX: 0,
      hopSpeedY: 0,
      patrolRange: 0,
      attackMove: '',
    },
    moves: [MOVE_SHAPE],
    corpseTicks: 0,
  },
  room: { kind: '', id: '', name: '', region: '', tileset: '', rows: [''], spawns: {}, exits: {} },
  rules: {
    kind: '',
    id: '',
    startRoom: '',
    startParty: [''],
    startItems: [ITEM_COUNT_SHAPE],
    startGold: 0,
    startQuest: '',
    interactRange: 0,
    killPlaneY: 0,
    hazardDamage: 0,
    attackBuffer: 0,
    waterGravity: 0,
    waterSpeed: 0,
    waterMaxFall: 0,
    waterStroke: 0,
    waterExitJump: 0,
    climbSpeed: 0,
    cratePushTicks: 0,
    crateFallTicks: 0,
    seedItem: '',
    seedHpBonus: 0,
    switchCooldown: 0,
    deathSwitchDelay: 0,
    benchEnergyShare: 0,
    energyPerHit: 0,
    resonanceMax: 0,
    resonancePerHit: 0,
    perfectDodgeWindow: 0,
    focusTicks: 0,
    focusDamageBonus: 0,
    breakTicks: 0,
    breakDamageBonus: 0,
  },
  projectile: {
    kind: '',
    id: '',
    w: 0,
    h: 0,
    speed: 0,
    vy: 0,
    angle: 0,
    gravity: 0,
    lifetime: 0,
    pierce: false,
    hitInterval: 0,
    stopOnWall: false,
    pull: 0,
    pullRadius: 0,
    follow: false,
    hit: MOVE_SHAPE,
  },
  reactions: {
    kind: '',
    id: '',
    auraElements: [''],
    auraTicks: 0,
    reactions: [
      {
        id: '',
        name: '',
        a: '',
        b: '',
        multiplier: 0,
        radius: 0,
        aoePower: 0,
        knockback: 0,
        spread: false,
        chain: false,
        shred: 0,
        critTaken: 0,
        rootTicks: 0,
        debuffTicks: 0,
        poiseMultiplier: 0,
      },
    ],
  },
};

function typeOf(v: unknown): string {
  return v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;
}

/** Appends "path: problem" lines to `errors` for every mismatch between `value` and `shape`. */
export function checkShape(value: unknown, shape: unknown, path: string, errors: string[]): void {
  const want = typeOf(shape);
  const got = typeOf(value);
  if (want !== got) {
    errors.push(`${path}: expected ${want}, got ${got}`);
    return;
  }
  if (want === 'array') {
    const item = (shape as unknown[])[0];
    if (item === undefined) return;
    (value as unknown[]).forEach((v, i) => checkShape(v, item, `${path}[${i}]`, errors));
  } else if (want === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of Object.keys(shape as object)) {
      if (!(key in obj)) errors.push(`${path}.${key}: missing`);
      else checkShape(obj[key], (shape as Record<string, unknown>)[key], `${path}.${key}`, errors);
    }
  }
}
