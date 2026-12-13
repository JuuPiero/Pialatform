import { MonoBehaviour, Sprite, field, serializable } from '@pia/core';

/** A presentation key (ItemDef.icon, NpcDef.art, a menu tab) and its sprite. */
@serializable
export class KeyedSprite {
  key = '';
  @field(Sprite) sprite: Sprite | null = null;
}

/**
 * Sprites the RPG screens look up by content key: item icons (ItemDef.icon), dialogue portraits (NpcDef.art) and
 * small icons ('gold', 'exp'). Content never names assets; this table is the only bridge.
 */
export class RpgArt extends MonoBehaviour {
  @field({ type: KeyedSprite, array: true }) icons: KeyedSprite[] = [];
  @field({ type: KeyedSprite, array: true }) portraits: KeyedSprite[] = [];

  icon(key: string): Sprite | null {
    return find(this.icons, key);
  }

  portrait(key: string): Sprite | null {
    return find(this.portraits, key);
  }
}

function find(list: KeyedSprite[], key: string): Sprite | null {
  for (const e of list) if (e && e.key === key) return e.sprite;
  return null;
}
