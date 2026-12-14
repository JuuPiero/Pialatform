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

/**
 * Fantasy Swamp Forest (16 px cells, names Swamp_<col>_<row>): the rounded earth block at columns 4..10, rows 1..6
 * of the sheet (orange-lipped top), the log bridge of row 10 for one-way platforms.
 */
class SwampRules implements TilesetRules {
  spriteFor(grid: TileGrid, cx: number, cy: number): string | null {
    const c = grid.get(cx, cy);
    if (c === CELL_PLATFORM) {
      const l = grid.get(cx - 1, cy) === CELL_PLATFORM, r = grid.get(cx + 1, cy) === CELL_PLATFORM;
      return s(l && r ? 6 + ((cx + cy) % 3) : l ? 9 : r ? 5 : 7, 10);
    }
    if (c !== CELL_SOLID) return null;
    const solid = (dx: number, dy: number): boolean => grid.get(cx + dx, cy + dy) === CELL_SOLID;
    const up = solid(0, 1) || cy === grid.height - 1;
    const left = solid(-1, 0) || cx === 0, right = solid(1, 0) || cx === grid.width - 1;
    const down = solid(0, -1) || cy === 0;
    const alt = (cx * 7 + cy * 3) & 1;
    if (!up) {
      if (!left) return s(4, 2);
      if (!right) return s(10, 2);
      return s(7 + alt, 1);
    }
    if (!left) return down ? s(4, 3 + alt) : s(4, 6);
    if (!right) return down ? s(10, 3 + alt) : s(10, 6);
    if (!down) return s(5 + alt * 4, 6);
    return s(alt ? 9 : 5, 4);
  }
}

function s(col: number, row: number): string {
  return `Swamp_${col}_${row}`;
}

/**
 * Legacy Dungeon (16 px cells, names Bastion_<col>_<row>; Tools~/import-bastion.mjs): stone slabs (4..6, 12) on top
 * of walls, grey stone columns on their sides (1 / 5, 2..3), red brick inside (13..14, 6..7), the stone ledge on
 * wooden braces of row 14 (moved up to the top of its cells by the import) for one-way platforms.
 */
class BastionRules implements TilesetRules {
  spriteFor(grid: TileGrid, cx: number, cy: number): string | null {
    const c = grid.get(cx, cy);
    if (c === CELL_PLATFORM) {
      const l = grid.get(cx - 1, cy) === CELL_PLATFORM, r = grid.get(cx + 1, cy) === CELL_PLATFORM;
      return b(l && r ? 8 + ((cx + cy) & 1) : l ? 10 : r ? 7 : 8, 14);
    }
    if (c !== CELL_SOLID) return null;
    const solid = (dx: number, dy: number): boolean => grid.get(cx + dx, cy + dy) === CELL_SOLID;
    const up = solid(0, 1) || cy === grid.height - 1;
    const left = solid(-1, 0) || cx === 0, right = solid(1, 0) || cx === grid.width - 1;
    const down = solid(0, -1) || cy === 0;
    const alt = (cx * 7 + cy * 3) & 1;
    if (!up) return b(!left ? 4 : !right ? 6 : 5, 12);
    if (!left) return b(1, 2 + alt);
    if (!right) return b(5, 2 + alt);
    if (!down) return b(3, 4);
    return b(13 + alt, (cx + cy * 5) % 3 === 0 ? 7 : 6);
  }
}

function b(col: number, row: number): string {
  return `Bastion_${col}_${row}`;
}

const RULES: Record<string, TilesetRules> = { oakwood: new OakWoodsRules(), swamp: new SwampRules(), bastion: new BastionRules() };

export function tilesetRules(key: string): TilesetRules {
  const r = RULES[key];
  if (!r) throw new Error(`No tileset rules for '${key}'`);
  return r;
}
