import { MonoBehaviour, Time, field } from '@pia/core';
import { Light2D } from 'com.pia.urp';

/** Gentle flame flicker of a Light 2D: intensity and radius wobble around their authored values (two sines + noise). */
export class LightFlicker extends MonoBehaviour {
  @field(Light2D) light: Light2D | null = null;
  /** Relative wobble of the intensity / outer radius (0.1 = ±10 %). */
  intensityAmount = 0.12;
  radiusAmount = 0.04;
  speed = 1;

  private _intensity = 1;
  private _radius = 1;
  private _phase = 0;

  start(): void {
    this.light ??= this.getComponent(Light2D);
    if (this.light) {
      this._intensity = this.light.intensity;
      this._radius = this.light.pointLightOuterRadius;
    }
    this._phase = this.transform.position.x * 1.7; // lamps next to each other don't pulse together
  }

  update(): void {
    const l = this.light;
    if (!l) return;
    const t = Time.time * this.speed + this._phase;
    const n = Math.sin(t * 7.3) * 0.5 + Math.sin(t * 13.1 + 1.3) * 0.3 + Math.sin(t * 29.7 + 4.1) * 0.2;
    l.intensity = this._intensity * (1 + n * this.intensityAmount);
    l.pointLightOuterRadius = this._radius * (1 + n * this.radiusAmount);
  }
}
