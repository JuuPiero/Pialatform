import { CanvasGroup, MonoBehaviour, RectTransform, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr } from '../i18n/Loc';
import type { PlayerActor } from '../../Sim/actors/PlayerActor';
import type { SimEvent } from '../../Sim/core/events';
import { HIT_KILL } from '../../Sim/core/events';
import type { World } from '../../Sim/world/World';
import { ScreenFader } from './ScreenFader';
import { setRight } from './widgets';

/**
 * The in-game HUD: the local player's HP bar (fill + a delayed trail showing the damage just taken), a banner with
 * the room's name each time a room is entered (and on level completion), and the screen fades around deaths and
 * teleports. GameRoot pushes the state every frame (`present`); the HUD never writes to the Sim.
 */
export class Hud extends MonoBehaviour {
  /** HP bar: the fill and the trail are stretched children of the bar; their right anchor = the ratio. */
  @field(RectTransform) hpFill: RectTransform | null = null;
  @field(RectTransform) hpTrail: RectTransform | null = null;
  @field(TextMeshProUGUI) hpText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) nameText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) levelText: TextMeshProUGUI | null = null;
  /** Seconds the trail waits before catching up, and its speed (bar widths per second). */
  trailDelay = 0.45;
  trailSpeed = 1.2;

  @field(CanvasGroup) roomBanner: CanvasGroup | null = null;
  @field(TextMeshProUGUI) roomName: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) roomRegion: TextMeshProUGUI | null = null;
  bannerFadeIn = 0.4;
  bannerHold = 2.2;
  bannerFadeOut = 0.8;
  /** Banner title when the region's goal is reached. */
  completeTitle = 'Path Cleared';

  @field(ScreenFader) fader: ScreenFader | null = null;
  /** HP bar, party and skills: faded out while a screen (dialogue, shop, menu) blocks the game. */
  @field(CanvasGroup) status: CanvasGroup | null = null;
  /** Status fade speed (alpha per second). */
  statusFadeSpeed = 6;
  /** Set by GameRoot each frame: true while a screen blocks the game. */
  hidden = false;

  private _ratio = 1;
  private _trail = 1;
  private _trailWait = 0;
  private _hp = -1;
  private _maxHp = -1;
  private _level = -1;
  private _roomVersion = -1;
  private _bannerTime = -1;
  private _bannerHold = 0;

  /** Called by GameRoot once per frame with the frame's Sim events. */
  present(world: World, player: PlayerActor | null, events: readonly SimEvent[]): void {
    const dt = Time.deltaTime;
    if (player) this.presentHp(player, dt);
    const status = this.status;
    if (status) {
      const to = this.hidden ? 0 : 1;
      const a = status.alpha;
      if (a !== to) status.alpha = to > a ? Math.min(to, a + dt * this.statusFadeSpeed) : Math.max(to, a - dt * this.statusFadeSpeed);
    }

    if (world.roomVersion !== this._roomVersion) {
      this._roomVersion = world.roomVersion;
      const def = world.room.def;
      this.showBanner(regionTitle(def.region), def.name, this.bannerHold);
    }
    const me = player?.id ?? -1;
    for (const e of events) {
      if (e.type === 'levelComplete') this.showBanner(regionTitle(world.room.def.region), tr(this.completeTitle), this.bannerHold * 2);
      // the screen goes dark only when the whole party is down (otherwise the next character comes in)
      else if (e.type === 'death' && e.actor === me && (player?.party?.allDead ?? true)) this.fader?.fadeOut(1.2, 0.6);
      else if (e.type === 'spawn' && e.actor === me) this.fader?.fadeIn(0.7, 0.1);
      else if (e.type === 'hit' && e.actor === 0 && e.target === me && e.text === 'fall' && !(e.flags & HIT_KILL)) this.fader?.dip();
    }
    this.updateBanner(dt);
  }

  /** Shows the banner (fade in, hold, fade out). */
  showBanner(region: string, title: string, hold: number): void {
    if (this.roomName) this.roomName.text = title;
    if (this.roomRegion) this.roomRegion.text = region;
    this._bannerTime = 0;
    this._bannerHold = hold;
  }

  private presentHp(player: PlayerActor, dt: number): void {
    if (player.stats.level !== this._level) {
      this._level = player.stats.level;
      if (this.levelText) this.levelText.text = `Lv. ${this._level}`;
    }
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

  private updateBanner(dt: number): void {
    const g = this.roomBanner;
    if (!g) return;
    if (this._bannerTime < 0) {
      g.alpha = 0;
      return;
    }
    const t = (this._bannerTime += dt);
    const inEnd = this.bannerFadeIn, holdEnd = inEnd + this._bannerHold, end = holdEnd + this.bannerFadeOut;
    g.alpha = t < inEnd ? t / inEnd : t < holdEnd ? 1 : t < end ? 1 - (t - holdEnd) / this.bannerFadeOut : 0;
    if (t >= end) this._bannerTime = -1;
  }
}

/** 'oakwood' → 'OAKWOOD', 'misty-vale' → 'MISTY VALE'. */
function regionTitle(id: string): string {
  return id.replace(/[-_]+/g, ' ').toUpperCase();
}
