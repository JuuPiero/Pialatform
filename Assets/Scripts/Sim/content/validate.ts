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

export const SHAPES: Record<string, unknown> = {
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
  rules: { kind: '', id: '', startRoom: '', startCharacter: '', killPlaneY: 0, hazardDamage: 0, attackBuffer: 0 },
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
