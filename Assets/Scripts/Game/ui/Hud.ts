import { CanvasGroup, MonoBehaviour, RectTransform, Time, Vector2, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { GameRoot } from '../GameRoot';

/**
 * The in-game HUD: the local player's HP bar (fill + a delayed trail showing the damage just taken) and a banner
 * with the room's name each time a room is entered. Reads the Sim through GameRoot; never writes to it.
 */
export class Hud extends MonoBehaviour {
  @field(GameRoot) root: GameRoot | null = null;

  /** HP bar: the fill and the trail are stretched children of the bar; their right anchor = the ratio. */
  @field(RectTransform) hpFill: RectTransform | null = null;
  @field(RectTransform) hpTrail: RectTransform | null = null;
  @field(TextMeshProUGUI) hpText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  /** Seconds the trail waits before catching up, and its speed (bar widths per second). */
  trailDelay = 0.45;
  trailSpeed = 1.2;

  @field(CanvasGroup) roomBanner: CanvasGroup | null = null;
  @field(TextMeshProUGUI) roomName: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) roomRegion: TextMeshProUGUI | null = null;
  bannerFadeIn = 0.4;
  bannerHold = 2.2;
  bannerFadeOut = 0.8;

  private _ratio = 1;
  private _trail = 1;
  private _trailWait = 0;
  private _hp = -1;
  private _maxHp = -1;
  private _roomVersion = -1;
  private _bannerTime = -1;

  update(): void {
    const world = this.root?.session?.world;
    const player = this.root?.localPlayer;
    if (!world) return;
    const dt = Time.deltaTime;

    if (player) {
      if (player.hp !== this._hp || player.maxHp !== this._maxHp) {
        const ratio = player.maxHp > 0 ? player.hp / player.maxHp : 0;
        if (ratio < this._ratio) this._trailWait = this.trailDelay;
        this._ratio = ratio;
        this._hp = player.hp;
        this._maxHp = player.maxHp;
        if (this.hpText) this.hpText.text = `${player.hp} / ${player.maxHp}`;
        if (this.nameText && this.nameText.text !== player.def.name) this.nameText.text = player.def.name;
      }
      if (this._trail < this._ratio) this._trail = this._ratio; // healing: no trail
      else if (this._trailWait > 0) this._trailWait -= dt;
      else this._trail = Math.max(this._ratio, this._trail - this.trailSpeed * dt);
      setRight(this.hpFill, this._ratio);
      setRight(this.hpTrail, this._trail);
    }

    if (world.roomVersion !== this._roomVersion) {
      this._roomVersion = world.roomVersion;
      const def = world.room.def;
      if (this.roomName) this.roomName.text = def.name;
      if (this.roomRegion) this.roomRegion.text = regionTitle(def.region);
      this._bannerTime = 0;
    }
    this.updateBanner(dt);
  }

  private updateBanner(dt: number): void {
    const g = this.roomBanner;
    if (!g) return;
    if (this._bannerTime < 0) {
      g.alpha = 0;
      return;
    }
    const t = (this._bannerTime += dt);
    const inEnd = this.bannerFadeIn, holdEnd = inEnd + this.bannerHold, end = holdEnd + this.bannerFadeOut;
    g.alpha = t < inEnd ? t / inEnd : t < holdEnd ? 1 : t < end ? 1 - (t - holdEnd) / this.bannerFadeOut : 0;
    if (t >= end) this._bannerTime = -1;
  }
}

function setRight(rt: RectTransform | null, ratio: number): void {
  if (!rt || rt.anchorMax.x === ratio) return;
  rt.anchorMax = new Vector2(ratio, rt.anchorMax.y);
}

/** 'oakwood' → 'OAKWOOD', 'misty-vale' → 'MISTY VALE'. */
function regionTitle(id: string): string {
  return id.replace(/[-_]+/g, ' ').toUpperCase();
}
