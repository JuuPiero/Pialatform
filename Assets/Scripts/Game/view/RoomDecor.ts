import { GameObject, Material, MonoBehaviour, Sprite, SpriteRenderer, Vector3, destroy, field, instantiate, serializable } from '@pia/core';
import type { Room } from '../../Sim/world/Room';
import { CELL_EMPTY, CELL_SOLID } from '../../Sim/world/TileGrid';

/** The art of one decoration key: a sprite (drawn with the decor material), or a prefab (lamps with a light...). */
@serializable
export class DecorArt {
  key = '';
  @field(Sprite) sprite: Sprite | null = null;
  @field('gameObject') prefab: GameObject | null = null;
  /** Sorting order of sprite art (ground tiles are 0, enemies 5, the player 10). */
  sortingOrder = 2;
}

/** Keys scattered on the ground of rooms of one tileset, picked per cell by a hash of the room and the cell. */
@serializable
export class DecorScatter {
  tileset = '';
  /** Small tufts (several may share a cell). */
  @field(['string']) tufts: string[] = [];
  @field({ range: [0, 1] }) tuftChance = 0.5;
  /** Bigger pieces (one per cell at most, never two cells in a row). */
  @field(['string']) pieces: string[] = [];
  @field({ range: [0, 1] }) pieceChance = 0.08;
}

/**
 * Decoration of the current room (presentation only): the room's hand-placed props (RoomDef.props) and tufts /
 * rocks scattered on its ground. The scatter is a pure function of the room id and the cells, so a room looks the
 * same every visit and on every client; it keeps clear of the start, the shrine, the goal and the exits.
 */
export class RoomDecor extends MonoBehaviour {
  @field({ type: DecorArt, array: true }) art: DecorArt[] = [];
  @field({ type: DecorScatter, array: true }) scatter: DecorScatter[] = [];
  /** Material of sprite art (Sprite-Lit, so decor takes the room's lights). */
  @field(Material) material: Material | null = null;

  private readonly _objects: GameObject[] = [];
  private readonly _pos = new Vector3();

  build(room: Room): void {
    for (const o of this._objects) destroy(o);
    this._objects.length = 0;
    const h = room.height;
    for (const p of room.def.props ?? []) this.place(p.key, p.col + 0.5 + (p.dx ?? 0), h - 1 - p.row, !!p.flip);
    const sc = this.scatter.find((s) => s.tileset === room.def.tileset);
    if (sc) this.scatterOn(room, sc);
  }

  private scatterOn(room: Room, sc: DecorScatter): void {
    const grid = room.grid;
    const keep = this.keepClear(room);
    let lastPiece = -9;
    for (let cy = 0; cy < grid.height - 1; cy++) {
      for (let cx = 0; cx < grid.width; cx++) {
        // a ground surface: solid cell with an empty one above it
        if (grid.get(cx, cy) !== CELL_SOLID || grid.get(cx, cy + 1) !== CELL_EMPTY) continue;
        if (keep.has(cy * 4096 + cx)) continue;
        const y = cy + 1;
        let r = hash(room.id, cx, cy);
        if (sc.pieces.length && cx - lastPiece > 1 && unit(r) < sc.pieceChance) {
          r = next(r);
          lastPiece = cx;
          this.place(sc.pieces[r % sc.pieces.length], cx + 0.5, y, (r & 256) !== 0);
          continue;
        }
        for (let i = 0; i < 2 && sc.tufts.length; i++) {
          r = next(r);
          if (unit(r) >= sc.tuftChance) continue;
          r = next(r);
          this.place(sc.tufts[r % sc.tufts.length], cx + 0.15 + unit(next(r)) * 0.7, y, (r & 512) !== 0);
        }
      }
    }
  }

  /** Surface cells (cy * 4096 + cx) next to markers the player must read clearly. */
  private keepClear(room: Room): Set<number> {
    const set = new Set<number>();
    const mark = (x: number, y: number, radius: number): void => {
      const cy = Math.round(y) - 1;
      for (let dx = -radius; dx <= radius; dx++) set.add(cy * 4096 + Math.floor(x) + dx);
    };
    if (room.start) mark(room.start.x, room.start.y, 1);
    if (room.shrine) mark(room.shrine.x, room.shrine.y, 2);
    if (room.goal.w > 0) mark(room.goal.x + 0.5, room.goal.y, 2);
    for (const e of room.exits) {
      const a = e.area;
      for (let x = a.x - 1; x <= a.x + a.w; x++) mark(x, a.y, 0);
    }
    return set;
  }

  private place(key: string, x: number, y: number, flip: boolean): void {
    const art = this.art.find((a) => a.key === key);
    if (!art) return;
    let go: GameObject;
    if (art.prefab) go = instantiate(art.prefab, this.transform);
    else {
      if (!art.sprite) return;
      go = new GameObject(`Decor ${key}`);
      go.transform.setParent(this.transform, false);
      const sr = go.addComponent(SpriteRenderer);
      sr.sprite = art.sprite;
      sr.sortingOrder = art.sortingOrder;
      if (this.material) sr.sharedMaterials = [this.material];
      sr.flipX = flip;
    }
    this._pos.set(x, y, 0);
    go.transform.position = this._pos;
    this._objects.push(go);
  }
}

/** FNV-1a of the room id, then the cell: a 32-bit unsigned hash. */
function hash(id: string, cx: number, cy: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  h = Math.imul(h ^ cx, 16777619);
  h = Math.imul(h ^ cy, 16777619);
  return next(h >>> 0);
}

/** xorshift32 step. */
function next(x: number): number {
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  return x >>> 0;
}

const unit = (x: number): number => x / 4294967296;
