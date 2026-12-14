import { CanvasGroup, GameObject, Image, MonoBehaviour, Sprite, Time, field, instantiate } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf, trMessage } from '../i18n/Loc';
import type { ContentDB } from '../../Sim/content/ContentDB';
import { QUEST_DONE, QUEST_START, type SimEvent } from '../../Sim/core/events';
import type { RpgArt } from './RpgArt';
import { GOLD_COLOR, itemName } from './rpgText';

class Toast {
  constructor(
    readonly go: GameObject,
    public age = 0,
  ) {}
}

/**
 * Short notices stacked at the left (Vertical Layout Group): items and gold gained, experience, level ups, quest
 * updates, a closed path, a refused command. Driven by the Sim's events; each row lives `lifetime` seconds.
 * Rows are copies of a template (an Image icon + a TextMeshProUGUI), reused.
 */
export class Toasts extends MonoBehaviour {
  @field('gameObject') template: GameObject | null = null;
  lifetime = 3.2;
  fadeTime = 0.4;
  /** Rows shown at once (the oldest goes first). */
  maxRows = 6;

  private readonly _live: Toast[] = [];
  private readonly _free: GameObject[] = [];

  awake(): void {
    this.template?.setActive(false);
  }

  /** Turns this frame's events of the local party into notices. */
  present(events: readonly SimEvent[], content: ContentDB, art: RpgArt | null): void {
    for (const e of events) {
      switch (e.type) {
        case 'loot': {
          const item = content.items.get(e.text);
          if (item) this.push(`${itemName(item)}  ×${e.amount}`, art?.icon(item.icon) ?? null);
          break;
        }
        case 'gold':
          if (e.amount > 0) this.push(trf('{0} gold', `<color=${GOLD_COLOR}>+${e.amount}</color>`), art?.icon('gold') ?? null);
          break;
        case 'exp':
          this.push(`+${e.amount} EXP`, art?.icon('exp') ?? null);
          break;
        case 'levelUp': {
          const name = content.characters.get(e.text)?.name ?? e.text;
          this.push(e.flags & 1 ? trf('{0} ascended!', name) : trf('{0} reached {1}', name, `<color=${GOLD_COLOR}>${trf('Lv. {0}', `${e.amount}`)}</color>`), null);
          break;
        }
        case 'talent': {
          if (e.flags & 1) {
            this.push(trf("{0}'s talents were reset", content.characters.get(e.text)?.name ?? e.text), null);
            break;
          }
          for (const c of content.characters.values()) {
            const t = c.talents?.find((x) => x.id === e.text);
            if (t) this.push(trf('{0} learned {1}', c.name, `<color=${GOLD_COLOR}>${t.name}</color>`), null);
          }
          break;
        }
        case 'upgrade': {
          const item = content.items.get(e.text);
          if (item) this.push(trf('{0} reached {1}', itemName(item), `<color=${GOLD_COLOR}>${trf('Lv. {0}', `${e.amount}`)}</color>`), art?.icon(item.icon) ?? null);
          break;
        }
        case 'quest': {
          const q = content.quests.get(e.text);
          if (!q) break;
          if (e.flags & QUEST_START) this.push(trf('New quest: {0}', `<color=${GOLD_COLOR}>${q.name}</color>`), null);
          else if (e.flags & QUEST_DONE) this.push(trf('Quest complete: {0}', `<color=${GOLD_COLOR}>${q.name}</color>`), null);
          break;
        }
        case 'recruit': {
          const name = content.characters.get(e.text)?.name ?? e.text;
          const who = `<color=${GOLD_COLOR}>${name}</color>`;
          this.push(e.flags & 1 ? trf('{0} joined the party!', who) : trf('{0} joined the roster (change the party at a shrine)', who), null);
          break;
        }
        case 'formation':
          this.push(tr('Party formation changed'), null);
          break;
        case 'blocked':
        case 'denied':
          if (e.text) this.push(`<color=#ff9a8a>${trMessage(e.text)}</color>`, null);
          break;
      }
    }
    this.tick(Time.unscaledDeltaTime);
  }

  push(text: string, icon: Sprite | null): void {
    const go = this.take();
    if (!go) return;
    const label = go.getComponentInChildren(TextMeshProUGUI);
    if (label) label.text = text;
    const img = go.getComponentsInChildren(Image).find((i) => i.gameObject !== go) ?? null;
    if (img) {
      img.gameObject.setActive(icon !== null);
      if (icon) img.sprite = icon;
    }
    go.transform.setAsLastSibling();
    this._live.push(new Toast(go));
    while (this._live.length > this.maxRows) this.retire(0);
  }

  private take(): GameObject | null {
    const reused = this._free.pop();
    if (reused) {
      reused.setActive(true);
      return reused;
    }
    const t = this.template;
    if (!t) return null;
    const go = instantiate(t, t.transform.parent);
    go.setActive(true);
    return go;
  }

  private retire(i: number): void {
    const t = this._live[i];
    this._live.splice(i, 1);
    t.go.setActive(false);
    this._free.push(t.go);
  }

  private tick(dt: number): void {
    for (let i = this._live.length - 1; i >= 0; i--) {
      const t = this._live[i];
      t.age += dt;
      if (t.age >= this.lifetime) {
        this.retire(i);
        continue;
      }
      const g = t.go.getComponent(CanvasGroup);
      if (g) g.alpha = Math.min(1, t.age / 0.15, (this.lifetime - t.age) / this.fadeTime);
    }
  }
}
