/** Fixed simulation step (seconds). Every system of the Sim advances by exactly this much per tick. */
export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Moves `v` toward `target` by at most `delta`. */
export function approach(v: number, target: number, delta: number): number {
  if (v < target) return v + delta < target ? v + delta : target;
  return v - delta > target ? v - delta : target;
}

export function sign(v: number): number {
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

/** Seconds → whole ticks (rounded). */
export function ticks(seconds: number): number {
  return Math.round(seconds * SIM_HZ);
}

/** Axis-aligned box, `x` / `y` = minimum corner. */
export class Box {
  constructor(public x = 0, public y = 0, public w = 0, public h = 0) {}

  set(x: number, y: number, w: number, h: number): this {
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = h;
    return this;
  }

  overlaps(o: Box): boolean {
    return this.x < o.x + o.w && o.x < this.x + this.w && this.y < o.y + o.h && o.y < this.y + this.h;
  }

  get cx(): number {
    return this.x + this.w * 0.5;
  }

  get cy(): number {
    return this.y + this.h * 0.5;
  }
}
