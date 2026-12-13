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
import { RemoteSession } from '../Sim/session/RemoteSession';
import type { Session } from '../Sim/session/Session';
import { RpgPresenter } from './RpgPresenter';
import { AudioDirector } from './audio/AudioDirector';
import { FxDirector } from './fx/FxDirector';
import { PlayerInputSource } from './input/PlayerInputSource';
import { SaveStore } from './save/SaveStore';
import { Hud } from './ui/Hud';
import { BossBar } from './ui/BossBar';
import { PartyHud } from './ui/PartyHud';
import { BackendClient, BackendError } from './net/BackendClient';
import { WebSocketLink } from './net/WebSocketLink';
import { type TitleAccount, TitleChoice, TitleScreen } from './ui/TitleScreen';
import { playTime } from './ui/rpgText';
import { TouchControls } from './ui/TouchControls';
import { AuraMarkers } from './view/AuraMarkers';
import { PlayerTags } from './view/PlayerTags';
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
 * Offline, the Sim waits while a screen is open (menu, dialogue, shop). Co-op: a RemoteSession on a WebSocket to
 * the co-op server (Docs/Protocol.md) — same frame loop; the world never waits. `?coop=host` /
 * `?coop=join&code=ABCD` (+ `&server=ws://…`) in the page URL skip the title screen (tests, invite links).
 * Signed in to the backend (LumeraBackend, Docs/Backend.md), the content comes from the server, saves are copied
 * to the cloud and co-op rooms are opened / joined through it (one-time tickets); signed out, co-op uses the dev
 * server of phase 5.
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
  /** Co-op server ('' = the page's host name on port 5190, the dev server's default). */
  coopServer = '';
  /** Backend REST address ('' = the page's host name on port 5200; 'off' = no backend). `?backend=` overrides it. */
  backendUrl = '';

  session: Session | null = null;
  private readonly _views = new Map<number, ActorView>();
  private _roomVersion = -1;
  private _slow = 0;
  private _content: ContentDB | null = null;
  /** Buttons held when a screen closed: ignored until released (Submit on the last line mustn't jump). */
  private _muted = 0;
  private _link: WebSocketLink | null = null;
  private _tags: PlayerTags | null = null;
  /** The online session's first snapshot arrived (screens and level are set up). */
  private _began = false;
  private _backend: BackendClient | null = null;
  /** Content version from the backend (0 = the game's own files). */
  private _contentVersion = 0;
  /** Revision of the cloud save this device last read / wrote. */
  private _rev = 0;
  private _pushing = false;
  private _pending: Profile | null = null;
  /** Writing the server's save locally (not pushed back). */
  private _pulling = false;
  private _account: TitleAccount | null = null;
  /** On-screen stick + buttons (touch devices only). */
  private _touch: TouchControls | null = null;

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
    // automation / debugging: the page's scripts can reach the running game
    (globalThis as { __lumeraRoot?: GameRoot }).__lumeraRoot = this;
    const backend = urlParam('backend') || this.backendUrl || `http://${pageHost()}:5200`;
    if (backend !== 'off') {
      this._backend = new BackendClient(backend.replace(/\/+$/, ''));
      this._account = this.makeAccount(this._backend);
      SaveStore.onSaved = (p) => this.pushSave(p);
      if (this._backend.signedIn) void this.resumeAccount();
    }
    if (this.rpg) this.rpg.onQuitToTitle = () => this.showTitle();
    if (TouchControls.wanted()) this._touch = this.gameObject.addComponent(TouchControls);
    const coop = urlParam('coop');
    if (coop === 'host' || coop === 'join') {
      this.title?.hide();
      void this.startOnline(new TitleChoice(coop, urlParam('code')));
      return;
    }
    this.showTitle();
  }

  /** Ends the session (if any) and shows the title screen; without one, starts a new game. `status`: co-op message. */
  private showTitle(status = ''): void {
    this.endSession();
    const db = this._content;
    if (!db) return;
    const title = this.title;
    if (!title) {
      this.startSession(null);
      return;
    }
    title.open(
      this.saveInfo(),
      (c) => {
        if (c.kind === 'host' || c.kind === 'join') void this.startOnline(c);
        else this.startSession(c.kind === 'continue' ? SaveStore.load(this._content!) : null);
      },
      status,
      this._account,
    );
  }

  // ------------------------------------------------------------------ backend account

  private makeAccount(b: BackendClient): TitleAccount {
    return {
      get name() {
        return b.name;
      },
      signIn: async (name, password, create) => {
        try {
          await b.signIn(name, password, create);
        } catch (e) {
          return e instanceof BackendError ? e.message : String(e);
        }
        await this.syncAccount();
        if (!this.session) this.showTitle();
        return '';
      },
      signOut: () => {
        b.signOut();
        this._rev = 0;
      },
    };
  }

  /** The saved session of the last run: resumed in the background, then the title shows the online save. */
  private async resumeAccount(): Promise<void> {
    if (!(await this._backend!.resume())) return;
    await this.syncAccount();
    if (!this.session && this.title?.isOpen) this.showTitle();
  }

  /** After signing in: the server's content, then its save (or this device's progress for a fresh account). */
  private async syncAccount(): Promise<void> {
    await this.syncContent();
    await this.pullSave(true);
  }

  /** Uses the server's content when it differs from what the game runs. */
  private async syncContent(): Promise<void> {
    const b = this._backend!;
    try {
      const v = await b.contentVersion();
      if (v.version === this._contentVersion) return;
      const bundle = await b.contentBundle();
      const db = new ContentDB();
      for (const [file, json] of Object.entries(bundle.files)) db.add(json, file);
      db.finish();
      if (this.session) return; // never swap the content under a running session
      this._content = db;
      this._contentVersion = bundle.version;
      console.log(`[Lumera] content v${bundle.version} from the server (${Object.keys(bundle.files).length} files)`);
    } catch (e) {
      console.warn(`[Lumera] server content not used: ${String((e as Error).message ?? e)}`);
    }
  }

  /**
   * The server's save becomes the local one. `adopt`: a fresh server save (never played) takes this device's
   * progress instead, so playing offline first loses nothing.
   */
  private async pullSave(adopt: boolean): Promise<void> {
    const b = this._backend!;
    const db = this._content!;
    try {
      const me = await b.me();
      const local = SaveStore.load(db);
      if (adopt && me.rev === 1 && me.profile.playTicks === 0 && local && local.playTicks > 0) {
        this._rev = await b.save(local.toJSON(), me.rev);
        console.log('[Lumera] this device\'s progress uploaded to the new account');
        return;
      }
      this._rev = me.rev;
      this._pulling = true;
      SaveStore.save(Profile.fromJSON(me.profile, db));
    } catch (e) {
      console.warn(`[Lumera] online save not read: ${String((e as Error).message ?? e)}`);
    } finally {
      this._pulling = false;
    }
  }

  /** Copies a local save to the cloud (one write at a time; the latest profile wins). Co-op rooms save themselves. */
  private pushSave(p: Profile): void {
    const b = this._backend;
    if (!b?.signedIn || this._pulling || this.session instanceof RemoteSession) return;
    this._pending = p;
    if (this._pushing) return;
    this._pushing = true;
    void (async () => {
      while (this._pending) {
        const json = this._pending.toJSON();
        this._pending = null;
        try {
          this._rev = await b.save(json, this._rev);
        } catch (e) {
          if (e instanceof BackendError && e.code === 'conflict') {
            // another device wrote first: this one is being played, its progress wins
            const cur = e.body.current as { rev: number } | undefined;
            if (cur) {
              this._rev = cur.rev;
              this._pending ??= Profile.fromJSON(json, this._content!);
            }
          } else console.warn(`[Lumera] online save failed: ${String((e as Error).message ?? e)}`);
        }
      }
      this._pushing = false;
    })();
  }

  /**
   * Co-op: hosts a room or joins one — through the backend when signed in (the server plays with the account's
   * save), else on the dev server with the local save. Screens start with the first snapshot.
   */
  private async startOnline(c: TitleChoice): Promise<void> {
    this.endSession();
    this.title?.hide();
    const b = this._backend;
    let url = urlParam('server') || this.coopServer || `ws://${pageHost()}:5190`;
    let code = c.code;
    if (b?.signedIn && !urlParam('server')) {
      this.title?.setStatus(c.kind === 'host' ? 'Opening a room…' : `Joining room ${c.code}…`);
      try {
        const pass = c.kind === 'host' ? await b.hostRoom(c.code) : await b.joinRoom(c.code);
        if (pass.contentVersion !== this._contentVersion) await this.syncContent();
        url = pass.socketUrl;
        code = pass.code;
      } catch (e) {
        this.showTitle(e instanceof BackendError ? e.message : String(e));
        return;
      }
    }
    const db = this._content!;
    const profile = SaveStore.load(db) ?? Profile.newGame(db);
    let session: RemoteSession | null = null;
    const link = new WebSocketLink(
      url,
      (d) => session?.receive(d),
      (reason) => session?.closed(reason),
    );
    session = new RemoteSession(db, link, profile, c.kind === 'host' ? 'host' : 'join', code);
    this._link = link;
    this._began = false;
    this.session = session;
    this.title?.setStatus(c.kind === 'host' ? 'Opening a room…' : `Joining room ${code}…`);
  }

  /** What Continue resumes ('' = no save). */
  private saveInfo(): string {
    const db = this._content!;
    const saved = SaveStore.load(db);
    return saved ? `${db.rooms.get(saved.room)?.name ?? saved.room}  ·  ${playTime(saved.playTicks, SIM_HZ)}` : '';
  }

  private startSession(profile: Profile | null): void {
    this._began = true;
    const db = this._content!;
    this.session = new LocalSession(db, this.seed || (Date.now() & 0x7fffffff), [profile ?? Profile.newGame(db)]);
    this._roomVersion = -1;
    this.rpg?.begin(this.session);
    this.syncRoom();
  }

  private endSession(): void {
    if (!this.session) return;
    // a co-op room saved the account's progress on the server: read it back
    if (this.session instanceof RemoteSession && this._backend?.signedIn)
      void this.pullSave(false).then(() => {
        if (!this.session && this.title?.isOpen) this.title.setSaveInfo(this.saveInfo());
      });
    this.rpg?.end();
    for (const v of this._views.values()) destroy(v.gameObject);
    this._views.clear();
    this.session = null;
    this._link?.close();
    this._link = null;
    this._slow = 0;
  }

  update(): void {
    const s = this.session;
    if (this._touch) {
      const playing = !!s && !(this.title?.isOpen ?? false) && (!(s instanceof RemoteSession) || this._began);
      this._touch.present(playing, (s && s.party(0)?.members.length) || 1);
    }
    if (!s) return;
    if (s instanceof RemoteSession) {
      if (s.status === 'error' || s.status === 'closed') {
        const why = s.error || 'disconnected';
        console.warn(`[Lumera] co-op: ${why}`);
        this.showTitle(this._began ? `Connection lost: ${why}` : why);
        return;
      }
      if (!this._began) {
        s.advance(Time.deltaTime);
        s.drainEvents();
        if (!s.ready) return;
        this._began = true;
        console.log(`[Lumera] co-op room ${s.code}, player ${s.slot + 1}`);
        this.rpg?.begin(s);
        this.syncRoom();
        return;
      }
    }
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
    if (s.world.parties.length > 1 || this._tags) {
      this._tags ??= this.gameObject.addComponent(PlayerTags);
      this._tags.ownSlot = s instanceof RemoteSession ? s.slot : -1;
      this._tags.present(s.world, this);
    }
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

/** A query parameter of the page URL ('' when absent or not in a browser). */
function urlParam(name: string): string {
  const search = typeof location !== 'undefined' ? location.search : '';
  return new URLSearchParams(search).get(name) ?? '';
}

function pageHost(): string {
  return typeof location !== 'undefined' && location.hostname ? location.hostname : 'localhost';
}

function isBoss(a: Actor | null): boolean {
  return a instanceof EnemyActor && a.def.boss === true;
}
