import { AudioClip, AudioSource, GameObject, MonoBehaviour, field, serializable } from '@pia/core';
import { PlayerActor } from '../../Sim/actors/PlayerActor';
import { HIT_CRIT, QUEST_DONE, QUEST_START, type SimEvent } from '../../Sim/core/events';
import type { World } from '../../Sim/world/World';

/** Sounds of one cue key: a random clip of the list, a random pitch in [pitchMin, pitchMax]. */
@serializable
export class SoundCue {
  /** See AudioDirector.keyOf (e.g. 'jump', 'hit.enemy', 'attack:aria.slash1', 'death.enemy'). */
  key = '';
  @field({ type: AudioClip, array: true }) clips: AudioClip[] = [];
  @field({ range: [0, 1] }) volume = 1;
  pitchMin = 0.95;
  pitchMax = 1.05;
}

/**
 * Sim events → sound effects (presentation only, like FxDirector). Each event maps to a cue key, from the most
 * specific to the most general ('attack:aria.slash2' → 'attack.player' → 'attack'); the first key with a cue plays.
 * One-shots go round-robin through a small pool of AudioSources so each can have its own pitch. A key plays at most
 * once per frame (a sweep hitting five slimes is one impact).
 */
export class AudioDirector extends MonoBehaviour {
  @field({ type: SoundCue, array: true }) cues: SoundCue[] = [];
  /** Background music (a looping AudioSource; started by its Play On Awake). */
  @field(AudioSource) music: AudioSource | null = null;
  /** Simultaneous one-shots. */
  voices = 8;
  /** Landings slower than this (units / s) make no sound (stepping off a small ledge). */
  landSpeed = 6;

  private readonly _pool: AudioSource[] = [];
  private _next = 0;
  private readonly _byKey = new Map<string, SoundCue>();
  private readonly _played = new Set<string>();
  private readonly _keys: string[] = [];

  /** The playing director (sounds triggered outside the Sim events: footsteps, UI). */
  static current: AudioDirector | null = null;

  onEnable(): void {
    AudioDirector.current = this;
  }

  onDisable(): void {
    if (AudioDirector.current === this) AudioDirector.current = null;
  }

  awake(): void {
    const holder = new GameObject('SFX Voices');
    holder.transform.setParent(this.transform, false);
    for (let i = 0; i < this.voices; i++) {
      const s = holder.addComponent(AudioSource);
      s.playOnAwake = false;
      this._pool.push(s);
    }
    this.indexCues();
  }

  /** Rebuilds the key table (call after editing `cues` from code). */
  indexCues(): void {
    this._byKey.clear();
    for (const c of this.cues) if (c && c.key) this._byKey.set(c.key, c);
  }

  play(events: readonly SimEvent[], world: World, localPlayer: number): void {
    this._played.clear();
    for (const e of events) {
      this.keysOf(e, world, localPlayer);
      for (const k of this._keys) {
        const cue = this._byKey.get(k);
        if (!cue) continue;
        if (!this._played.has(k)) {
          this._played.add(k);
          this.playCue(cue);
        }
        break;
      }
    }
  }

  /** Plays a cue by key (footsteps, UI sounds, scripted moments); `gain` scales the cue's volume. */
  playKey(key: string, gain = 1): void {
    const cue = this._byKey.get(key);
    if (cue) this.playCue(cue, gain);
  }

  private playCue(cue: SoundCue, gain = 1): void {
    const n = cue.clips.length;
    if (!n || !this._pool.length) return;
    const clip = cue.clips[n === 1 ? 0 : Math.floor(Math.random() * n)];
    if (!clip) return;
    const src = this._pool[this._next];
    this._next = (this._next + 1) % this._pool.length;
    src.stop();
    src.pitch = cue.pitchMin + Math.random() * (cue.pitchMax - cue.pitchMin);
    src.volume = cue.volume * gain;
    src.playOneShot(clip);
  }

  /** Candidate keys of an event, most specific first (into `_keys`). */
  private keysOf(e: SimEvent, world: World, localPlayer: number): void {
    const k = this._keys;
    k.length = 0;
    const isPlayer = world.actor(e.actor) instanceof PlayerActor;
    const who = isPlayer ? 'player' : 'enemy';
    switch (e.type) {
      case 'hit':
        if (e.actor === 0) k.push(`hit.${e.text || 'hazard'}`, 'hit.hazard');
        if (e.target === localPlayer) k.push('hit.player');
        else {
          if (e.flags & HIT_CRIT) k.push('hit.crit');
          k.push('hit.enemy');
        }
        k.push('hit');
        break;
      case 'attack':
        k.push(`attack:${e.text}`, `attack.${who}`, 'attack');
        break;
      case 'death':
        k.push(`death.${who}`, 'death');
        break;
      case 'land':
        if (isPlayer && e.amount >= this.landSpeed) k.push('land');
        break;
      case 'jump':
      case 'wallJump':
      case 'dash':
      case 'ledgeGrab':
        if (isPlayer) k.push(e.type, e.type === 'wallJump' ? 'jump' : '');
        break;
      case 'rest':
      case 'levelComplete':
      case 'room':
      case 'reaction':
      case 'poiseBreak':
      case 'phase':
        k.push(e.type);
        break;
      // RPG: one cue per kind (offline there is one party; online only the local party's matter)
      case 'loot':
      case 'heal':
      case 'chest':
      case 'shop':
      case 'blocked':
      case 'denied':
        if (e.actor === localPlayer) k.push(e.type);
        break;
      case 'levelUp':
        if (e.actor === localPlayer) k.push(e.flags & 1 ? 'ascend' : 'levelUp', 'levelUp');
        break;
      case 'quest':
        if (e.actor === localPlayer) k.push(e.flags & QUEST_DONE ? 'quest.done' : e.flags & QUEST_START ? 'quest.start' : 'quest.step', 'quest');
        break;
      case 'switch':
      case 'skill':
      case 'ultimate':
      case 'perfectDodge':
        if (e.actor === localPlayer) k.push(e.type);
        break;
      // world features
      case 'splash':
        if (isPlayer || e.actor === 0) k.push(e.flags & 1 ? 'splash' : 'splash.out');
        break;
      case 'crate':
        k.push(e.flags & 1 ? 'crate.fall' : 'crate', 'crate');
        break;
      case 'plate':
        k.push(e.flags & 1 ? 'plate.down' : 'plate.up', 'plate');
        break;
      case 'gate':
        k.push(e.flags & 1 ? 'gate.open' : 'gate.close', 'gate');
        break;
      case 'lever':
      case 'pickup':
      case 'attune':
      case 'travel':
      case 'discover':
      case 'climb':
        k.push(e.type);
        break;
    }
  }
}
