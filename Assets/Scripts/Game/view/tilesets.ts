import { CELL_PLATFORM, CELL_SOLID, type TileGrid } from '../../Sim/world/TileGrid';

/**
 * Auto-tiling of a tileset: which sprite (by name in the tileset texture) draws a cell, from its neighbours.
 * The Sim only knows "solid / platform"; edges, corners and variations are purely visual and live here.
 */
export interface TilesetRules {
  /** Sprite name for a solid / platform cell, or null to draw nothing. */
  spriteFor(grid: TileGrid, cx: number, cy: number): string | null;
}

/** Oak Woods (24 px cells, names OakWoods_<col>_<row>, row from the top of the image). */
class OakWoodsRules implements TilesetRules {
  spriteFor(grid: TileGrid, cx: number, cy: number): string | null {
    const c = grid.get(cx, cy);
    if (c === CELL_PLATFORM) {
      const l = grid.get(cx - 1, cy) === CELL_PLATFORM, r = grid.get(cx + 1, cy) === CELL_PLATFORM;
      return t(l && r ? 6 : l ? 7 : r ? 5 : 6, 9);
    }
    if (c !== CELL_SOLID) return null;
    const solid = (dx: number, dy: number): boolean => grid.get(cx + dx, cy + dy) === CELL_SOLID;
    // cells outside the room count as solid sideways (TileGrid) but walls look better closed: treat the room border
    // as continuing rock
    const up = solid(0, 1) || cy === grid.height - 1;
    const left = solid(-1, 0), right = solid(1, 0);
    const down = solid(0, -1) || cy === 0;
    const alt = (cx + cy) & 1;
    if (!up) {
      if (!left && !right) return t(0, 0);
      if (!left) return t(0, 0);
      if (!right) return t(3, 0);
      return t(1 + alt, 0);
    }
    if (!left) return down ? t(0, 1) : t(0, 3);
    if (!right) return down ? t(3, 1) : t(3, 3);
    if (!down) return t(1 + alt, 3);
    // plain earth: (1, 12) / (2, 12) are pieces of a bigger rock block (stones at their corners), not a fill tile
    return t(1, 1);
  }
}

function t(col: number, row: number): string {
  return `OakWoods_${col}_${row}`;
}

const RULES: Record<string, TilesetRules> = { oakwood: new OakWoodsRules() };

export function tilesetRules(key: string): TilesetRules {
  const r = RULES[key];
  if (!r) throw new Error(`No tileset rules for '${key}'`);
  return r;
}
