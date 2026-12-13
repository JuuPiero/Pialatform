import { Color, GameObject, Material, MonoBehaviour, Sprite, SpriteRenderer, Time, Vector3, field, serializable } from '@pia/core';
import type { World } from '../../Sim/world/World';
import type { GameRoot } from '../GameRoot';

/** The look of one element: its mark (icon) and color (reaction texts, HUD). */
@serializable
export class ElementArt {
  element = '';
  @field(Sprite) icon: Sprite | null = null;
  color = new Color(1, 1, 1, 1);
}

/**
 * Element marks floating over marked actors (Docs/GameDesign.md §3.3: an aura stays a few seconds; innate auras
 * never fade). One pooled sprite per marked actor, placed over its view; blinks during the last second.
 */
export class AuraMarkers extends MonoBehaviour {
  @field({ type: ElementArt, array: true }) elements: ElementArt[] = [];
  /** Unlit material so marks read clearly in dark rooms (empty = the default sprite material). */
  @field(Material) material: Material | null = null;
  /** Height above the actor's head (units). */
  height = 0.45;
  sortingOrder = 40;

  private readonly _marks: SpriteRenderer[] = [];
  private readonly _pos = new Vector3();
  private readonly _color = new Color(1, 1, 1, 1);

  /** Color of an element ('' / unknown = white). */
  colorOf(element: string): Color {
    return this.elements.find((e) => e.element === element)?.color ?? this._color.set(1, 1, 1, 1);
  }

  present(world: World, root: GameRoot): void {
    let used = 0;
    const t = Time.time;
    for (const a of world.actors) {
      if (!a.aura || a.dead || a.isProjectile) continue;
      const view = root.viewOf(a.id);
      const art = this.elements.find((e) => e.element === a.aura);
      if (!view || !art?.icon) continue;
      const mark = this.mark(used++);
      if (mark.sprite !== art.icon) mark.sprite = art.icon;
      const p = view.transform.position;
      this._pos.set(p.x, p.y + a.h + this.height + Math.sin(t * 4 + a.id) * 0.05, 0);
      mark.transform.position = this._pos;
      const fading = a.auraTicks > 0 && a.auraTicks < 60;
      mark.enabled = !fading || ((a.auraTicks >> 3) & 1) === 0;
    }
    for (let i = used; i < this._marks.length; i++) if (this._marks[i].gameObject.activeSelf) this._marks[i].gameObject.setActive(false);
  }

  private mark(i: number): SpriteRenderer {
    let m = this._marks[i];
    if (!m) {
      const go = new GameObject(`Aura Mark ${i}`);
      go.transform.parent = this.transform;
      m = go.addComponent(SpriteRenderer);
      m.sortingOrder = this.sortingOrder;
      if (this.material) m.sharedMaterials = [this.material];
      this._marks.push(m);
    }
    if (!m.gameObject.activeSelf) m.gameObject.setActive(true);
    return m;
  }
}
