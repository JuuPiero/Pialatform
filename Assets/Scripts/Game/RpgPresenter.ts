import { GameObject, MonoBehaviour, Time, destroy, field, instantiate, serializable } from '@pia/core';
import type { Party } from '../Sim/actors/Party';
import type { SimEvent } from '../Sim/core/events';
import type { ContentDB } from '../Sim/content/ContentDB';
import type { Command } from '../Sim/rpg/Command';
import type { Profile } from '../Sim/rpg/Profile';
import type { Session } from '../Sim/session/Session';
import type { WorldObject } from '../Sim/world/WorldObject';
import { UiInputSource } from './input/UiInputSource';
import { SaveStore } from './save/SaveStore';
import { DialogueBox } from './ui/DialogueBox';
import { QuestTracker } from './ui/QuestTracker';
import { RpgArt } from './ui/RpgArt';
import { ShopScreen } from './ui/ShopScreen';
import { Toasts } from './ui/Toasts';
import { GameMenu } from './ui/menu/GameMenu';
import { SettingsScreen } from './ui/SettingsScreen';
import { TalentScreen } from './ui/TalentScreen';
import type { MenuContext } from './ui/menu/MenuContext';
import { ObjectView } from './view/ObjectView';

/** Which prefab draws world objects of an art key (NpcDef.art / ChestDef.art). */
@serializable
export class ObjectViewBinding {
  art = '';
  @field('gameObject') prefab: GameObject | null = null;
}

/** Events after which the game saves itself (offline). */
const AUTOSAVE_EVENTS = new Set(['rest', 'quest', 'chest', 'levelUp', 'talent', 'upgrade']);
/** Events that change what the menu / shop show. */
const PROFILE_EVENTS = new Set(['loot', 'itemLost', 'gold', 'exp', 'levelUp', 'quest', 'heal', 'talent', 'upgrade']);

/**
 * The RPG side of the presentation (phase 3): NPC / chest views, dialogue, shop, menu, quest tracker, notices,
 * autosave. GameRoot owns the session and asks `blocking` to pause it offline; everything here reads the local
 * party's PartyRpg / Profile and acts only through Session commands.
 */
export class RpgPresenter extends MonoBehaviour {
  @field({ type: ObjectViewBinding, array: true }) objectViews: ObjectViewBinding[] = [];
  @field(RpgArt) art: RpgArt | null = null;
  @field(UiInputSource) uiInput: UiInputSource | null = null;
  @field(DialogueBox) dialogue: DialogueBox | null = null;
  @field(ShopScreen) shop: ShopScreen | null = null;
  @field(GameMenu) menu: GameMenu | null = null;
  @field(QuestTracker) tracker: QuestTracker | null = null;
  @field(Toasts) toasts: Toasts | null = null;
  /** Save automatically at rest shrines / quest updates (offline). */
  autosave = true;
  /** The quest tracker (off in the Playable demo). */
  showQuests = true;

  /** Back to the title screen (set by GameRoot). */
  onQuitToTitle: (() => void) | null = null;
  /** Opens the Settings screen (GameRoot; the menu takes the selection back when it closes). */
  onSettings: (() => void) | null = null;
  /** The talent tree screen (created by GameRoot). */
  talentScreen: TalentScreen | null = null;

  private _session: Session | null = null;
  private readonly _views = new Map<number, ObjectView>();
  private _ctx: MenuContext | null = null;

  /** True while a screen needs the game to wait (menu, dialogue, shop). */
  get blocking(): boolean {
    return (this.menu?.isOpen ?? false) || (this.party?.rpg?.busy ?? false);
  }

  private get party(): Party | null {
    return this._session?.party(0) ?? null;
  }

  begin(session: Session): void {
    this._session = session;
    this.clearViews();
    const party = session.party(0);
    const rpg = party?.rpg;
    this._ctx = party && rpg ? new SessionMenuContext(session.world.content, rpg.profile, party, this.art, session, (c) => this.send(c), (m) => this.openTalents(m)) : null;
    if (this.menu?.system) {
      this.menu.system.onSave = () => this.save();
      this.menu.system.onSettings = () => this.onSettings?.();
      this.menu.system.onTitle = () => {
        this.menu?.close();
        this.onQuitToTitle?.();
      };
    }
  }

  end(): void {
    this.talentScreen?.close();
    this.menu?.close();
    this.clearViews();
    this._session = null;
    this._ctx = null;
  }

  /** Before the Sim steps: opens / closes the menu. */
  handleInput(): void {
    const ui = this.uiInput;
    const menu = this.menu;
    if (!ui || !menu || !this._ctx || SettingsScreen.isOpen || TalentScreen.isOpen) return;
    if (menu.isOpen) {
      if (ui.menu || ui.cancel) menu.close();
    } else if (ui.menu && !this.blocking) menu.open(this._ctx);
  }

  /** After the Sim stepped: this frame's events, then every screen. */
  present(events: readonly SimEvent[]): void {
    const s = this._session;
    const ctx = this._ctx;
    const rpg = this.party?.rpg;
    if (!s || !ctx || !rpg) return;
    const content = ctx.content;
    let save = false;
    let dirty = false;
    for (const e of events) {
      if (AUTOSAVE_EVENTS.has(e.type)) save = true;
      if (PROFILE_EVENTS.has(e.type)) dirty = true;
      if (e.type === 'chest') this._views.get(e.target)?.open();
    }
    if (save && this.autosave) this.save();
    if (dirty) {
      this.talentScreen?.markDirty();
      this.menu?.markDirty();
      this.shop?.markDirty();
    }
    this.syncViews();
    this.dialogue?.present(rpg.dialogue, content, this.art, (c) => this.send(c));
    this.shop?.present(rpg.shop, ctx, this.uiInput?.cancel ?? false);
    this.menu?.present(this.uiInput?.tab ?? 0);
    this.tracker?.present(rpg.profile, content, this.blocking || !this.showQuests);
    this.toasts?.present(events, content, this.art);
  }

  /** The room changed: its objects are new. */
  roomChanged(): void {
    this.clearViews();
  }

  private openTalents(member: string): void {
    if (this._ctx) this.talentScreen?.open(this._ctx, member);
  }

  save(): boolean {
    const rpg = this.party?.rpg;
    return rpg ? SaveStore.save(rpg.profile) : false;
  }

  private send(c: Command): void {
    this._session?.command(0, c);
    this.talentScreen?.markDirty();
    this.menu?.markDirty();
    this.shop?.markDirty();
  }

  /** One view per object the local player can see; opened chests stay until their animation is over. */
  private syncViews(): void {
    const s = this._session!;
    const party = this.party;
    const rpg = party?.rpg;
    if (!party || !rpg) return;
    const world = s.world;
    const near = this.blocking ? null : world.objectNear(party);
    const px = party.field.x;
    const dt = Time.deltaTime;
    for (const o of world.objects) {
      let v = this._views.get(o.id);
      const visible = rpg.objectVisible(o, world.content);
      if (v && ((!visible && !v.opening) || v.finished)) {
        destroy(v.gameObject);
        this._views.delete(o.id);
        continue;
      }
      if (!v) {
        if (!visible) continue;
        const created = this.createView(o);
        if (!created) continue;
        v = created;
        this._views.set(o.id, v);
      }
      if (o.kind === 'lever') v.setOn((rpg.profile.vars.get(world.content.lever(o.defId).var) ?? 0) !== 0);
      else if (o.kind === 'waypoint') v.setOn(rpg.isAttuned(o.defId));
      v.sync(o, o === near, px, dt);
    }
  }

  private createView(o: WorldObject): ObjectView | null {
    const content = this._session!.world.content;
    const art = objectArt(content, o);
    const prefab = this.objectViews.find((b) => b.art === art)?.prefab;
    if (!prefab) {
      console.warn(`[Lumera] no view prefab for object art '${art}'`);
      return null;
    }
    const go = instantiate(prefab, this.transform);
    go.name = `${o.defId}#${o.id}`;
    const view = go.getComponent(ObjectView) ?? go.addComponent(ObjectView);
    view.objectId = o.id;
    return view;
  }

  private clearViews(): void {
    for (const v of this._views.values()) destroy(v.gameObject);
    this._views.clear();
  }
}

/** The art key of a world object's definition. */
function objectArt(content: ContentDB, o: WorldObject): string {
  switch (o.kind) {
    case 'npc': return content.npc(o.defId).art;
    case 'chest': return content.chest(o.defId).art;
    case 'lever': return content.lever(o.defId).art;
    case 'waypoint': return content.waypoint(o.defId).art;
    case 'pickup': return content.pickup(o.defId).art;
  }
  return '';
}

/** What the menu screens see of the running session. */
class SessionMenuContext implements MenuContext {
  constructor(
    readonly content: ContentDB,
    readonly profile: Profile,
    readonly party: Party,
    readonly art: RpgArt | null,
    private readonly session: Session,
    private readonly sendCommand: (c: Command) => void,
    private readonly talents: (member: string) => void,
  ) {}

  openTalents(member: string): void {
    this.talents(member);
  }

  get room(): string {
    return this.session.world.room.id;
  }

  send(c: Command): void {
    this.sendCommand(c);
  }
}
