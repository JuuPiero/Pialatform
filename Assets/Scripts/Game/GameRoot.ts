import { Application, GameObject, JsonAsset, MonoBehaviour, RuntimePlatform, Sprite, Time, destroy, field, instantiate, serializable } from '@pia/core';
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
import { HintPanel } from './ui/HintPanel';
import { HintLog } from './save/HintLog';
import { InputScheme } from './ui/glyphs';
import { Hud } from './ui/Hud';
import { BossBar } from './ui/BossBar';
import { PartyHud } from './ui/PartyHud';
import { SkillHud } from './ui/SkillHud';
import type { Online } from './net/Online';
import { OnlineAccount } from './net/OnlineAccount';
import { WebSocketLink } from './net/WebSocketLink';
import { TitleChoice, TitleScreen } from './ui/TitleScreen';
import { playTime } from './ui/rpgText';
import { TouchControls } from './ui/TouchControls';
import { AuraMarkers } from './view/AuraMarkers';
import { PlayerTags } from './view/PlayerTags';
import { ActorView } from './view/ActorView';
import { CameraRig } from './view/CameraRig';
import { LevelView } from './view/LevelView';
import { RoomDecor } from './view/RoomDecor';
import { RegionDirector } from './world/RegionDirector';
import { pageHost, urlParam } from './pageUrl';
import { PlayableDemo } from './playable/PlayableDemo';
import { Haptics } from './fx/Haptics';
import { GameSettings } from './save/GameSettings';
import { SettingsScreen } from './ui/SettingsScreen';
import { TalentScreen } from './ui/TalentScreen';
import { ContentText } from './i18n/ContentText';
import { Loc, trf, type LocaleDef } from './i18n/Loc';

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
  /** Translations (Assets/Locale/*.json), in the order of the Settings ▸ Language choices after English. */
  @field({ type: JsonAsset, array: true }) locales: JsonAsset[] = [];
  @field({ type: ActorViewBinding, array: true }) views: ActorViewBinding[] = [];
  @field(LevelView) level: LevelView | null = null;
  @field(RoomDecor) decor: RoomDecor | null = null;
  @field(CameraRig) cameraRig: CameraRig | null = null;
  @field(PlayerInputSource) input: PlayerInputSource | null = null;
  @field(FxDirector) fx: FxDirector | null = null;
  @field(AudioDirector) audio: AudioDirector | null = null;
  @field(Hud) hud: Hud | null = null;
  /** Tutorial hints of the rooms (bottom of the HUD). */
  @field(HintPanel) hints: HintPanel | null = null;
  @field(PartyHud) partyHud: PartyHud | null = null;
  @field(SkillHud) skillHud: SkillHud | null = null;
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
  /** Logo of the Playable Ad end card. */
  @field(Sprite) playableLogo: Sprite | null = null;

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
  /** The backend account (web builds; null = no backend). */
  private _online: Online | null = null;
  /** On-screen stick + buttons (touch devices only). */
  private _touch: TouchControls | null = null;
  /** Playable Ad demo (playable builds, `?demo=1`): no title, no saves, no backend. */
  private _demo: PlayableDemo | null = null;
  private _settings: SettingsScreen | null = null;
  private _settingsVersion = -1;

  start(): void {
    const db = new ContentDB();
    for (const asset of this.content) {
      if (!asset) continue;
      if (!asset.isLoaded) console.error(`Content file not loaded: ${asset.name}`);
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
    this.applySettings();
    if (PlayableDemo.active()) {
      this._demo = this.gameObject.addComponent(PlayableDemo);
      this._demo.logo = this.playableLogo;
      this._demo.onReplay = () => this.startDemo();
      if (this.rpg) {
        this.rpg.autosave = false; // a demo never touches the player's save
        this.rpg.showQuests = false; // the story's first quest means nothing in the demo room
      }
    }
    if (Application.platform !== RuntimePlatform.Nintendo3DS) {
      // automation / debugging: the page's scripts can reach the running game
      (globalThis as { __lumeraRoot?: GameRoot }).__lumeraRoot = this;
      // the backend account (fetch + exceptions across awaits: web builds only for now; never in the Playable demo)
      const backend = this._demo ? 'off' : urlParam('backend') || this.backendUrl || `http://${pageHost()}:5200`;
      if (backend !== 'off') this._online = new OnlineAccount(this, backend.replace(/\/+$/, ''));
    }
    const settings = this.gameObject.addComponent(SettingsScreen);
    settings.uiInput = this.rpg ? this.rpg.uiInput : null;
    settings.fontFrom = this.rpg?.menu?.system?.infoText ?? null;
    settings.art = this.rpg?.art ?? null;
    this._settings = settings;
    if (this.rpg) this.rpg.onSettings = () => settings.open(null);
    if (this.title) this.title.onSettings = (back) => settings.open(back);
    if (this.rpg) {
      const talents = this.gameObject.addComponent(TalentScreen);
      talents.uiInput = this.rpg.uiInput;
      talents.fontFrom = settings.fontFrom;
      talents.art = settings.art;
      this.rpg.talentScreen = talents;
    }
    this.applySettings();
    if (this.rpg) this.rpg.onQuitToTitle = () => (this._demo ? this.startDemo() : this.showTitle());
    if (this._demo || TouchControls.wanted()) this._touch = this.gameObject.addComponent(TouchControls);
    InputScheme.touch = this._touch !== null;
    if (this._demo) {
      this.startDemo();
      return;
    }
    const coop = urlParam('coop');
    if (coop === 'host' || coop === 'join') {
      this.title?.hide();
      void this.startOnline(new TitleChoice(coop, urlParam('code')));
      return;
    }
    this.showTitle();
  }

  /** The content the game runs (null until loaded). */
  get contentDB(): ContentDB | null {
    return this._content;
  }

  /** Swaps the content (the backend's bundle; never under a running session). */
  useContent(db: ContentDB): void {
    this._content = db;
    ContentText.apply(db);
  }

  /** Ends the session (if any) and shows the title screen; without one, starts a new game. `status`: co-op message. */
  showTitle(status = ''): void {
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
        else {
          // a new game shows the tutorial hints again
          if (c.kind === 'new') HintLog.reset();
          this.startSession(c.kind === 'continue' ? SaveStore.load(this._content!) : null);
        }
      },
      status,
      this._online ? this._online.account : null,
    );
  }

  /**
   * Co-op: hosts a room or joins one — through the backend when signed in (the server plays with the account's
   * save), else on the dev server with the local save. Screens start with the first snapshot.
   */
  private async startOnline(c: TitleChoice): Promise<void> {
    this.endSession();
    this.title?.hide();
    let url = urlParam('server') || this.coopServer || `ws://${pageHost()}:5190`;
    let code = c.code;
    const online = this._online;
    if (online && online.signedIn && !urlParam('server')) {
      this.title?.setStatus(c.kind === 'host' ? 'Opening a room…' : `Joining room ${c.code}…`);
      const room = await online.openRoom(c);
      if (room.error) {
        this.showTitle(room.error);
        return;
      }
      url = room.url;
      code = room.code;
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
  saveInfo(): string {
    const db = this._content!;
    const saved = SaveStore.load(db);
    return saved ? `${db.rooms.get(saved.room)?.name ?? saved.room}  ·  ${playTime(saved.playTicks, SIM_HZ)}` : '';
  }

  /** Playable Ad: a new game with the whole party, moved straight into the demo room. */
  private startDemo(): void {
    this.endSession();
    this.title?.hide();
    this.startSession(null);
    this._demo!.begin(this.session!.world);
  }

  private startSession(profile: Profile | null): void {
    this._began = true;
    const db = this._content!;
    this.session = new LocalSession(db, this.seed || clockSeed(), [profile ?? Profile.newGame(db)]);
    this._roomVersion = -1;
    this.rpg?.begin(this.session);
    this.syncRoom();
  }

  private endSession(): void {
    if (!this.session) return;
    // a co-op room saved the account's progress on the server: read it back
    if (this.session instanceof RemoteSession && this._online && this._online.signedIn) this._online.coopEnded();
    this.rpg?.end();
    for (const v of this._views.values()) destroy(v.gameObject);
    this._views.clear();
    this.session = null;
    this._link?.close();
    this._link = null;
    this._slow = 0;
  }

  /** Pushes GameSettings into the systems they tune (once per change). */
  private applySettings(): void {
    if (this._settingsVersion === GameSettings.version) return;
    this._settingsVersion = GameSettings.version;
    if (this.audio) {
      this.audio.musicGain = GameSettings.get('music');
      this.audio.sfxGain = GameSettings.get('sfx');
    }
    if (this.cameraRig) this.cameraRig.shakeScale = GameSettings.get('shake');
    if (this.fx) {
      if (this.fx.screenFlash) this.fx.screenFlash.intensity = GameSettings.get('flash');
      this.fx.showNumbers = GameSettings.get('numbers') > 0;
    }
    Haptics.intensity = GameSettings.get('vibration');
    this.applyLanguage(Math.round(GameSettings.get('language')));
  }

  /** Settings ▸ Language: 0 = English, n = locales[n - 1]; translates the content and the scene's labels. */
  private applyLanguage(index: number): void {
    const asset = index > 0 && index <= this.locales.length ? this.locales[index - 1] : null;
    Loc.use(asset && asset.isLoaded ? (asset.json as LocaleDef) : null);
    if (this._content) ContentText.apply(this._content);
    const scene = this.gameObject.scene;
    if (scene) Loc.applyScene(scene.getRootGameObjects());
  }

  update(): void {
    this.applySettings();
    const s = this.session;
    if (this._touch) {
      const playing = !!s && !(this.title?.isOpen ?? false) && !(this._demo?.ended ?? false) && !SettingsScreen.isOpen && (!(s instanceof RemoteSession) || this._began);
      const p0 = s ? s.party(0) : null;
      this._touch.present(playing, p0 ? p0.members.length : 1);
    }
    if (!s) return;
    if (this._demo) {
      this._demo.present(s.world);
      // the end card is up: the world holds its last frame
      if (this._demo.ended) return;
    }
    if (s instanceof RemoteSession) {
      if (s.status === 'error' || s.status === 'closed') {
        const why = s.error || 'disconnected';
        console.warn(`[Lumera] co-op: ${why}`);
        this.showTitle(this._began ? trf('Connection lost: {0}', why) : why);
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
    const held = this.input ? this.input.read(party ? party.active : 0, party ? party.members.length : 1) : 0;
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
    if (this.hud) {
      this.hud.hidden = blocking;
      this.hud.present(s.world, this.localPlayer, events);
    }
    this.hints?.present(blocking ? null : s.world, blocking ? null : this.localPlayer);
    this.auraMarkers?.present(s.world, this);
    if (s.world.parties.length > 1 || this._tags) {
      this._tags ??= this.gameObject.addComponent(PlayerTags);
      this._tags.ownSlot = s instanceof RemoteSession ? s.slot : -1;
      this._tags.present(s.world, this);
    }
    this.partyHud?.present(party, this.auraMarkers);
    this.skillHud?.present(this.localPlayer);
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
    // one class per test (3DS: a member of a union of classes is read through one class)
    const id = a instanceof PlayerActor ? a.def.id : a instanceof EnemyActor ? a.def.id : a instanceof Projectile ? a.def.id : '';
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

/** A session seed from the clock. */
function clockSeed(): number {
  // epoch milliseconds don't fit a 3DS number (float): random bits there
  if (Application.platform === RuntimePlatform.Nintendo3DS) return Math.floor(Math.random() * 0x7fffffff) + 1;
  return Date.now() & 0x7fffffff;
}

function isBoss(a: Actor | null): boolean {
  return a instanceof EnemyActor && a.def.boss === true;
}
