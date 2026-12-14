import { PlayerPrefs } from '@pia/core';

const KEY = 'lumera.hints';

/**
 * Tutorial hints already shown on this device (PlayerPrefs `lumera.hints`, ids joined by ','). Cleared by a New
 * Game so a new player sees them again.
 */
export class HintLog {
  private static readonly _seen: string[] = [];
  private static _loaded = false;

  static has(id: string): boolean {
    HintLog.load();
    return HintLog._seen.indexOf(id) >= 0;
  }

  static mark(id: string): void {
    if (HintLog.has(id)) return;
    HintLog._seen.push(id);
    HintLog.save();
  }

  static reset(): void {
    HintLog.load();
    HintLog._seen.length = 0;
    HintLog.save();
  }

  private static save(): void {
    PlayerPrefs.setString(KEY, HintLog._seen.join(','));
    PlayerPrefs.save();
  }

  private static load(): void {
    if (HintLog._loaded) return;
    HintLog._loaded = true;
    for (const id of PlayerPrefs.getString(KEY, '').split(',')) if (id) HintLog._seen.push(id);
  }
}
