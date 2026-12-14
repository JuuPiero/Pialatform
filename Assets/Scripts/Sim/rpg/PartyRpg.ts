import type { Party } from '../actors/Party';
import type { ContentDB } from '../content/ContentDB';
import type { ActionDef, ConditionDef, DialogueChoiceDef, DialogueDef, DialogueNodeDef, QuestDef } from '../content/types';
import { QUEST_DONE, QUEST_START, QUEST_STEP, SimEvent } from '../core/events';
import type { World } from '../world/World';
import type { WorldObject } from '../world/WorldObject';
import type { Command } from './Command';
import { type Profile, QuestProgress } from './Profile';
import { addExp, levelCap } from './stats';
import { learnBlocker, talentResetGold, weaponMaxLevel, weaponUpgradeGold, weaponUpgradeItems } from './talents';
import { isPickedUp, pickedKey } from './world';

/** The dialogue a party is in: the line shown and the choices offered (filtered by their conditions). */
export class DialogueState {
  /** Choices of the current line whose conditions hold (`choose` takes an index into this list). */
  readonly choices: DialogueChoiceDef[] = [];
  node: DialogueNodeDef;

  constructor(
    readonly def: DialogueDef,
    /** NPC talked to and its object id. */
    readonly npc: string,
    readonly objectId: number,
    node: DialogueNodeDef,
  ) {
    this.node = node;
  }

  get speaker(): string {
    return this.node.speaker || this.def.speaker;
  }
}

/** Longest chain of silent nodes followed before giving up (a content loop). */
const MAX_JUMPS = 64;

/**
 * The RPG side of one party (Docs/GameDesign.md §4): its Profile and the rules that change it — conditions,
 * actions, quests, dialogues, chests, inventory, shop. Everything goes through here so that offline (LocalSession)
 * and the future server apply exactly the same rules; changes are reported as events.
 */
export class PartyRpg {
  dialogue: DialogueState | null = null;
  /** Shop open ('' = none). */
  shop = '';

  constructor(
    readonly party: Party,
    readonly profile: Profile,
  ) {}

  /** In a dialogue or a shop: the field character takes no input and can't be hurt. */
  get busy(): boolean {
    return this.dialogue !== null || this.shop !== '';
  }

  // ------------------------------------------------------------------ conditions / actions

  test(list: ConditionDef[] | undefined, content: ContentDB): boolean {
    if (!list) return true;
    for (const c of list) if (this.test1(c, content) === (c.not === true)) return false;
    return true;
  }

  private test1(c: ConditionDef, content: ContentDB): boolean {
    const p = this.profile;
    const id = c.id ?? '';
    const v = c.value ?? 1;
    switch (c.type) {
      case 'questActive': {
        const q = p.quest(id);
        return q !== null && !q.done;
      }
      case 'questDone':
        return p.quest(id)?.done === true;
      case 'questStep': {
        const q = p.quest(id);
        return q !== null && !q.done && q.step >= (c.value ?? 0);
      }
      case 'item':
        return p.count(id) >= v;
      case 'var':
        return (p.vars.get(id) ?? 0) >= v;
      case 'flag':
        return p.hasFlag(id);
      case 'gold':
        return p.gold >= v;
      case 'level': {
        let best = 0;
        for (const m of p.members) best = Math.max(best, m.level);
        return best >= v;
      }
    }
    void content;
    return false;
  }

  run(list: ActionDef[] | undefined, w: World): void {
    if (!list) return;
    for (const a of list) this.run1(a, w);
  }

  private run1(a: ActionDef, w: World): void {
    const p = this.profile;
    const id = a.id ?? '';
    switch (a.type) {
      case 'give':
        this.give(w, id, a.value ?? 1);
        break;
      case 'take':
        this.take(w, id, a.value ?? 1);
        break;
      case 'gold':
        this.addGold(w, a.value ?? 0);
        break;
      case 'exp':
        this.grantExp(w, a.value ?? 0);
        break;
      case 'setVar':
        p.vars.set(id, a.value ?? 0);
        break;
      case 'addVar':
        p.vars.set(id, (p.vars.get(id) ?? 0) + (a.value ?? 1));
        break;
      case 'setFlag':
        p.setFlag(id);
        break;
      case 'startQuest':
        this.startQuest(w, id);
        break;
      case 'shop':
        this.shop = id;
        this.emit(w, 'shop', 0, 0, 0, id);
        break;
      case 'heal':
        this.party.healAll();
        break;
      case 'recruit':
        this.recruit(w, id);
        break;
    }
  }

  // ------------------------------------------------------------------ items, gold, experience

  give(w: World, item: string, count: number): void {
    if (count <= 0) return;
    const def = w.content.item(item);
    if (def.weapon) for (let i = 0; i < count; i++) this.profile.addWeapon(item);
    else this.profile.items.set(item, this.profile.count(item) + count);
    if (item === w.content.rules.seedItem) this.party.refreshStats(w.content, this.profile);
    this.emit(w, 'loot', count, 0, 0, item);
    this.progress(w, 'collect', item, 0);
  }

  /** Removes up to `count` (never below zero); returns how many were removed. */
  take(w: World, item: string, count: number): number {
    const have = this.profile.count(item);
    const n = Math.min(have, count);
    if (n <= 0) return 0;
    if (have - n > 0) this.profile.items.set(item, have - n);
    else this.profile.items.delete(item);
    this.emit(w, 'itemLost', n, 0, 0, item);
    return n;
  }

  addGold(w: World, delta: number): void {
    if (delta === 0) return;
    this.profile.gold = Math.max(0, this.profile.gold + delta);
    this.emit(w, 'gold', delta);
  }

  /** Experience for every member of the active party. */
  grantExp(w: World, amount: number): void {
    if (amount <= 0) return;
    this.emit(w, 'exp', amount);
    for (const id of this.profile.party) this.expTo(w, id, amount);
  }

  private expTo(w: World, id: string, amount: number): void {
    const m = this.profile.member(id);
    if (!m) return;
    if (addExp(w.content, m, amount) > 0) {
      this.party.refreshStats(w.content, this.profile);
      this.emit(w, 'levelUp', m.level, 0, 0, id);
    }
  }

  // ------------------------------------------------------------------ quests

  startQuest(w: World, id: string): void {
    const p = this.profile;
    if (p.quest(id)) return;
    const q = new QuestProgress(id);
    p.quests.push(q);
    if (!p.tracked || p.quest(p.tracked)?.done) p.tracked = id;
    this.emit(w, 'quest', 0, QUEST_START, 0, id);
    this.beginStep(w, q, w.content.quest(id));
  }

  /**
   * Objective progress: `type` happened with `target` (an enemy killed, a room entered, an NPC talked to, a chest
   * opened; for 'collect' the target is the item whose count changed). Every active quest whose current step waits
   * for it advances.
   */
  progress(w: World, type: string, target: string, amount = 1): void {
    const quests = this.profile.quests;
    for (let i = 0; i < quests.length; i++) {
      const q = quests[i];
      if (q.done) continue;
      const def = w.content.quest(q.id);
      const o = def.steps[q.step].objective;
      if (o.type !== type || o.targets.indexOf(target) < 0) continue;
      if (type === 'collect') q.count = this.profile.count(o.targets[0]);
      else q.count += amount;
      if (q.count >= o.count) this.completeStep(w, q, def);
    }
  }

  /** A step starts: objectives already met (items owned, room already entered) complete at once. */
  private beginStep(w: World, q: QuestProgress, def: QuestDef): void {
    q.count = 0;
    const o = def.steps[q.step].objective;
    if (o.type === 'collect') q.count = this.profile.count(o.targets[0]);
    else if (o.type === 'enter' && o.targets.indexOf(w.room.id) >= 0) q.count = o.count;
    if (q.count >= o.count) this.completeStep(w, q, def);
  }

  private completeStep(w: World, q: QuestProgress, def: QuestDef): void {
    const step = def.steps[q.step];
    q.step++;
    q.count = 0;
    this.run(step.onComplete, w);
    if (q.step >= def.steps.length) {
      q.done = true;
      this.emit(w, 'quest', q.step, QUEST_DONE, 0, q.id);
      this.run(def.rewards, w);
      if (this.profile.tracked === q.id) this.profile.tracked = '';
      if (def.next) this.startQuest(w, def.next);
      else if (!this.profile.tracked) this.trackNext();
      return;
    }
    this.emit(w, 'quest', q.step, QUEST_STEP, 0, q.id);
    this.beginStep(w, q, def);
  }

  private trackNext(): void {
    for (const q of this.profile.quests) {
      if (!q.done) {
        this.profile.tracked = q.id;
        return;
      }
    }
  }

  // ------------------------------------------------------------------ world objects

  /** Whether `o` exists for this player (chests: not opened yet and their conditions hold). */
  objectVisible(o: WorldObject, content: ContentDB): boolean {
    if (o.kind === 'pickup') return !isPickedUp(this.profile, o, content.pickup(o.defId));
    if (o.kind === 'npc') {
      const cond = content.npc(o.defId).if;
      return !cond || this.test(cond, content);
    }
    if (o.kind !== 'chest') return true;
    if (this.profile.hasFlag(chestFlag(o.defId))) return false;
    return this.test(content.chest(o.defId).if, content);
  }

  /** Walked over a pickup: its actions run, the placement is marked collected. */
  pickUp(w: World, o: WorldObject): void {
    if (this.busy || !this.objectVisible(o, w.content)) return;
    const def = w.content.pickup(o.defId);
    this.profile.picked.set(pickedKey(o), this.profile.playTicks);
    this.emit(w, 'pickup', 0, 0, o.id, def.id, o.x, o.y);
    this.run(def.actions, w);
  }

  /** First touch of a waypoint: it becomes a fast-travel target. True if it was new. */
  attune(w: World, o: WorldObject): boolean {
    const flag = waypointFlag(o.defId);
    if (this.profile.hasFlag(flag)) return false;
    this.profile.setFlag(flag);
    this.emit(w, 'attune', 0, 0, o.id, o.defId, o.x, o.y);
    return true;
  }

  isAttuned(waypoint: string): boolean {
    return this.profile.hasFlag(waypointFlag(waypoint));
  }

  /** Talks to an NPC / opens a chest. */
  interact(w: World, o: WorldObject): void {
    if (this.busy || !this.objectVisible(o, w.content)) return;
    if (o.kind === 'lever') {
      const def = w.content.lever(o.defId);
      const cur = this.profile.vars.get(def.var) ?? 0;
      if (def.once && cur >= 1) return;
      const next = cur >= 1 ? 0 : 1;
      this.profile.vars.set(def.var, next);
      this.emit(w, 'lever', next, 0, o.id, def.id, o.x, o.y);
      this.progress(w, 'interact', def.id);
      return;
    }
    if (o.kind === 'waypoint' || o.kind === 'pickup') return;
    if (o.kind === 'chest') {
      const def = w.content.chest(o.defId);
      this.profile.setFlag(chestFlag(def.id));
      this.emit(w, 'chest', 0, 0, o.id, def.id, o.x, o.y);
      this.run(def.actions, w);
      this.progress(w, 'interact', def.id);
      return;
    }
    const npc = w.content.npc(o.defId);
    for (const d of npc.dialogues) {
      if (!this.test(d.if, w.content)) continue;
      const def = w.content.dialogue(d.dialogue);
      this.dialogue = new DialogueState(def, npc.id, o.id, def.nodes[0]);
      this.emit(w, 'dialogue', 0, 1, o.id, def.id);
      this.enterNode(w, def.nodes[0]);
      return;
    }
  }

  // ------------------------------------------------------------------ dialogue

  private enterNode(w: World, node: DialogueNodeDef | null): void {
    let n = node;
    for (let jumps = 0; n && jumps < MAX_JUMPS; jumps++) {
      const d = this.dialogue;
      if (!d) return;
      this.run(n.actions, w);
      if (this.dialogue !== d) return;
      if (n.text) {
        d.node = n;
        d.choices.length = 0;
        for (const c of n.choices ?? []) if (this.test(c.if, w.content)) d.choices.push(c);
        this.emit(w, 'dialogue', 0, 0, d.objectId, d.def.id);
        return;
      }
      let next = n.next;
      for (const b of n.branches ?? []) {
        if (this.test(b.if, w.content)) {
          next = b.next;
          break;
        }
      }
      n = findNode(d.def, next);
    }
    this.endDialogue(w);
  }

  private endDialogue(w: World): void {
    const d = this.dialogue;
    if (!d) return;
    this.dialogue = null;
    this.emit(w, 'dialogue', 0, 2, d.objectId, d.def.id);
    this.progress(w, 'talk', d.npc);
  }

  // ------------------------------------------------------------------ commands

  apply(w: World, c: Command): void {
    switch (c.type) {
      case 'advance': {
        const d = this.dialogue;
        if (!d) return this.deny(w, 'no dialogue');
        if (d.choices.length > 0) return this.deny(w, 'pick a choice');
        this.enterNode(w, findNode(d.def, d.node.next));
        return;
      }
      case 'choose': {
        const d = this.dialogue;
        if (!d || c.a < 0 || c.a >= d.choices.length) return this.deny(w, 'no such choice');
        this.enterNode(w, findNode(d.def, d.choices[c.a].next));
        return;
      }
      case 'closeShop':
        this.shop = '';
        return;
      case 'buy':
        return this.buy(w, c.item, c.a);
      case 'sell':
        return this.sell(w, c.item, c.a);
      case 'use':
        return this.use(w, c.item, c.member);
      case 'equip':
        return this.equip(w, c.member, c.a);
      case 'levelUp':
        return this.levelUp(w, c.member, c.item, c.a);
      case 'ascend':
        return this.ascend(w, c.member);
      case 'learnTalent':
        return this.learnTalent(w, c.member, c.item);
      case 'resetTalents':
        return this.resetTalents(w, c.member);
      case 'upgradeWeapon':
        return this.upgradeWeapon(w, c.a);
      case 'track':
        if (c.item === '' || this.profile.quest(c.item)) this.profile.tracked = c.item;
        return;
      case 'setParty':
        return this.setParty(w, c.party);
      case 'travel':
        if (this.busy) return this.deny(w, 'busy');
        if (!w.content.waypoints.has(c.item) || !this.isAttuned(c.item)) return this.deny(w, 'waypoint not attuned');
        w.travel(this.party, c.item);
        return;
    }
    this.deny(w, `unknown command '${c.type}'`);
  }

  // ------------------------------------------------------------------ roster and formation

  /** Max characters in a party (the field one + two to switch to). */
  static readonly PARTY_SIZE = 3;

  /** A character joins the roster (and the party while it has room). */
  private recruit(w: World, id: string): void {
    const p = this.profile;
    if (p.member(id)) return;
    // joins at the roster's best level / ascension (a mid-game recruit at Lv. 1 would never be played)
    let level = 1;
    let ascension = 0;
    for (const o of p.members) {
      if (o.level > level) level = o.level;
      if (o.ascension > ascension) ascension = o.ascension;
    }
    const m = p.addMember(w.content, id);
    m.level = level;
    m.ascension = ascension;
    const joins = p.party.length < PartyRpg.PARTY_SIZE;
    if (joins) {
      p.party.push(id);
      w.reformParty(this.party, p);
    }
    this.emit(w, 'recruit', 0, joins ? 1 : 0, 0, id);
  }

  /** True while the field character rests at the room's shrine or a waypoint (formation changes happen there). */
  atRest(w: World): boolean {
    const a = this.party.field;
    const s = w.room.shrine;
    if (s && Math.abs(a.x - s.x) < 3 && Math.abs(a.y - s.y) < 2) return true;
    for (const o of w.objects) if (o.kind === 'waypoint' && Math.abs(a.x - o.x) < 3 && Math.abs(a.y - o.y) < 2) return true;
    return false;
  }

  /** New party (1..PARTY_SIZE distinct owned characters, field one first), only at a rest point. */
  private setParty(w: World, ids: string[]): void {
    if (this.busy) return this.deny(w, 'busy');
    if (!this.atRest(w)) return this.deny(w, 'Change the party at a rest shrine or a waypoint.');
    if (ids.length < 1 || ids.length > PartyRpg.PARTY_SIZE) return this.deny(w, 'a party has 1 to 3 characters');
    for (let i = 0; i < ids.length; i++) {
      if (!this.profile.member(ids[i])) return this.deny(w, 'not in the roster');
      if (ids.indexOf(ids[i]) !== i) return this.deny(w, 'twice in the party');
    }
    const p = this.profile.party;
    p.length = 0;
    for (const id of ids) p.push(id);
    w.reformParty(this.party, this.profile);
    this.emit(w, 'formation');
  }

  private deny(w: World, reason: string): void {
    this.emit(w, 'denied', 0, 0, 0, reason);
  }

  private buy(w: World, item: string, count: number): void {
    if (!this.shop) return this.deny(w, 'no shop open');
    const entry = w.content.shop(this.shop).stock.find((s) => s.item === item);
    if (!entry || count < 1) return this.deny(w, 'not sold here');
    const cost = entry.price * count;
    if (this.profile.gold < cost) return this.deny(w, 'not enough gold');
    this.addGold(w, -cost);
    this.give(w, item, count);
  }

  private sell(w: World, item: string, count: number): void {
    if (!this.shop) return this.deny(w, 'no shop open');
    const def = w.content.items.get(item);
    if (!def || def.value <= 0 || def.category === 'quest' || def.weapon) return this.deny(w, "can't sell that");
    const n = Math.min(count, this.profile.count(item));
    if (n < 1) return this.deny(w, 'none to sell');
    this.take(w, item, n);
    this.addGold(w, def.value * n);
  }

  private use(w: World, item: string, member: string): void {
    const def = w.content.items.get(item);
    const c = def?.consumable;
    if (!def || !c) return this.deny(w, "can't use that");
    if (this.profile.count(item) < 1) return this.deny(w, 'none left');
    const a = this.party.memberById(member);
    if (!a) return this.deny(w, 'not in the party');
    if (a.dead && !c.revive) return this.deny(w, 'fallen');
    if (!a.dead && a.hp >= a.maxHp) return this.deny(w, 'already healthy');
    this.take(w, item, 1);
    this.party.heal(w, a, Math.round(a.maxHp * c.heal + c.healFlat));
  }

  private equip(w: World, member: string, uid: number): void {
    const m = this.profile.member(member);
    const wp = this.profile.weapon(uid);
    if (!m || !wp) return this.deny(w, 'no such weapon / member');
    const type = w.content.item(wp.item).weapon!.type;
    if (type !== w.content.character(member).weaponType) return this.deny(w, 'wrong weapon type');
    // swapping with another holder keeps everyone armed
    const holder = this.profile.holderOf(uid);
    if (holder && holder !== m) holder.weapon = m.weapon;
    m.weapon = uid;
    this.party.refreshStats(w.content, this.profile);
  }

  private levelUp(w: World, member: string, book: string, count: number): void {
    const m = this.profile.member(member);
    const def = w.content.items.get(book);
    if (!m || !def?.exp) return this.deny(w, 'not an experience item');
    if (m.level >= levelCap(w.content, m)) return this.deny(w, 'level cap: ascend first');
    const n = Math.min(count, this.profile.count(book));
    if (n < 1) return this.deny(w, 'none left');
    this.take(w, book, n);
    this.expTo(w, member, def.exp * n);
  }

  private ascend(w: World, member: string): void {
    const m = this.profile.member(member);
    const asc = w.content.progression.ascensions;
    if (!m || m.ascension >= asc.length) return this.deny(w, 'no ascension left');
    const a = asc[m.ascension];
    if (m.level < a.level) return this.deny(w, `reach level ${a.level} first`);
    if (this.profile.gold < a.gold) return this.deny(w, 'not enough gold');
    for (const it of a.items) if (this.profile.count(it.item) < it.count) return this.deny(w, 'missing materials');
    this.addGold(w, -a.gold);
    for (const it of a.items) this.take(w, it.item, it.count);
    m.ascension++;
    this.party.refreshStats(w.content, this.profile);
    this.emit(w, 'levelUp', m.level, 1, 0, member);
  }

  private learnTalent(w: World, member: string, id: string): void {
    const m = this.profile.member(member);
    if (!m) return this.deny(w, 'no such member');
    const why = learnBlocker(w.content, m, id);
    if (why) return this.deny(w, why);
    m.talents.push(id);
    this.party.refreshStats(w.content, this.profile);
    this.emit(w, 'talent', 0, 0, 0, id);
  }

  private resetTalents(w: World, member: string): void {
    const m = this.profile.member(member);
    if (!m || m.talents.length === 0) return this.deny(w, 'no talents to reset');
    const gold = talentResetGold(w.content);
    if (this.profile.gold < gold) return this.deny(w, 'not enough gold');
    this.addGold(w, -gold);
    m.talents.length = 0;
    this.party.refreshStats(w.content, this.profile);
    this.emit(w, 'talent', 0, 1, 0, member);
  }

  private upgradeWeapon(w: World, uid: number): void {
    const wp = this.profile.weapon(uid);
    if (!wp) return this.deny(w, 'no such weapon');
    const item = w.content.item(wp.item);
    if (wp.level >= weaponMaxLevel(w.content, item)) return this.deny(w, 'weapon at its highest level');
    const gold = weaponUpgradeGold(w.content, wp.level);
    const items = weaponUpgradeItems(w.content, wp.level);
    if (this.profile.gold < gold) return this.deny(w, 'not enough gold');
    for (const it of items) if (this.profile.count(it.item) < it.count) return this.deny(w, 'missing materials');
    this.addGold(w, -gold);
    for (const it of items) this.take(w, it.item, it.count);
    wp.level++;
    this.party.refreshStats(w.content, this.profile);
    this.emit(w, 'upgrade', wp.level, 0, uid, wp.item);
  }

  // ------------------------------------------------------------------ helpers

  private emit(w: World, type: 'loot' | 'itemLost' | 'gold' | 'exp' | 'levelUp' | 'quest' | 'dialogue' | 'chest' | 'shop' | 'denied' | 'lever' | 'pickup' | 'attune' | 'talent' | 'upgrade' | 'recruit' | 'formation', amount = 0, flags = 0, target = 0, text = '', x = 0, y = 0): void {
    const f = this.party.field;
    w.events.emit(new SimEvent(type, f.id, target, x || f.x, y || f.y, amount, flags, text));
  }
}

export function chestFlag(id: string): string {
  return `opened:${id}`;
}

export function waypointFlag(id: string): string {
  return `waypoint:${id}`;
}

export function findNode(def: DialogueDef, id: string): DialogueNodeDef | null {
  if (!id) return null;
  for (const n of def.nodes) if (n.id === id) return n;
  return null;
}
