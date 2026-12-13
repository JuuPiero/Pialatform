/** What a cell is made of, for collisions. Visual variants (edges, corners) are chosen by the presentation. */
export const CELL_EMPTY = 0;
export const CELL_SOLID = 1;
/** One-way platform: solid only from above, can be dropped through. */
export const CELL_PLATFORM = 2;
/** Spikes: not solid, hurts on touch. */
export const CELL_HAZARD = 3;

/**
 * The collision grid of a level. Cell (cx, cy) covers world [cx, cx + 1) × [cy, cy + 1), y up, (0, 0) = bottom-left.
 * Outside the grid: solid to the left / right (level walls), empty above and below (falling out is handled by the
 * kill plane).
 */
export class TileGrid {
  readonly cells: Uint8Array;

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.cells = new Uint8Array(width * height);
  }

  get(cx: number, cy: number): number {
    if (cx < 0 || cx >= this.width) return CELL_SOLID;
    if (cy < 0 || cy >= this.height) return CELL_EMPTY;
    return this.cells[cy * this.width + cx];
  }

  set(cx: number, cy: number, v: number): void {
    if (cx >= 0 && cx < this.width && cy >= 0 && cy < this.height) this.cells[cy * this.width + cx] = v;
  }

  isSolid(cx: number, cy: number): boolean {
    return this.get(cx, cy) === CELL_SOLID;
  }

  /** True if any solid cell overlaps the box (edges touching don't count). */
  boxHitsSolid(x0: number, y0: number, x1: number, y1: number): boolean {
    const cx0 = Math.floor(x0 + EPS), cx1 = Math.floor(x1 - EPS);
    const cy0 = Math.floor(y0 + EPS), cy1 = Math.floor(y1 - EPS);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) if (this.isSolid(cx, cy)) return true;
    return false;
  }

  /** True if any cell of the given kind overlaps the box. */
  boxTouches(kind: number, x0: number, y0: number, x1: number, y1: number): boolean {
    const cx0 = Math.floor(x0 + EPS), cx1 = Math.floor(x1 - EPS);
    const cy0 = Math.floor(y0 + EPS), cy1 = Math.floor(y1 - EPS);
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) if (this.get(cx, cy) === kind) return true;
    return false;
  }
}

/** Skin used so that boxes resting exactly on a cell edge don't count as overlapping it. */
export const EPS = 1e-4;
