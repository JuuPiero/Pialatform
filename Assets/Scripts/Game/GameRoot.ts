import { GameObject, JsonAsset, MonoBehaviour, Time, destroy, field, instantiate, serializable } from '@pia/core';
import type { Actor } from '../Sim/actors/Actor';
import { EnemyActor } from '../Sim/actors/EnemyActor';
import { PlayerActor } from '../Sim/actors/PlayerActor';
import { Projectile } from '../Sim/actors/Projectile';
import { ContentDB } from '../Sim/content/ContentDB';
import type { SimEvent } from '../Sim/core/events';
import { SIM_HZ } from '../Sim/core/math';
import { Profile } from '../Sim/rpg/Profile';
import { LocalSession } from '../Sim/session/LocalSession';
import type { Session } from '../Sim/session/Session';
import { RpgPresenter } from './RpgPresenter';
import { AudioDirector } from './audio/AudioDirector';
import { FxDirector } from './fx/FxDirector';
import { PlayerInputSource } from './input/PlayerInputSource';
import { SaveStore } from './save/SaveStore';
import { Hud } from './ui/Hud';
import { BossBar } from './ui/BossBar';
import { PartyHud } from './ui/PartyHud';
import { TitleScreen } from './ui/TitleScreen';
import { playTime } from './ui/rpgText';
import { AuraMarkers } from './view/AuraMarkers';
import { ActorView } from './view/ActorView';
import { CameraRig } from './view/CameraRig';
import { LevelView } from './view/LevelView';
import { RoomDecor } from './view/RoomDecor';
import { RegionDirector } from './world/RegionDirector';

/** Which prefab draws actors of a content id (character / enemy / projectile id). */
@serializable
export class ActorViewBinding {
  id = '';
  @field('gameObject') prefab: GameObject | null = null;
}

/**
 * Composition root of a play session: loads the content, shows the title screen, opens a Session (saved or new
 * profile), and each frame feeds input in, advances the Sim, routes its events to the effects / HUD / RPG screens,
 * and keeps one ActorView per actor in sync. The only place that knows both the Sim and the scene objects.
 * Offline, the Sim waits while a screen is open (menu, dialogue, shop).
 */
export class GameRoot extends MonoBehaviour {
  /** Every content file (Assets/Data/**.json). */
  @field({ type: JsonAsset, array: true }) content: JsonAsset[] = [];
  @field({ type: ActorViewBinding, array: true }) views: ActorViewBinding[] = [];
  @field(LevelView) level: LevelView | null = null;
  @field(RoomDecor) decor: RoomDecor | null = null;
  @field(CameraRig) cameraRig: CameraRig | null = null;
  @field(PlayerInputSource) input: PlayerInputSource | null = null;
  @field(FxDirector) fx: FxDirector | null = null;
  @field(AudioDirector) audio: AudioDirector | null = null;
  @field(Hud) hud: Hud | null = null;
  @field(PartyHud) partyHud: PartyHud | null = null;
  @field(AuraMarkers) auraMarkers: AuraMarkers | null = null;
  @field(BossBar) bossBar: BossBar | null = null;
  @field(RpgPresenter) rpg: RpgPresenter | null = null;
  /** Region scenes (backgrounds, lighting) and music. */
  @field(RegionDirector) regionDirector: RegionDirector | null = null;
  /** Continue / New Game first (off = a new game at once: automated tests). */
  @field(TitleScreen) title: TitleScreen | null = null;
  /** Offline only: the game runs this much slower for `focusSlowTime` seconds after a perfect dodge. */
  focusSlowScale = 0.3;
  focusSlowTime = 0.45;
  /** Offline only: slow motion when a boss falls (seconds, same scale). */
  bossDeathSlowTime = 1.4;
  /** Seed of the session's random numbers (0 = from the clock). */
  seed = 0;
  /** Enemies this close (tiles) put the player in combat: the character rim shows. */
  combatRange = 9;

  session: Session | null = null;
  private readonly _views = new Map<number, ActorView>();
  private _roomVersion = -1;
  private _slow = 0;
  private _content: ContentDB | null = null;
  /** Buttons held when a screen closed: ignored until released (Submit on the last line mustn't jump). */
  private _muted = 0;

  start(): void {
    const db = new ContentDB();
    for (const asset of this.content) {
      if (!asset) continue;
      if (!asset.isLoaded) console.error(`Content file not loaded: ${asset.name} (${asset.guid})`);
      else db.add(asset.json, asset.name);
    }
    try {
      db.finish();
    } catch (e) {
      console.error(String(e));
      this.enabled = false;
      return;
    }
    this._content = db;
    if (this.rpg) this.rpg.onQuitToTitle = () => this.showTitle();
    this.showTitle();
  }

  /** Ends the session (if any) and shows the title screen; without one, starts a new game. */
  private showTitle(): void {
    this.endSession();
    const db = this._content;
    if (!db) return;
    const title = this.title;
    if (!title) {
      this.startSession(null);
      return;
    }
    const saved = SaveStore.load(db);
    const info = saved ? `${db.rooms.get(saved.room)?.name ?? saved.room}  ·  ${playTime(saved.playTicks, SIM_HZ)}` : '';
    title.open(info, (resume) => this.startSession(resume ? SaveStore.load(db) : null));
  }

  private startSession(profile: Profile | null): void {
    const db = this._content!;
    this.session = new LocalSession(db, this.seed || (Date.now() & 0x7fffffff), [profile ?? Profile.newGame(db)]);
    this._roomVersion = -1;
    this.rpg?.begin(this.session);
    this.syncRoom();
  }

  private endSession(): void {
    if (!this.session) return;
    this.rpg?.end();
    for (const v of this._views.values()) destroy(v.gameObject);
    this._views.clear();
    this.session = null;
    this._slow = 0;
  }

  update(): void {
    const s = this.session;
    if (!s) return;
    const party = s.party(0);
    this.rpg?.handleInput();
    const blocking = this.rpg?.blocking ?? false;
    const held = this.input?.read(party?.active ?? 0, party?.members.length ?? 1) ?? 0;
    if (blocking) this._muted = held;
    else this._muted &= held;
    s.setInput(0, blocking ? 0 : held & ~this._muted);
    const dt = Time.deltaTime;
    let simDt = dt;
    if (this._slow > 0) {
      this._slow -= dt;
      simDt *= this.focusSlowScale;
    }
    // offline the world waits for the open screen; online it would keep running (the party is protected while busy)
    if (!(blocking && s instanceof LocalSession)) s.advance(simDt);
    const events = s.drainEvents();
    if (s.world.roomVersion !== this._roomVersion) this.syncRoom();
    this.syncViews(events);
    this.level?.sync(s.world, dt);
    const me = s.playerId(0);
    for (const e of events) {
      if (e.type === 'switch' && e.actor === me) this.cameraRig?.follow(this.viewOf(me)?.transform ?? null);
      else if (e.type === 'perfectDodge' && e.actor === me && s instanceof LocalSession) this._slow = this.focusSlowTime;
      else if (e.type === 'death' && s instanceof LocalSession && isBoss(s.world.actor(e.actor))) this._slow = this.bossDeathSlowTime;
    }
    this.fx?.play(events, this);
    this.audio?.play(events, s.world, me);
    this.hud?.present(s.world, this.localPlayer, events);
    this.auraMarkers?.present(s.world, this);
    this.partyHud?.present(party, this.auraMarkers);
    this.bossBar?.present(s.world, this.auraMarkers);
    this.rpg?.present(events);
  }

  /** The view of an actor (null when it has none). */
  viewOf(id: number): ActorView | null {
    return this._views.get(id) ?? null;
  }

  /** The local player's actor. */
  get localPlayer(): PlayerActor | null {
    const s = this.session;
    return s ? (s.world.actor(s.playerId(0)) as PlayerActor | null) : null;
  }

  private syncRoom(): void {
    const s = this.session;
    if (!s) return;
    this._roomVersion = s.world.roomVersion;
    const room = s.world.room;
    this.rpg?.roomChanged();
    this.level?.build(room);
    this.decor?.build(room);
    const region = s.world.content.regions.get(room.def.region);
    if (region) this.regionDirector?.enter(region);
    this.syncViews([]);
    const player = this.viewOf(s.playerId(0));
    this.cameraRig?.follow(player?.transform ?? null);
    this.cameraRig?.setRoom(room.width, room.height);
  }

  /** A living enemy close to the player (its Echo rim shows while fighting). */
  private inCombat(p: PlayerActor, actors: readonly Actor[]): boolean {
    if (p.dead) return false;
    const r2 = this.combatRange * this.combatRange;
    for (const a of actors) {
      if (!(a instanceof EnemyActor) || a.dead) continue;
      const dx = a.x - p.x, dy = a.y - p.y;
      if (dx * dx + dy * dy <= r2) return true;
    }
    return false;
  }

  /** Creates / removes views so there is exactly one per actor, then syncs them all. */
  private syncViews(events: SimEvent[]): void {
    const world = this.session!.world;
    for (const e of events) {
      if (e.type !== 'despawn') continue;
      const v = this._views.get(e.actor);
      if (v) destroy(v.gameObject);
      this._views.delete(e.actor);
    }
    const alpha = this.session!.alpha;
    for (const a of world.actors) {
      let v = this._views.get(a.id);
      if (!v) {
        const created = this.createView(a);
        if (!created) continue;
        v = created;
        this._views.set(a.id, v);
      }
      if (a instanceof PlayerActor) v.outlineTarget = this.inCombat(a, world.actors) || a.ultimateReady ? 1 : 0;
      v.sync(a, alpha, Time.deltaTime);
    }
  }

  private createView(a: Actor): ActorView | null {
    const id = a instanceof PlayerActor || a instanceof EnemyActor || a instanceof Projectile ? a.def.id : '';
    const prefab = this.views.find((b) => b.id === id)?.prefab;
    if (!prefab) {
      console.warn(`[Lumera] no view prefab for '${id}'`);
      return null;
    }
    const go = instantiate(prefab, this.transform);
    go.name = `${id}#${a.id}`;
    const view = go.getComponent(ActorView) ?? go.addComponent(ActorView);
    view.actorId = a.id;
    return view;
  }
}

function isBoss(a: Actor | null): boolean {
  return a instanceof EnemyActor && a.def.boss === true;
}
