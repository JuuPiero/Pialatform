import { PlayerPrefs } from '@pia/core';
import type { ContentDB } from '../../Sim/content/ContentDB';
import { Profile, type SaveData } from '../../Sim/rpg/Profile';

/** PlayerPrefs key of the save slot. */
const KEY = 'lumera.save.0';

/**
 * The offline save (one slot) in PlayerPrefs: the Profile as JSON. The Sim decides what a profile holds and how an
 * old save is read (Profile.fromJSON); this only stores the text.
 */
export class SaveStore {
  /** Called after every successful save (GameRoot: the cloud copy, when signed in). */
  static onSaved: ((profile: Profile) => void) | null = null;

  static get exists(): boolean {
    return PlayerPrefs.hasKey(KEY);
  }

  /** Writes the profile (returns false when storage refused it). */
  static save(profile: Profile): boolean {
    try {
      PlayerPrefs.setString(KEY, JSON.stringify(profile.toJSON()));
      PlayerPrefs.save();
      SaveStore.onSaved?.(profile);
      return true;
    } catch (e) {
      console.error(`[Lumera] save failed: ${String(e)}`);
      return false;
    }
  }

  /** The saved profile, or null when there is none / it can't be read (logged). */
  static load(content: ContentDB): Profile | null {
    const text = PlayerPrefs.getString(KEY, '');
    if (!text) return null;
    try {
      return Profile.fromJSON(JSON.parse(text) as SaveData, content);
    } catch (e) {
      console.error(`[Lumera] save unreadable: ${String(e)}`);
      return null;
    }
  }

  static erase(): void {
    PlayerPrefs.deleteKey(KEY);
  }
}
