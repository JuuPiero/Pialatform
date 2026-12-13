import { GameObject, MonoBehaviour, ScriptableObject, Vector3, destroy, field, instantiate, serializable } from '@pia/core';
import { Tile, Tilemap, Vector3Int } from 'com.pia.tilemap';
import type { Room } from '../../Sim/world/Room';
import { CELL_HAZARD } from '../../Sim/world/TileGrid';
import { tilesetRules } from './tilesets';

/** The texture of a tileset key used by rooms (RoomDef.tileset). */
@serializable
export class TilesetBinding {
  key = '';
  @field({ assetType: 'texture' }) texture = '';
}

/**
 * Draws the current room: terrain on the `ground` Tilemap (sprites picked by the tileset's auto-tiling rules),
 * spikes on `hazards`, and props for the markers (rest shrine, goal). Rebuilt on every room change; purely visual —
 * collisions are the Sim's grid.
 */
export class LevelView extends MonoBehaviour {
  @field(Tilemap) ground: Tilemap | null = null;
  @field(Tilemap) hazards: Tilemap | null = null;
  @field({ type: TilesetBinding, array: true }) tilesets: TilesetBinding[] = [];
  @field({ assetType: 'sprite' }) spikes = '';
  @field('gameObject') shrinePrefab: GameObject | null = null;
  @field('gameObject') goalPrefab: GameObject | null = null;

  private readonly _tiles = new Map<string, Tile>();
  private readonly _props: GameObject[] = [];

  /** Replaces whatever is drawn by `room`. */
  build(room: Room): void {
    const ground = this.ground, hazards = this.hazards;
    if (!ground || !hazards) return;
    ground.clearAllTiles();
    hazards.clearAllTiles();
    for (const p of this._props) destroy(p);
    this._props.length = 0;

    const rules = tilesetRules(room.def.tileset);
    const texture = this.tilesets.find((b) => b.key === room.def.tileset)?.texture ?? '';
    const grid = room.grid;
    const cells: Vector3Int[] = [];
    const tiles: Tile[] = [];
    const spikeCells: Vector3Int[] = [];
    const spikeTiles: Tile[] = [];
    for (let cy = 0; cy < grid.height; cy++) {
      for (let cx = 0; cx < grid.width; cx++) {
        if (grid.get(cx, cy) === CELL_HAZARD && this.spikes) {
          spikeCells.push(new Vector3Int(cx, cy, 0));
          spikeTiles.push(this.tile(this.spikes));
          continue;
        }
        const name = rules.spriteFor(grid, cx, cy);
        if (!name || !texture) continue;
        cells.push(new Vector3Int(cx, cy, 0));
        tiles.push(this.tile(`${texture}#${name}`));
      }
    }
    ground.setTiles(cells, tiles);
    hazards.setTiles(spikeCells, spikeTiles);

    if (room.shrine) this.prop(this.shrinePrefab, room.shrine.x, room.shrine.y);
    if (room.goal.w > 0) this.prop(this.goalPrefab, room.goal.x + 0.5, room.goal.y);
  }

  private tile(sprite: string): Tile {
    let t = this._tiles.get(sprite);
    if (!t) {
      t = ScriptableObject.createInstance(Tile);
      t.sprite = sprite;
      this._tiles.set(sprite, t);
    }
    return t;
  }

  private prop(prefab: GameObject | null, x: number, y: number): void {
    if (!prefab) return;
    const go = instantiate(prefab, this.transform);
    go.transform.position = new Vector3(x, y, 0);
    this._props.push(go);
  }
}
