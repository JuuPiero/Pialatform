import { Application, RuntimePlatform } from '@pia/core';
import { Gamepad } from 'com.pia.inputsystem';

/**
 * Gamepad rumble for hits / ultimates (web + desktop + Android with a pad; the 3DS has no motors — the branch is
 * compiled out there). A pulse sets both motors and is stopped by `update` when its time runs out; a stronger
 * pulse replaces a weaker running one. `intensity` = Settings ▸ Vibration.
 */
export class Haptics {
  static intensity = 1;
  private static _left = 0;
  private static _strength = 0;

  /** Rumbles for `seconds`: `low` = the heavy motor, `high` = the light one (0..1). */
  static pulse(low: number, high: number, seconds: number): void {
    const k = Haptics.intensity;
    if (k <= 0) return;
    const strength = Math.max(low, high);
    if (Haptics._left > 0 && strength < Haptics._strength) return;
    if (Application.platform !== RuntimePlatform.Nintendo3DS) {
      const pad = Gamepad.current;
      if (!pad) return;
      pad.setMotorSpeeds(Math.min(1, low * k), Math.min(1, high * k));
    }
    Haptics._left = seconds;
    Haptics._strength = strength;
  }

  /** Per frame: stops the rumble when the pulse is over. */
  static update(dt: number): void {
    if (Haptics._left <= 0) return;
    Haptics._left -= dt;
    if (Haptics._left > 0) return;
    Haptics._strength = 0;
    if (Application.platform !== RuntimePlatform.Nintendo3DS) Gamepad.current?.resetHaptics();
  }
}
