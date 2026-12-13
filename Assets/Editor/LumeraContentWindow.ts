import { GUILayout, GameObject, JsonAsset, Vector2 } from '@pia/core';
import {
  AssetDatabase,
  EditorGUILayout,
  EditorStyles,
  EditorUtility,
  EditorWindow,
  MessageType,
  Undo,
  menuItem,
} from '@pia/editor';
import { GameRoot } from '../Scripts/Game/GameRoot';
import { SaveStore } from '../Scripts/Game/save/SaveStore';
import { playTime } from '../Scripts/Game/ui/rpgText';
import { ContentDB, ContentError } from '../Scripts/Sim/content/ContentDB';
import { QUEST_DONE, QUEST_START, type SimEvent } from '../Scripts/Sim/core/events';
import { SIM_HZ } from '../Scripts/Sim/core/math';
import { Command } from '../Scripts/Sim/rpg/Command';
import { Profile } from '../Scripts/Sim/rpg/Profile';
import { LocalSession } from '../Scripts/Sim/session/LocalSession';

const DATA = 'Assets/Data/';
const TABS = ['Check', 'Dialogue', 'Save'];

/**
 * Lumera ▸ Content (Ctrl+Shift+K): the game's content seen from the editor.
 *   Check     every JSON file of Assets/Data loaded and validated like the game does (ContentDB), plus the files the
 *             scene's GameRoot doesn't list (they wouldn't ship) with a button adding them.
 *   Dialogue  talks to an NPC in a sandbox offline session (new game or a copy of the save): the real rules pick
 *             the dialogue, filter choices and run actions; what changed is logged.
 *   Save      the PlayerPrefs save slot: summary, erase.
 */
export class LumeraContentWindow extends EditorWindow {
  tab = 0;
  scroll = new Vector2();
  /** Dialogue sandbox: index into the NPC list, start from the save instead of a new game. */
  npc = 0;
  fromSave = false;

  private _db: ContentDB | null = null;
  private _problems: string[] = [];
  private _files: string[] = [];
  private _loading = false;
  private _loadedAt = '';
  private _sandbox: LocalSession | null = null;
  private _log: string[] = [];

  @menuItem('Lumera/Content %#k', false, 1)
  static open(): void {
    const w = EditorWindow.getWindow(LumeraContentWindow, 'Lumera Content');
    w.minSize = new Vector2(360, 420);
  }

  onEnable(): void {
    void this.reload();
  }

  onGUI(): void {
    this.tab = GUILayout.toolbar(this.tab, TABS);
    EditorGUILayout.space(4);
    if (this._loading) {
      GUILayout.label('Loading Assets/Data…', EditorStyles.centeredGreyMiniLabel);
      return;
    }
    this.scroll = EditorGUILayout.beginScrollView(this.scroll);
    if (this.tab === 0) this.checkTab();
    else if (this.tab === 1) this.dialogueTab();
    else this.saveTab();
    EditorGUILayout.endScrollView();
  }

  // ------------------------------------------------------------------ content

  /** Reads every JSON file under Assets/Data and validates them together. */
  private async reload(): Promise<void> {
    this._loading = true;
    this.repaint();
    this._files = AssetDatabase.getAllAssetPaths()
      .filter((p) => p.startsWith(DATA) && p.endsWith('.json'))
      .sort();
    const db = new ContentDB();
    this._problems = [];
    for (const path of this._files) {
      const asset = await JsonAsset.load(path);
      if (!asset) this._problems.push(`${path}: could not be loaded`);
      else {
        try {
          db.add(asset.json, path.slice(DATA.length));
        } catch (e) {
          this._problems.push(`${path}: ${String(e)}`);
        }
      }
    }
    try {
      db.finish();
      this._db = db;
    } catch (e) {
      this._db = null;
      if (e instanceof ContentError) this._problems.push(...e.problems);
      else this._problems.push(String(e));
    }
    this._sandbox = null;
    this._loading = false;
    this._loadedAt = new Date().toLocaleTimeString();
    this.repaint();
  }

  private get root(): GameRoot | null {
    return GameObject.findObjectOfType(GameRoot, true);
  }

  private checkTab(): void {
    GUILayout.beginHorizontal();
    GUILayout.label(`${this._files.length} files · checked ${this._loadedAt}`, EditorStyles.miniLabel);
    GUILayout.flexibleSpace();
    if (GUILayout.button('Reload', EditorStyles.miniButton, GUILayout.width(70))) void this.reload();
    GUILayout.endHorizontal();
    EditorGUILayout.space(4);

    const db = this._db;
    if (this._problems.length) {
      EditorGUILayout.helpBox(`${this._problems.length} problem(s) — the game refuses to start until they are fixed.`, MessageType.Error);
      for (const p of this._problems) EditorGUILayout.labelField(p, EditorStyles.wordWrappedLabel);
    } else if (db) {
      EditorGUILayout.helpBox('All content is valid.', MessageType.Info);
      const counts: [string, number][] = [
        ['Characters', db.characters.size],
        ['Enemies', db.enemies.size],
        ['Rooms', db.rooms.size],
        ['Items', db.items.size],
        ['NPCs', db.npcs.size],
        ['Chests', db.chests.size],
        ['Dialogues', db.dialogues.size],
        ['Quests', db.quests.size],
        ['Shops', db.shops.size],
      ];
      for (const [label, n] of counts) EditorGUILayout.labelField(label, String(n));
    }

    EditorGUILayout.separator();
    GUILayout.label('Scene', EditorStyles.boldLabel);
    const root = this.root;
    if (!root) {
      EditorGUILayout.helpBox('No GameRoot in the open scene.', MessageType.Warning);
      return;
    }
    const listed = new Set(root.content.filter((a) => a).map((a) => a.path));
    const missing = this._files.filter((p) => !listed.has(p));
    const stale = [...listed].filter((p) => !this._files.includes(p));
    if (!missing.length && !stale.length) {
      EditorGUILayout.helpBox(`GameRoot lists every data file (${listed.size}).`, MessageType.Info);
      return;
    }
    if (missing.length) {
      EditorGUILayout.helpBox(`GameRoot.content misses ${missing.length} file(s): they don't ship and the game doesn't load them.`, MessageType.Warning);
      for (const p of missing) GUILayout.label(p.slice(DATA.length), EditorStyles.miniLabel);
      if (GUILayout.button('Add them to GameRoot.content')) {
        Undo.recordObject(root, 'Add Content Files');
        for (const p of missing) root.content.push(new JsonAsset(AssetDatabase.assetPathToGUID(p)));
        EditorUtility.setDirty(root);
      }
    }
    if (stale.length) {
      EditorGUILayout.helpBox(`GameRoot.content lists ${stale.length} file(s) outside Assets/Data.`, MessageType.Warning);
      for (const p of stale) GUILayout.label(p || '(empty slot)', EditorStyles.miniLabel);
    }
  }

  // ------------------------------------------------------------------ dialogue sandbox

  private dialogueTab(): void {
    const db = this._db;
    if (!db) {
      EditorGUILayout.helpBox('Fix the content problems first (Check tab).', MessageType.Warning);
      return;
    }
    const npcs = [...db.npcs.values()];
    if (!npcs.length) return;
    EditorGUILayout.helpBox(
      'Talks to an NPC in a sandbox session with the real rules (conditions, choices, actions, quests). Nothing touches the scene or the save.',
      MessageType.None,
    );
    this.npc = Math.min(EditorGUILayout.popup('NPC', this.npc, npcs.map((n) => n.name || n.id)), npcs.length - 1);
    GUILayout.beginHorizontal();
    this.fromSave = EditorGUILayout.toggleLeft('Start from the save', this.fromSave, GUILayout.width(160));
    GUILayout.flexibleSpace();
    if (GUILayout.button(this._sandbox ? 'Talk again' : 'Talk', GUILayout.width(90))) this.talk(db, npcs[this.npc].id);
    if (this._sandbox && GUILayout.button('Reset', GUILayout.width(60))) {
      this._sandbox = null;
      this._log = [];
    }
    GUILayout.endHorizontal();

    const s = this._sandbox;
    if (!s) return;
    const rpg = s.party(0)!.rpg!;
    EditorGUILayout.separator();
    const d = rpg.dialogue;
    if (d) {
      GUILayout.label(d.speaker, EditorStyles.boldLabel);
      GUILayout.label(d.node.text, EditorStyles.wordWrappedLabel);
      GUILayout.label(`node '${d.node.id}' of ${d.def.id}`, EditorStyles.miniLabel);
      EditorGUILayout.space(4);
      if (d.choices.length) {
        for (let i = 0; i < d.choices.length; i++) {
          if (GUILayout.button(`${i + 1}. ${d.choices[i].text}`)) this.send(s, new Command('choose', '', '', i));
        }
      } else if (GUILayout.button('Continue ▸')) this.send(s, new Command('advance'));
    } else if (rpg.shop) {
      EditorGUILayout.helpBox(`Shop '${rpg.shop}' opened.`, MessageType.Info);
      if (GUILayout.button('Close shop')) this.send(s, new Command('closeShop'));
    } else GUILayout.label('The dialogue ended. Talk again to see what the NPC says now.', EditorStyles.wordWrappedLabel);

    EditorGUILayout.separator();
    GUILayout.label('What happened', EditorStyles.boldLabel);
    if (!this._log.length) GUILayout.label('—', EditorStyles.miniLabel);
    for (const line of this._log) GUILayout.label(line, EditorStyles.miniLabel);
    EditorGUILayout.separator();
    GUILayout.label('Quests', EditorStyles.boldLabel);
    for (const q of rpg.profile.quests) {
      const def = db.quests.get(q.id);
      EditorGUILayout.labelField(def?.name ?? q.id, q.done ? 'done' : `step ${q.step + 1} / ${def?.steps.length ?? '?'} (${q.count})`);
    }
    EditorGUILayout.labelField('Gold', String(rpg.profile.gold));
  }

  /** A sandbox session in the NPC's room, then Interact with it. Keeps the profile between talks. */
  private talk(db: ContentDB, npcId: string): void {
    const room = [...db.rooms.values()].find((r) => Object.values(r.objects ?? {}).includes(npcId));
    if (!room) {
      this.showNotification(`No room places ${npcId}`);
      return;
    }
    let profile = this._sandbox?.party(0)?.rpg?.profile ?? null;
    if (!profile) {
      profile = this.fromSave ? SaveStore.load(db) : null;
      if (this.fromSave && !profile) this._log.push('(no save: new game)');
      profile = profile ? Profile.fromJSON(JSON.parse(JSON.stringify(profile.toJSON())), db) : Profile.newGame(db);
    }
    const s = new LocalSession(db, 1, [profile], room.id);
    const o = s.world.objects.find((x) => x.defId === npcId);
    const rpg = s.party(0)!.rpg!;
    if (!o) return;
    rpg.interact(s.world, o);
    this._sandbox = s;
    this.collect(s);
  }

  private send(s: LocalSession, c: Command): void {
    s.command(0, c);
    this.collect(s);
  }

  /** Events of the sandbox that matter to a writer, as text. */
  private collect(s: LocalSession): void {
    const db = this._db!;
    const name = (id: string): string => db.items.get(id)?.name ?? db.quests.get(id)?.name ?? id;
    for (const e of s.drainEvents() as SimEvent[]) {
      let line = '';
      switch (e.type) {
        case 'loot':
          line = `+ ${name(e.text)} ×${e.amount}`;
          break;
        case 'itemLost':
          line = `− ${name(e.text)} ×${e.amount}`;
          break;
        case 'gold':
          line = `${e.amount >= 0 ? '+' : ''}${e.amount} gold`;
          break;
        case 'exp':
          line = `+${e.amount} EXP`;
          break;
        case 'levelUp':
          line = e.flags ? `${e.text} ascended` : `${e.text} reached level ${e.amount}`;
          break;
        case 'quest':
          line = `quest ${name(e.text)}: ${e.flags & QUEST_DONE ? 'done' : e.flags & QUEST_START ? 'started' : `step ${e.amount + 1}`}`;
          break;
        case 'shop':
          line = `opens shop ${e.text}`;
          break;
        case 'denied':
          line = `denied: ${e.text}`;
          break;
      }
      if (line) this._log.push(line);
    }
    if (this._log.length > 40) this._log.splice(0, this._log.length - 40);
    this.repaint();
  }

  // ------------------------------------------------------------------ save slot

  private saveTab(): void {
    const db = this._db;
    if (!SaveStore.exists) {
      EditorGUILayout.helpBox('No save: the game starts with New Game.', MessageType.Info);
      return;
    }
    const p = db ? SaveStore.load(db) : null;
    if (!p) EditorGUILayout.helpBox('A save exists but it cannot be read with the current content (see the Console).', MessageType.Warning);
    else {
      EditorGUILayout.labelField('Resume in', db!.rooms.get(p.room)?.name ?? p.room);
      EditorGUILayout.labelField('Play time', playTime(p.playTicks, SIM_HZ));
      EditorGUILayout.labelField('Gold', String(p.gold));
      EditorGUILayout.labelField('Party', p.members.map((m) => `${db!.character(m.id).name} Lv.${m.level}`).join(', '));
      EditorGUILayout.labelField('Quests', p.quests.map((q) => `${db!.quests.get(q.id)?.name ?? q.id}${q.done ? ' ✓' : ''}`).join(', '));
      EditorGUILayout.labelField('Flags', [...p.flags].join(', ') || '—');
    }
    EditorGUILayout.space(6);
    if (GUILayout.button('Erase the save')) {
      void EditorUtility.displayDialog('Erase the save?', 'The next play starts with New Game.', 'Erase', 'Cancel').then((ok) => {
        if (ok) SaveStore.erase();
        this.repaint();
      });
    }
  }
}
