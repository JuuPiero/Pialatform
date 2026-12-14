import { Color, GameObject, MonoBehaviour, Vector2, Vector3 } from '@pia/core';
import { TextMeshPro } from 'com.pia.textmeshpro';
import type { World } from '../../Sim/world/World';
import type { GameRoot } from '../GameRoot';

/**
 * Co-op name tags (Docs/GameDesign.md §9 phase 5): "P1".."P4" over every player's field character, in the slot's
 * color, shown only while more than one party is in the world. One pooled TextMeshPro per tag.
 */
export class PlayerTags extends MonoBehaviour {
  /** Slot colors, P1..P4. */
  colors: Color[] = [new Color(0.45, 0.85, 1, 1), new Color(1, 0.62, 0.35, 1), new Color(0.55, 1, 0.5, 1), new Color(1, 0.5, 0.85, 1)];
  /** Height above the actor's head (units). */
  height = 0.8;
  fontSize = 4.5;
  sortingOrder = 41;
  /** Own slot (-1 = none): its tag is drawn dimmer so the others stand out. */
  ownSlot = -1;

  private readonly _tags: TextMeshPro[] = [];
  private readonly _pos = new Vector3();
  private readonly _color = new Color(1, 1, 1, 1);

  present(world: World, root: GameRoot): void {
    let used = 0;
    if (world.parties.length > 1) {
      for (const party of world.parties) {
        const a = party.members[party.active];
        if (!a || a.dead) continue;
        const view = root.viewOf(a.id);
        if (!view) continue;
        const tag = this.tagAt(used++);
        const label = `P${party.slot + 1}`;
        if (tag.text !== label) tag.text = label;
        const c = this.colors.length ? this.colors[party.slot % this.colors.length] : this._color;
        this._color.set(c.r, c.g, c.b, party.slot === this.ownSlot ? 0.55 : 1);
        if (!tag.color.equals(this._color)) tag.color = this._color.clone();
        const p = view.transform.position;
        this._pos.set(p.x, p.y + a.h + this.height, 0);
        tag.transform.position = this._pos;
      }
    }
    for (let i = used; i < this._tags.length; i++) if (this._tags[i].gameObject.activeSelf) this._tags[i].gameObject.setActive(false);
  }

  private tagAt(i: number): TextMeshPro {
    let t = this._tags[i];
    if (!t) {
      const go = new GameObject(`Player Tag ${i}`);
      go.transform.parent = this.transform;
      t = go.addComponent(TextMeshPro);
      t.fontSize = this.fontSize;
      t.fontStyle = 1;
      t.rectSize = new Vector2(3, 1);
      t.horizontalAlignment = 'Center';
      t.verticalAlignment = 'Middle';
      t.textWrappingMode = 'NoWrap';
      t.sortingOrder = this.sortingOrder;
      this._tags.push(t);
    }
    if (!t.gameObject.activeSelf) t.gameObject.setActive(true);
    return t;
  }
}
