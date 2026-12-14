import { PlayerPrefs } from '@pia/core';

/** One option of the Settings screen: its choices are `steps` values from `min` to `max` (inclusive). */
export class SettingDef {
  constructor(
    readonly key: string,
    readonly label: string,
    /** The values it can take, in order. */
    readonly values: number[],
    /** How each value reads ("80%", "On"...). */
    readonly names: string[],
    readonly fallback: number,
  ) {}
}

const PERCENT = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const PERCENT_NAMES = ['Off', '10%', '20%', '30%', '40%', '50%', '60%', '70%', '80%', '90%', '100%'];

/**
 * Player options (Settings screen): audio volumes, camera shake, screen flash, vibration, damage numbers. Stored in
 * PlayerPrefs as `lumera.settings.<key>` (numbers), shared by every save slot, applied by GameRoot each time they
 * change (`version` bumps).
 */
export class GameSettings {
  static readonly defs: SettingDef[] = [
    new SettingDef('music', 'Music volume', PERCENT, PERCENT_NAMES, 0.8),
    new SettingDef('sfx', 'Sound effects', PERCENT, PERCENT_NAMES, 1),
    new SettingDef('shake', 'Screen shake', [0, 0.5, 1], ['Off', 'Low', 'Full'], 1),
    new SettingDef('flash', 'Screen flash', [0, 0.5, 1], ['Off', 'Soft', 'Full'], 1),
    new SettingDef('vibration', 'Vibration', [0, 0.5, 1], ['Off', 'Low', 'Full'], 1),
    new SettingDef('numbers', 'Damage numbers', [0, 1], ['Off', 'On'], 1),
    new SettingDef('hints', 'Tutorial hints', [0, 1], ['Off', 'On'], 1),
    new SettingDef('language', 'Language', [0, 1], ['English', 'Tiếng Việt'], 0),
  ];

  /** Bumps on every change (readers compare it to apply once). */
  static version = 0;
  private static readonly _values = new Map<string, number>();
  private static _loaded = false;

  /** A setting's value (its default before the player changed it). */
  static get(key: string): number {
    GameSettings.load();
    const v = GameSettings._values.get(key);
    return v !== undefined ? v : 0;
  }

  /** Index of the setting's value among its choices. */
  static indexOf(def: SettingDef): number {
    const v = GameSettings.get(def.key);
    let best = 0;
    for (let i = 1; i < def.values.length; i++) if (Math.abs(def.values[i] - v) < Math.abs(def.values[best] - v)) best = i;
    return best;
  }

  /** Moves a setting `delta` choices (clamped) and saves it. */
  static step(def: SettingDef, delta: number): void {
    const i = Math.max(0, Math.min(def.values.length - 1, GameSettings.indexOf(def) + delta));
    GameSettings.set(def.key, def.values[i]);
  }

  /** Next choice, wrapping (a tap on a row). */
  static cycle(def: SettingDef): void {
    const i = (GameSettings.indexOf(def) + 1) % def.values.length;
    GameSettings.set(def.key, def.values[i]);
  }

  static set(key: string, value: number): void {
    GameSettings.load();
    if (GameSettings._values.get(key) === value) return;
    GameSettings._values.set(key, value);
    PlayerPrefs.setFloat(`lumera.settings.${key}`, value);
    PlayerPrefs.save();
    GameSettings.version++;
  }

  /** Back to every default. */
  static reset(): void {
    for (const d of GameSettings.defs) GameSettings.set(d.key, d.fallback);
  }

  private static load(): void {
    if (GameSettings._loaded) return;
    GameSettings._loaded = true;
    for (const d of GameSettings.defs) GameSettings._values.set(d.key, PlayerPrefs.getFloat(`lumera.settings.${d.key}`, d.fallback));
    GameSettings.version++;
  }
}
