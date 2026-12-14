import { Animator, Color, GameObject, MonoBehaviour, Sprite, SpriteRenderer, Vector3, field } from '@pia/core';
import { TextMeshPro } from 'com.pia.textmeshpro';
import { tr } from '../i18n/Loc';
import type { WorldObject } from '../../Sim/world/WorldObject';

/**
 * Draws an object of the room (Sim WorldObject: NPC, chest, lever, waypoint, pickup): its idle loop, turning towards
 * the player, the interact prompt while the player is in range, a chest's opening (the clip, then a fade) when the Sim
 * reports it, and an on / off look (lever pulled, waypoint attuned: `onSprite` + `onObject`).
 * Whether the object exists for the local player is decided by the Sim (PartyRpg.objectVisible); GameRoot passes it in.
 */
export class ObjectView extends MonoBehaviour {
  /** Looping clip ('' = the sprite as it is). */
  idleClip = 'Idle';
  /** Clip played once when opened (chests). */
  openClip = '';
  /** Seconds the opened object stays after its clip, then fades out over `fadeTime`. */
  holdTime = 0.6;
  fadeTime = 0.5;
  /** Turn to face the player (NPCs). */
  facePlayer = false;
  artFacesRight = true;
  /** Floating motion (units, cycles per second): quest items. */
  bobHeight = 0;
  bobSpeed = 0.6;
  /** Shown while the player can interact. */
  @field('gameObject') prompt: GameObject | null = null;
  @field(TextMeshPro) promptText: TextMeshPro | null = null;
  /** Prompt text by kind. */
  talkText = '<color=#ffd98a>F</color>  Talk';
  openText = '<color=#ffd98a>F</color>  Open';
  pullText = '<color=#ffd98a>F</color>  Pull';
  /** Sprite while the object is on (lever pulled, waypoint attuned; null = no change). */
  @field(Sprite) onSprite: Sprite | null = null;
  /** Shown only while on (a glow, a light). */
  @field('gameObject') onObject: GameObject | null = null;

  objectId = 0;
  private _anim: Animator | null = null;
  private _sprite: SpriteRenderer | null = null;
  private _t = 0;
  private _openT = -1;
  private readonly _pos = new Vector3();
  private readonly _color = new Color(1, 1, 1, 1);
  private _offSprite: Sprite | null = null;
  private _on: boolean | null = null;

  /** Switches the on / off look (called every frame; only changes do work). */
  setOn(on: boolean): void {
    if (this._on === on) return;
    this._on = on;
    const s = this._sprite;
    if (s && this.onSprite) {
      if (!this._offSprite) this._offSprite = s.sprite;
      s.sprite = on ? this.onSprite : this._offSprite;
    }
    this.onObject?.setActive(on);
  }

  awake(): void {
    this._anim = this.getComponent(Animator);
    this._sprite = this.getComponent(SpriteRenderer);
    if (this._anim) {
      this._anim.playAutomatically = false;
      this._anim.speed = 0;
    }
    this.prompt?.setActive(false);
  }

  /** The Sim opened this chest: play the clip, then fade out. */
  open(): void {
    if (this._openT < 0) this._openT = 0;
  }

  /** True while the opening plays (the view must stay even though the Sim already hides the object). */
  get opening(): boolean {
    return this._openT >= 0;
  }

  /** True once an opening has completely faded out. */
  get finished(): boolean {
    return this._openT >= 0 && this._openT >= this.openLength + this.holdTime + this.fadeTime;
  }

  sync(o: WorldObject, near: boolean, playerX: number, dt: number): void {
    this._t += dt;
    const bob = this.bobHeight > 0 ? Math.sin(this._t * this.bobSpeed * Math.PI * 2) * this.bobHeight : 0;
    this._pos.set(o.x, o.y + bob, 0);
    this.transform.position = this._pos;
    const sprite = this._sprite;
    if (sprite && this.facePlayer) sprite.flipX = (playerX < o.x) === this.artFacesRight;
    const showPrompt = near && this._openT < 0;
    const prompt = this.prompt;
    if (prompt && prompt.activeSelf !== showPrompt) {
      prompt.setActive(showPrompt);
      if (showPrompt && this.promptText) this.promptText.text = tr(o.kind === 'chest' ? this.openText : o.kind === 'lever' ? this.pullText : this.talkText);
    }
    if (this._openT >= 0) this.syncOpening(dt);
    else if (this.idleClip) this.sample(this.idleClip, this._t, true);
  }

  private get openLength(): number {
    return this.openClip && this._anim ? this._anim.getClipLength(this.openClip) : 0;
  }

  private syncOpening(dt: number): void {
    this._openT += dt;
    const len = this.openLength;
    if (this.openClip) this.sample(this.openClip, Math.min(this._openT, len * 0.999), false);
    const fadeT = this._openT - len - this.holdTime;
    const s = this._sprite;
    if (s && fadeT > 0) {
      this._color.set(1, 1, 1, Math.max(0, 1 - fadeT / Math.max(0.01, this.fadeTime)));
      s.color = this._color;
    }
  }

  private sample(name: string, t: number, loop: boolean): void {
    const anim = this._anim;
    if (!anim) return;
    const len = anim.getClipLength(name);
    if (len <= 0) return; // still loading
    anim.sampleClip(name, loop ? t % len : t);
  }
}
