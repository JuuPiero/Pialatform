import { LoadSceneMode, MonoBehaviour, SceneManager, field, serializable, type Scene } from '@pia/core';
import type { RegionDef } from '../../Sim/content/types';
import { AudioDirector } from '../audio/AudioDirector';

/** The scene of a region (its backgrounds, global light, post-processing volume). */
@serializable
export class RegionScene {
  region = '';
  @field({ assetType: 'scene' }) scene = '';
}

/**
 * Keeps the current region's scene loaded next to the main scene (LoadSceneMode.Additive): entering a room of
 * another region loads the new region scene first, then unloads the old one (no frame without a background), and
 * crossfades the music to the region's track. GameRoot calls `enter` on every room change.
 */
export class RegionDirector extends MonoBehaviour {
  @field({ type: RegionScene, array: true }) regions: RegionScene[] = [];
  @field(AudioDirector) audio: AudioDirector | null = null;

  private _region = '';
  private _scene: Scene | null = null;
  /** Bumped by every enter: a slow load that is no longer wanted is unloaded as soon as it arrives. */
  private _ticket = 0;

  /** The region whose scene is loaded (or loading). */
  get region(): string {
    return this._region;
  }

  enter(def: RegionDef): void {
    this.audio?.setMusic(def.music);
    if (def.id === this._region) return;
    this._region = def.id;
    const path = this.regions.find((r) => r.region === def.id)?.scene ?? '';
    const ticket = ++this._ticket;
    const old = this._scene;
    if (!path) {
      this._scene = null;
      if (old) SceneManager.unloadSceneAsync(old);
      return;
    }
    void this.load(path, ticket, old);
  }

  private async load(path: string, ticket: number, old: Scene | null): Promise<void> {
    const op = SceneManager.loadSceneAsync(path, LoadSceneMode.Additive);
    await op;
    const scene = op.result;
    if (!scene) return;
    if (ticket !== this._ticket) {
      // another region was entered meanwhile
      SceneManager.unloadSceneAsync(scene);
      return;
    }
    this._scene = scene;
    if (old && old.isLoaded) SceneManager.unloadSceneAsync(old);
  }

  onDestroy(): void {
    const s = this._scene;
    this._scene = null;
    this._ticket++;
    if (s && s.isLoaded) SceneManager.unloadSceneAsync(s);
  }
}
