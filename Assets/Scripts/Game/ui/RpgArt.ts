import { Color, MonoBehaviour, Sprite, field, serializable } from '@pia/core';
import { AuraMarkers } from '../view/AuraMarkers';

/** A presentation key (ItemDef.icon, NpcDef.art, a menu tab) and its sprite. */
@serializable
export class KeyedSprite {
  key = '';
  @field(Sprite) sprite: Sprite | null = null;
}

/**
 * Sprites the RPG screens look up by content key: item icons (ItemDef.icon), portraits (NpcDef.art, and the party's
 * character ids) and small icons ('gold', 'exp'); element marks / colors come from the AuraMarkers. Content never
 * names assets; this table is the only bridge.
 */
export class RpgArt extends MonoBehaviour {
  @field({ type: KeyedSprite, array: true }) icons: KeyedSprite[] = [];
  @field({ type: KeyedSprite, array: true }) portraits: KeyedSprite[] = [];
  @field(AuraMarkers) markers: AuraMarkers | null = null;

  private readonly _white = new Color(1, 1, 1, 1);

  icon(key: string): Sprite | null {
    return find(this.icons, key);
  }

  portrait(key: string): Sprite | null {
    return find(this.portraits, key);
  }

  elementIcon(element: string): Sprite | null {
    return this.markers?.elements.find((e) => e.element === element)?.icon ?? null;
  }

  elementColor(element: string): Color {
    const markers = this.markers;
    return markers ? markers.colorOf(element) : this._white;
  }
}

function find(list: KeyedSprite[], key: string): Sprite | null {
  for (const e of list) if (e && e.key === key) return e.sprite;
  return null;
}
