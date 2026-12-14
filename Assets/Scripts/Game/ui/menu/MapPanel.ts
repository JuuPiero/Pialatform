import { Button, Color32, GameObject, MonoBehaviour, RawImage, RectTransform, Texture2D, Time, Vector2, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../../i18n/Loc';
import type { ContentDB } from '../../../Sim/content/ContentDB';
import type { RoomDef } from '../../../Sim/content/types';
import { Command } from '../../../Sim/rpg/Command';
import { waypointFlag } from '../../../Sim/rpg/PartyRpg';
import type { Profile } from '../../../Sim/rpg/Profile';
import { DIM_COLOR, GOLD_COLOR } from '../rpgText';
import { TemplateList, onClick, selectedIn } from '../widgets';
import type { MenuContext, Panel } from './MenuContext';

/** One region's map: its texture (1 pixel per tile) and its size in tiles. */
class RegionMap {
  constructor(
    readonly texture: Texture2D,
    readonly width: number,
    readonly height: number,
    readonly key: string,
  ) {}
}

/**
 * Map tab: the region of the highlighted waypoint (or of the current room) drawn from the rooms' grids — only rooms
 * the profile has visited, the current one tinted — with a marker per attuned waypoint and one for the party. The
 * list holds the attuned waypoints; Submit travels there (Sim command `travel`) and closes the menu.
 */
export class MapPanel extends MonoBehaviour implements Panel {
  @field(RawImage) mapImage: RawImage | null = null;
  /** Size the map is fitted into (canvas pixels). */
  mapArea = new Vector2(640, 300);
  /** An Image under the map image (inactive), copied per waypoint marker. */
  @field('gameObject') markerTemplate: GameObject | null = null;
  @field('gameObject') playerMarker: GameObject | null = null;
  /** A Button with a TextMeshProUGUI child. */
  @field('gameObject') waypointTemplate: GameObject | null = null;
  @field(TextMeshProUGUI) regionText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) infoText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) emptyText: TextMeshProUGUI | null = null;

  /** Called after a travel command (the menu closes). */
  onTravel: (() => void) | null = null;

  private _rows: TemplateList | null = null;
  private _markers: TemplateList | null = null;
  private _ids: string[] = [];
  private _index = 0;
  private _ctx: MenuContext | null = null;
  private _maps = new Map<string, RegionMap>();
  private _shown: RegionMap | null = null;
  private _blink = 0;

  awake(): void {
    if (this.waypointTemplate) this._rows = new TemplateList(this.waypointTemplate);
    if (this.markerTemplate) this._markers = new TemplateList(this.markerTemplate);
  }

  get first(): GameObject | null {
    return this._rows?.items[this._index] ?? null;
  }

  refresh(ctx: MenuContext): void {
    this._ctx = ctx;
    const { content, profile } = ctx;
    // attuned waypoints: the current region's first, then the other regions (file order), each by map position
    const here = regionOf(content, '', ctx.room);
    const regionOrder = [...content.regions.keys()].sort((a, b) => (b === here ? 1 : 0) - (a === here ? 1 : 0));
    this._ids = [...content.waypoints.keys()]
      .filter((id) => profile.hasFlag(waypointFlag(id)))
      .sort((a, b) => {
        const ra = regionOf(content, a), rb = regionOf(content, b);
        return regionOrder.indexOf(ra) - regionOrder.indexOf(rb) || mapX(content, a) - mapX(content, b);
      });
    const rows = this._rows?.show(this._ids.length) ?? [];
    for (let i = 0; i < this._ids.length; i++) {
      const id = this._ids[i];
      const label = rows[i].getComponentInChildren(TextMeshProUGUI);
      const region = content.regions.get(regionOf(content, id));
      if (label) label.text = `${content.waypoint(id).name}  <size=70%><color=${DIM_COLOR}>${region?.name ?? ''}</color></size>`;
      onClick(rows[i].getComponent(Button), () => this.travel(id));
    }
    this.emptyText?.gameObject.setActive(this._ids.length === 0);
    this._index = Math.min(this._index, Math.max(0, this._ids.length - 1));
    this._shown = null;
    this.show();
  }

  update(): void {
    const ctx = this._ctx;
    if (!ctx) return;
    const rows = this._rows?.items;
    const sel = rows ? selectedIn(this.gameObject) : null;
    const i = sel && rows ? rows.indexOf(sel) : -1;
    if (i >= 0 && i !== this._index) {
      this._index = i;
      this.show();
    }
    // the highlighted waypoint and the party blink
    this._blink += Time.unscaledDeltaTime;
    const on = this._blink % 0.8 < 0.55;
    const marker = this._markers?.items[this._index];
    if (marker && marker.activeSelf !== on && this._ids.length) marker.setActive(on);
    if (this.playerMarker && this._shown?.key === regionOf(ctx.content, '', ctx.room)) {
      const pOn = this._blink % 0.5 < 0.35;
      if (this.playerMarker.activeSelf !== pOn) this.playerMarker.setActive(pOn);
    }
  }

  private travel(id: string): void {
    const ctx = this._ctx;
    if (!ctx) return;
    ctx.send(new Command('travel', '', id));
    this.onTravel?.();
  }

  /** Shows the region of the highlighted waypoint (or the current room's) with its markers. */
  private show(): void {
    const ctx = this._ctx;
    if (!ctx) return;
    const { content, profile } = ctx;
    const id = this._ids[this._index] ?? '';
    const region = id ? regionOf(content, id) : regionOf(content, '', ctx.room);
    const map = this.mapOf(content, profile, region, ctx.room);
    this._shown = map;
    const def = content.regions.get(region);
    if (this.regionText) this.regionText.text = def?.name ?? region;
    const image = this.mapImage;
    if (image && map) {
      image.texture = map.texture;
      const s = Math.min(this.mapArea.x / map.width, this.mapArea.y / map.height);
      const rt = image.getComponent(RectTransform);
      if (rt) rt.sizeDelta = new Vector2(map.width * s, map.height * s);
    }
    image?.gameObject.setActive(map !== null);
    // markers: the attuned waypoints of this region
    const marks = this._markers?.show(this._ids.length) ?? [];
    for (let i = 0; i < this._ids.length; i++) {
      const wp = this._ids[i];
      const here = map !== null && regionOf(content, wp) === region;
      marks[i].setActive(here);
      if (!here || !map) continue;
      const place = content.waypointPlace(wp);
      const room = content.rooms.get(place.room)!;
      this.pin(marks[i], map, room, place.x, place.y + 0.5);
    }
    // the party, when the current room is on this map
    const player = this.playerMarker;
    if (player) {
      const room = content.rooms.get(ctx.room);
      const here = map !== null && room !== undefined && room.region === region && room.map !== undefined;
      player.setActive(here);
      if (here && map && room) this.pin(player, map, room, ctx.party.field.x, ctx.party.field.y + 0.9);
    }
    if (this.infoText) {
      if (!id) this.infoText.text = `<color=${DIM_COLOR}>${tr('Touch a waypoint stone to attune it: attuned stones carry you back here.')}</color>`;
      else {
        const place = content.waypointPlace(id);
        const name = content.waypoint(id).name, room = content.rooms.get(place.room)?.name ?? place.room;
        this.infoText.text = `${name === room ? name : `${name} — ${room}`}\n${trf('{0}: travel there', `<color=${GOLD_COLOR}>${tr('Submit')}</color>`)}`;
      }
    }
  }

  /** Places a marker at tile position (x, y) of `room` on the map (anchors = the normalized map position). */
  private pin(go: GameObject, map: RegionMap, room: RoomDef, x: number, y: number): void {
    const rt = go.getComponent(RectTransform);
    if (!rt || !room.map) return;
    const u = (room.map[0] + x + 1) / map.width, v = (room.map[1] + y + 1) / map.height;
    const a = new Vector2(u, v);
    rt.anchorMin = a;
    rt.anchorMax = a;
    rt.anchoredPosition = new Vector2(0, 0);
  }

  /**
   * The texture of a region's map: visited rooms only (1 pixel per tile, a 1-pixel margin). Cached per region, visited
   * count and current room (textures are small; a profile only ever adds rooms).
   */
  private mapOf(content: ContentDB, profile: Profile, region: string, current: string): RegionMap | null {
    const key = `${region}|${profile.visited.length}|${current}`;
    const cached = this._maps.get(key);
    if (cached) return cached;
    const rooms = [...content.rooms.values()].filter((r) => r.region === region && r.map && profile.visited.indexOf(r.id) >= 0);
    if (!rooms.length) return null;
    let w = 0, h = 0;
    for (const r of rooms) {
      w = Math.max(w, r.map![0] + r.rows[0].length);
      h = Math.max(h, r.map![1] + r.rows.length);
    }
    w += 2;
    h += 2;
    const px = new Uint8Array(w * h * 4);
    const put = (x: number, y: number, c: Color32): void => {
      const i = (y * w + x) * 4;
      px[i] = c.r;
      px[i + 1] = c.g;
      px[i + 2] = c.b;
      px[i + 3] = c.a;
    };
    for (const r of rooms) {
      const H = r.rows.length;
      const cur = r.id === current;
      for (let row = 0; row < H; row++) {
        const line = r.rows[row];
        for (let x = 0; x < line.length; x++) {
          const ch = line[x];
          const c = ch === '#' ? (cur ? WALL_CUR : WALL) : ch === '~' ? WATER : ch === '=' ? LEDGE : cur ? AIR_CUR : AIR;
          put(r.map![0] + x + 1, r.map![1] + (H - 1 - row) + 1, c);
        }
      }
    }
    const tex = new Texture2D(w, h);
    tex.filterMode = 'Point';
    tex.setPixels32(px);
    tex.apply();
    const map = new RegionMap(tex, w, h, region);
    this._maps.set(key, map);
    return map;
  }
}

const WALL = new Color32(96, 80, 88, 255);
const WALL_CUR = new Color32(128, 104, 100, 255);
const AIR = new Color32(196, 178, 140, 235);
const AIR_CUR = new Color32(236, 214, 160, 245);
const WATER = new Color32(92, 150, 190, 240);
const LEDGE = new Color32(150, 112, 80, 255);

function regionOf(content: ContentDB, waypoint: string, room = ''): string {
  const id = waypoint ? content.waypointPlace(waypoint).room : room;
  return content.rooms.get(id)?.region ?? '';
}

function mapX(content: ContentDB, waypoint: string): number {
  const place = content.waypointPlace(waypoint);
  const room = content.rooms.get(place.room);
  return (room && room.map ? room.map[0] : 0) + place.x;
}
