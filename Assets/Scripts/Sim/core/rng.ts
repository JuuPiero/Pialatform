/**
 * Seeded random numbers (mulberry32). The Sim never uses Math.random: the same seed and inputs give the same game
 * on every client and on the server.
 */
export class Rng {
  private _s: number;

  constructor(seed: number) {
    this._s = seed | 0;
  }

  /** Raw 32-bit state (save / snapshot). */
  get state(): number {
    return this._s;
  }

  set state(v: number) {
    this._s = v | 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    let t = (this._s = (this._s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform in [min, max). */
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }

  /** Integer in [min, max] (inclusive). */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }
}
