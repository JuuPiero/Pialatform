import type { ByteReader, ByteWriter } from '../net/codec';
import { CELL_PLATFORM, EPS, isSolidCell, type TileGrid } from './TileGrid';

/** Contact tolerance: a box edge this close to a cell edge touches it. */
const TOUCH = 2e-3;
/** Largest move per collision substep (well under one cell, so no tunneling). */
const MAX_STEP = 0.4;

/**
 * A kinematic box moved against the tile grid. Position = feet center (x, y), so `y` is the bottom edge.
 * Moves resolve X then Y per substep; contacts are recomputed after every move.
 */
export class Body {
  x = 0;
  y = 0;
  w = 1;
  h = 1;
  vx = 0;
  vy = 0;
  /** Standing on a solid cell or a one-way platform. */
  grounded = false;
  /** Standing on a one-way platform (can drop through). */
  onPlatform = false;
  /** Wall touched on the left (-1) / right (1), 0 = none. */
  wallDir = 0;
  hitCeiling = false;
  /** Ticks during which one-way platforms are ignored (dropping through). */
  dropThrough = 0;

  /** Writes the whole mutable state (network snapshots: exact doubles). */
  netWrite(o: ByteWriter): void {
    o.f64(this.x);
    o.f64(this.y);
    o.f64(this.w);
    o.f64(this.h);
    o.f64(this.vx);
    o.f64(this.vy);
    o.u8((this.grounded ? 1 : 0) | (this.onPlatform ? 2 : 0) | (this.hitCeiling ? 4 : 0));
    o.f64(this.wallDir);
    o.f64(this.dropThrough);
  }

  netRead(i: ByteReader): void {
    this.x = i.f64();
    this.y = i.f64();
    this.w = i.f64();
    this.h = i.f64();
    this.vx = i.f64();
    this.vy = i.f64();
    const b = i.u8();
    this.grounded = (b & 1) !== 0;
    this.onPlatform = (b & 2) !== 0;
    this.hitCeiling = (b & 4) !== 0;
    this.wallDir = i.f64();
    this.dropThrough = i.f64();
  }

  get left(): number {
    return this.x - this.w * 0.5;
  }

  get right(): number {
    return this.x + this.w * 0.5;
  }

  get top(): number {
    return this.y + this.h;
  }

  /** Moves by velocity × dt against the grid: stops on walls / floors / ceilings and zeroes that velocity. */
  sweep(grid: TileGrid, dt: number): void {
    const dx = this.vx * dt, dy = this.vy * dt;
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / MAX_STEP));
    this.hitCeiling = false;
    for (let i = 0; i < n; i++) {
      this.moveX(grid, dx / n);
      this.moveY(grid, dy / n);
    }
    if (this.dropThrough > 0) this.dropThrough--;
    this.updateContacts(grid);
  }

  /** Recomputes grounded / onPlatform / wallDir from the current position. */
  updateContacts(grid: TileGrid): void {
    const cx0 = Math.floor(this.left + EPS), cx1 = Math.floor(this.right - EPS);
    this.grounded = false;
    this.onPlatform = false;
    const ry = Math.round(this.y);
    if (Math.abs(this.y - ry) < TOUCH && this.vy <= 0) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = grid.get(cx, ry - 1);
        if (isSolidCell(c)) this.grounded = true;
        else if (c === CELL_PLATFORM && this.dropThrough === 0) {
          this.grounded = true;
          this.onPlatform = true;
        }
      }
      if (this.grounded) this.y = ry;
    }
    this.wallDir = this.touchesWall(grid, 1) ? 1 : this.touchesWall(grid, -1) ? -1 : 0;
  }

  /** True if the side `dir` (-1 left, 1 right) is flush against a solid cell. */
  touchesWall(grid: TileGrid, dir: number): boolean {
    const edge = dir > 0 ? this.right : this.left;
    const re = Math.round(edge);
    if (Math.abs(edge - re) >= TOUCH) return false;
    const col = dir > 0 ? re : re - 1;
    const cy0 = Math.floor(this.y + EPS), cy1 = Math.floor(this.top - EPS);
    for (let cy = cy0; cy <= cy1; cy++) if (grid.isSolid(col, cy)) return true;
    return false;
  }

  /** True if a box of this size at (x, y) would overlap a solid cell. */
  fitsAt(grid: TileGrid, x: number, y: number): boolean {
    const hw = this.w * 0.5;
    return !grid.boxHitsSolid(x - hw, y, x + hw, y + this.h);
  }

  private moveX(grid: TileGrid, d: number): void {
    if (d === 0) return;
    const cy0 = Math.floor(this.y + EPS), cy1 = Math.floor(this.top - EPS);
    if (d > 0) {
      const col = Math.floor(this.right + d - EPS);
      for (let cy = cy0; cy <= cy1; cy++) {
        if (grid.isSolid(col, cy)) {
          this.x = col - this.w * 0.5;
          this.vx = 0;
          return;
        }
      }
    } else {
      const col = Math.floor(this.left + d + EPS);
      for (let cy = cy0; cy <= cy1; cy++) {
        if (grid.isSolid(col, cy)) {
          this.x = col + 1 + this.w * 0.5;
          this.vx = 0;
          return;
        }
      }
    }
    this.x += d;
  }

  private moveY(grid: TileGrid, d: number): void {
    if (d === 0) return;
    const cx0 = Math.floor(this.left + EPS), cx1 = Math.floor(this.right - EPS);
    if (d < 0) {
      const row = Math.floor(this.y + d + EPS);
      // one-way platforms stop the box only when it was above their top before this move
      const above = this.y >= row + 1 - TOUCH;
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = grid.get(cx, row);
        if (isSolidCell(c) || (c === CELL_PLATFORM && above && this.dropThrough === 0)) {
          this.y = row + 1;
          this.vy = 0;
          return;
        }
      }
    } else {
      const row = Math.floor(this.top + d - EPS);
      for (let cx = cx0; cx <= cx1; cx++) {
        if (grid.isSolid(cx, row)) {
          this.y = row - this.h;
          this.vy = 0;
          this.hitCeiling = true;
          return;
        }
      }
    }
    this.y += d;
  }
}
