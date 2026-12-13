import type { PickupDef } from '../content/types';
import { SIM_HZ } from '../core/math';
import type { WorldObject } from '../world/WorldObject';
import type { Profile } from './Profile';

/** Profile key of a pickup placement. */
export function pickedKey(o: WorldObject): string {
  return o.place;
}

/** Collected and not grown back yet (`respawn` seconds of play; 0 = gone for good). */
export function isPickedUp(profile: Profile, o: WorldObject, def: PickupDef): boolean {
  const t = profile.picked.get(pickedKey(o));
  if (t === undefined) return false;
  return def.respawn <= 0 || profile.playTicks - t < def.respawn * SIM_HZ;
}
