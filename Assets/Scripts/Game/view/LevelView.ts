import { GameObject, Material, MaterialPropertyBlock, MonoBehaviour, ScriptableObject, Sprite, SpriteRenderer, Vector3, destroy, field, instantiate, serializable } from '@pia/core';
import { Tile, Tilemap, Vector3Int } from 'com.pia.tilemap';
import type { World } from '../../Sim/world/World';
import type { Room } from '../../Sim/world/Room';
import { CELL_HAZARD, CELL_VINE, CELL_WATER } from '../../Sim/world/TileGrid';
import { tilesetRules } from './tilesets';

/** The texture of a tileset key used by rooms (RoomDef.tileset). */
@serializable
export class TilesetBinding {
  key = '';
  @field({ assetType: 'texture' }) texture = '';
}

/**
 * Draws the current room: terrain on the `ground` Tilemap (sprites picked by the tileset's auto-tiling rules),
 * spikes on `hazards`, and props for the markers (rest shrine, goal). Water is drawn over the actors on `water`,
 * vines and closed gates on `features`; crates and pressure plates are sprites kept in step with the World by
 * `sync` every frame. Rebuilt on every room change; purely visual — collisions are the Sim's grid.
 */
export class LevelView extends MonoBehaviour {
  @field(Tilemap) ground: Tilemap | null = null;
  @field(Tilemap) hazards: Tilemap | null = null;
  @field({ type: TilesetBinding, array: true }) tilesets: TilesetBinding[] = [];
  @field({ assetType: 'sprite' }) spikes = '';
  @field('gameObject') shrinePrefab: GameObject | null = null;
  @field('gameObject') goalPrefab: GameObject | null = null;
  /** Water (drawn over the actors, see its Tilemap color for the transparency). */
  @field(Tilemap) water: Tilemap | null = null;
  /** Vines and gate bars. */
  @field(Tilemap) features: Tilemap | null = null;
  /** Sheet of the water tiles (Swamp_4_8 surface, Swamp_5_8 body). */
  @field({ assetType: 'texture' }) waterTexture = '';
  /** Sheet of the world props (World_Crate, World_Gate, World_Plate*, World_Vine). */
  @field({ assetType: 'texture' }) worldArt = '';
  /** Material of crates and plates (the lit sprite material of the level). */
  @field(Material) propMaterial: Material | null = null;
  /** Light on the water (Lumera/Water Sheen), one quad per horizontal run of water cells. */
  @field(Material) waterSheen: Material | null = null;
  /** The white quad the sheen draws on (uv = its canvas). */
  @field(Sprite) fxQuad: Sprite | null = null;
  /** Sorting order of the sheen (above the water tilemap). */
  sheenOrder = 16;
  /** How fast crates glide to their cell (1 / s). */
  crateEase = 18;

  private readonly _tiles = new Map<string, Tile>();
  private readonly _props: GameObject[] = [];
  private readonly _crates = new Map<number, SpriteRenderer>();
  private readonly _plates: SpriteRenderer[] = [];
  private readonly _platesDown: boolean[] = [];
  private readonly _gatesOpen: boolean[] = [];
  private readonly _cell = new Vector3Int(0, 0, 0);
  private readonly _pos = new Vector3(0, 0, 0);

  /** Replaces whatever is drawn by `room`. */
  build(room: Room): void {
    const ground = this.ground, hazards = this.hazards;
    if (!ground || !hazards) return;
    ground.clearAllTiles();
    hazards.clearAllTiles();
    this.water?.clearAllTiles();
    this.features?.clearAllTiles();
    for (const p of this._props) destroy(p);
    this._props.length = 0;
    this._crates.clear();
    this._plates.length = 0;
    this._platesDown.length = 0;
    this._gatesOpen.length = 0;

    const rules = tilesetRules(room.def.tileset);
    const texture = this.tilesets.find((b) => b.key === room.def.tileset)?.texture ?? '';
    const grid = room.grid;
    const cells: Vector3Int[] = [];
    const tiles: Tile[] = [];
    const spikeCells: Vector3Int[] = [];
    const spikeTiles: Tile[] = [];
    for (let cy = 0; cy < grid.height; cy++) {
      for (let cx = 0; cx < grid.width; cx++) {
        const cell = grid.get(cx, cy);
        if (cell === CELL_HAZARD && this.spikes) {
          spikeCells.push(new Vector3Int(cx, cy, 0));
          spikeTiles.push(this.tile(this.spikes));
          continue;
        }
        if (cell === CELL_WATER || cell === CELL_VINE) {
          this.drawFeature(room, cx, cy);
          continue;
        }
        const name = rules.spriteFor(grid, cx, cy);
        if (!name || !texture) continue;
        cells.push(new Vector3Int(cx, cy, 0));
        tiles.push(this.tile(`${texture}#${name}`));
      }
    }
    ground.setTiles(cells, tiles);
    this.buildSheen(room);
    hazards.setTiles(spikeCells, spikeTiles);

    if (room.shrine) this.prop(this.shrinePrefab, room.shrine.x, room.shrine.y);
    if (room.goal.w > 0) this.prop(this.goalPrefab, room.goal.x + 0.5, room.goal.y);
    for (const m of room.plates) {
      const sr = this.sprite('Plate', 'World_PlateUp', 1);
      if (sr) {
        sr.transform.position = new Vector3(Math.floor(m.x) + 0.5, m.y, 0);
        this._plates.push(sr);
      }
      this._platesDown.push(false);
    }
  }

  /** Keeps crates, plates and gates in step with the World (call every frame after the Sim advanced). */
  sync(world: World, dt: number): void {
    // crates: one sprite per crate, gliding to its cell (the Sim moves them a whole cell at once)
    const k = Math.min(1, this.crateEase * dt);
    for (const c of world.crates) {
      let sr = this._crates.get(c.id);
      const tx = c.cx + 0.5, ty = c.cy;
      if (!sr) {
        const made = this.sprite('Crate', 'World_Crate', 4);
        if (!made) continue;
        sr = made;
        this._crates.set(c.id, sr);
        this._pos.set(tx, ty, 0);
        sr.transform.position = this._pos;
        continue;
      }
      const p = sr.transform.position;
      if (p.x === tx && p.y === ty) continue;
      let nx = p.x + (tx - p.x) * k, ny = p.y + (ty - p.y) * k;
      if (Math.abs(tx - nx) < 0.01) nx = tx;
      if (Math.abs(ty - ny) < 0.01) ny = ty;
      this._pos.set(nx, ny, 0);
      sr.transform.position = this._pos;
    }
    // plates
    const down = world.platesDown;
    for (let i = 0; i < this._plates.length && i < down.length; i++) {
      if (down[i] === this._platesDown[i]) continue;
      this._platesDown[i] = down[i];
      this._plates[i].sprite = this.worldSprite(down[i] ? 'World_PlateDown' : 'World_PlateUp');
    }
    // gates: bars while closed
    const gates = world.room.gates;
    const features = this.features;
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      if (this._gatesOpen[i] === g.open) continue;
      this._gatesOpen[i] = g.open;
      if (!features || !this.worldArt) continue;
      const tile = g.open ? null : this.tile(`${this.worldArt}#World_Gate`);
      for (let j = 0; j < g.cells.length; j += 2) {
        this._cell.x = g.cells[j];
        this._cell.y = g.cells[j + 1];
        features.setTile(this._cell, tile);
      }
    }
  }

  private drawFeature(room: Room, cx: number, cy: number): void {
    const grid = room.grid;
    const cell = grid.get(cx, cy);
    const pos = new Vector3Int(cx, cy, 0);
    if (cell === CELL_WATER) {
      if (!this.water || !this.waterTexture) return;
      const surface = cy === grid.height - 1 || grid.get(cx, cy + 1) !== CELL_WATER;
      this.water.setTile(pos, this.tile(`${this.waterTexture}#${surface ? 'Swamp_4_8' : 'Swamp_5_8'}`));
    } else if (this.features && this.worldArt) this.features.setTile(pos, this.tile(`${this.worldArt}#World_Vine`));
  }

  /**
   * Covers the water with sheen quads: one per horizontal run of water cells that are all surface (their top edge is
   * the water line) or all below it. The shader works in world space, so runs join without seams.
   */
  private buildSheen(room: Room): void {
    const mat = this.waterSheen, quad = this.fxQuad;
    if (!mat || !quad) return;
    const grid = room.grid;
    const w = grid.width, h = grid.height;
    const water = (x: number, y: number): boolean => y >= 0 && y < h && grid.get(x, y) === CELL_WATER;
    const surface = (x: number, y: number): boolean => !water(x, y + 1);
    for (let cy = 0; cy < h; cy++) {
      let cx = 0;
      while (cx < w) {
        if (!water(cx, cy)) {
          cx++;
          continue;
        }
        const top = surface(cx, cy);
        let end = cx;
        while (end + 1 < w && water(end + 1, cy) && surface(end + 1, cy) === top) end++;
        let depth = 0;
        if (!top) while (water(cx, cy + 1 + depth)) depth++;
        const len = end - cx + 1;
        const go = new GameObject('Sheen');
        go.transform.setParent(this.transform, false);
        go.transform.position = new Vector3(cx + len / 2, cy + 0.5, 0);
        go.transform.localScale = new Vector3(len, 1, 1);
        const sr = go.addComponent(SpriteRenderer);
        sr.sprite = quad;
        sr.sortingOrder = this.sheenOrder;
        sr.sharedMaterials = [mat];
        const block = new MaterialPropertyBlock();
        block.setVector('_Rect', { x: cx, y: cy, z: len, w: 1 });
        block.setFloat('_Depth', depth);
        block.setFloat('_Surface', top ? 1 : 0);
        sr.setPropertyBlock(block);
        this._props.push(go);
        cx = end + 1;
      }
    }
  }

  private worldSprite(name: string): Sprite | null {
    return this.worldArt ? Sprite.fromRef(`${this.worldArt}#${name}`) : null;
  }

  private sprite(name: string, sprite: string, order: number): SpriteRenderer | null {
    const s = this.worldSprite(sprite);
    if (!s) return null;
    const go = new GameObject(name);
    go.transform.setParent(this.transform, false);
    const sr = go.addComponent(SpriteRenderer);
    sr.sprite = s;
    sr.sortingOrder = order;
    if (this.propMaterial) sr.sharedMaterials = [this.propMaterial];
    this._props.push(go);
    return sr;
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
