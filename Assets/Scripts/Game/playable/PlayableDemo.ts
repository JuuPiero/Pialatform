import { Button, Canvas, Color, GameObject, GraphicRaycaster, Image, MonoBehaviour, RectTransform, Sprite, Time, Vector2, Vector3 } from '@pia/core';
import { Playable } from 'com.pia.playable';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr } from '../i18n/Loc';
import { EnemyActor } from '../../Sim/actors/EnemyActor';
import type { World } from '../../Sim/world/World';
import { urlParam } from '../pageUrl';

/**
 * Playable Ad demo (Docs/GameDesign.md §9 phase 7): in a playable build (or with `?demo=1`) the game skips the title,
 * puts the party in a room full of enemies and gives the player `duration` seconds with touch controls. A
 * "PLAY FREE" button stays on screen; when time runs out or the room is cleared an end card asks to install
 * (Playable.openStore) and the network is told the game ended (Playable.gameEnd). Nothing is saved.
 * Built at run time on its own Canvas, like TouchControls.
 */
export class PlayableDemo extends MonoBehaviour {
  /** Seconds of play before the end card. */
  duration = 45;
  /** Room the demo plays in, and the exit the party arrives by. */
  room = 'oakwood.hollow';
  arrival = '1';
  /** Logo on the end card (GameRoot passes its own). */
  logo: Sprite | null = null;

  private _time = 0;
  private _cleared = -1;
  private _ended = false;
  private _canvas: GameObject | null = null;
  private _timer: TextMeshProUGUI | null = null;
  private _cta: RectTransform | null = null;
  private _hint: TextMeshProUGUI | null = null;
  private _hintBg: Image | null = null;
  private readonly _hintColor = new Color(0.05, 0.04, 0.1, HINT_BG_ALPHA);
  private _card: GameObject | null = null;
  private readonly _scale = new Vector3(1, 1, 1);

  /** A playable build, or `?demo=1` in the page URL. */
  static active(): boolean {
    return Playable.isPlayable || urlParam('demo') === '1';
  }

  /** The end card is up: the world waits. */
  get ended(): boolean {
    return this._ended;
  }

  /** The session just started: move the party to the demo room. */
  begin(world: World): void {
    world.enterRoom(this.room, this.arrival);
    this._time = 0;
    this._cleared = -1;
    this._ended = false;
    if (!this._canvas) this.build();
    this._canvas!.setActive(true);
    this._card?.setActive(false);
    if (!Playable.hideCtaButton) this._cta?.gameObject.setActive(true);
    this.hintAlpha(1);
  }

  /** Per frame (GameRoot): timer, CTA pulse, end conditions. */
  present(world: World): void {
    if (!this._canvas || this._ended) return;
    const dt = Math.min(Time.unscaledDeltaTime, 0.1); // a hitch (loading, a slow device) doesn't eat the demo
    this._time += dt;
    const left = Math.max(0, this.duration - this._time);
    if (this._timer) {
      const s = Math.ceil(left);
      const text = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      if (this._timer.text !== text) this._timer.text = text;
    }
    if (this._time > 4 && this._time < 5) this.hintAlpha(Math.max(0, 1 - (this._time - 4) / 0.8));
    if (this._cta) {
      const k = 1 + 0.06 * Math.sin(this._time * 5);
      this._cta.transform.localScale = this._scale.set(k, k, 1);
    }
    // cleared: a short pause to enjoy the last hit, then the end card
    if (this._cleared < 0 && !world.actors.some((a) => a instanceof EnemyActor && !a.dead)) this._cleared = this._time;
    if (left <= 0 || (this._cleared >= 0 && this._time - this._cleared > 1.5)) this.end(this._cleared >= 0);
  }

  private hintAlpha(a: number): void {
    if (this._hint) this._hint.alpha = a;
    if (this._hintBg) {
      this._hintColor.a = HINT_BG_ALPHA * a;
      this._hintBg.color = this._hintColor;
    }
  }

  private end(won: boolean): void {
    this._ended = true;
    this.hintAlpha(0);
    Playable.gameEnd();
    const card = this._card;
    if (!card) return;
    const sub = card.transform.find('Panel/Subtitle/Label')?.gameObject.getComponent(TextMeshProUGUI);
    if (sub) sub.text = tr(won ? 'The hollow is safe — for now.' : 'The Veil is falling. Your party awaits.');
    card.setActive(true);
    this._cta?.gameObject.setActive(false); // the card has its own
  }

  private build(): void {
    const root = new GameObject('Playable Demo');
    root.layer = 5;
    root.addComponent(RectTransform);
    const canvas = root.addComponent(Canvas);
    canvas.uiScaleMode = 'Scale With Screen Size';
    canvas.referenceResolution = new Vector2(1920, 1080);
    canvas.matchWidthOrHeight = 1;
    canvas.sortingOrder = 60;
    root.addComponent(GraphicRaycaster);
    this._canvas = root;

    // timer pill, top centre (under the room title's line)
    const pill = rect('Timer', root, 0.5, 1, 0.5, 1, 0, -250, 150, 54);
    image(pill.gameObject, new Color(0.05, 0.04, 0.1, 0.55), 27).raycastTarget = false;
    this._timer = text(pill.gameObject, '0:45', 34, new Color(1, 0.95, 0.85, 1));

    // hint, centre
    const hint = rect('Hint', root, 0.5, 0.5, 0.5, 0.5, 0, 120, 1260, 84);
    this._hintBg = image(hint.gameObject, this._hintColor, 42);
    this._hintBg.raycastTarget = false;
    this._hint = text(hint.gameObject, 'Drag on the left to move  ·  tap ATK to strike  ·  SKILL for magic', 36, new Color(1, 1, 1, 1));

    // call to action, bottom centre (between the stick and the buttons)
    const cta = rect('Play Free', root, 0.5, 0, 0.5, 0, -40, 90, 330, 96);
    this._cta = cta;
    this.ctaButton(cta.gameObject, 'PLAY FREE', 44);
    if (Playable.hideCtaButton) cta.gameObject.setActive(false);

    // end card
    const card = rect('End Card', root, 0, 0, 1, 1, 0, 0, 0, 0).gameObject;
    image(card, new Color(0.03, 0.02, 0.08, 0.82), 0); // blocks touches to the game
    const panel = rect('Panel', card, 0.5, 0.5, 0.5, 0.5, 0, 0, 900, 760);
    image(panel.gameObject, new Color(0.11, 0.08, 0.22, 0.96), 48).raycastTarget = false;
    const logo = rect('Logo', panel.gameObject, 0.5, 1, 0.5, 1, 0, -170, 260, 260);
    const li = image(logo.gameObject, new Color(1, 1, 1, 1), 0);
    li.raycastTarget = false;
    if (this.logo) li.sprite = this.logo;
    else li.cornerRadius = 60;
    const title = rect('Title', panel.gameObject, 0.5, 1, 0.5, 1, 0, -355, 860, 90);
    text(title.gameObject, 'LUMERA', 78, new Color(1, 0.86, 0.5, 1)).characterSpacing = 18;
    const tag = rect('Tagline', panel.gameObject, 0.5, 1, 0.5, 1, 0, -425, 860, 50);
    text(tag.gameObject, 'Echoes of the Veil', 36, new Color(0.75, 0.88, 1, 1));
    const sub = rect('Subtitle', panel.gameObject, 0.5, 1, 0.5, 1, 0, -500, 860, 60);
    text(sub.gameObject, '', 32, new Color(1, 1, 1, 0.85));
    const play = rect('Play', panel.gameObject, 0.5, 0, 0.5, 0, 0, 150, 460, 110);
    this.ctaButton(play.gameObject, 'PLAY FREE', 52);
    const retry = rect('Replay', panel.gameObject, 0.5, 0, 0.5, 0, 0, 58, 240, 60);
    image(retry.gameObject, new Color(1, 1, 1, 0.12), 30);
    text(retry.gameObject, 'Replay', 30, new Color(1, 1, 1, 0.8));
    retry.gameObject.addComponent(Button).onClick.addListener(() => {
      Playable.gameRetry();
      this.onReplay?.();
    });
    card.setActive(false);
    this._card = card;
  }

  /** Set by GameRoot: start the demo again. */
  onReplay: (() => void) | null = null;

  private ctaButton(go: GameObject, label: string, size: number): void {
    image(go, new Color(1, 0.72, 0.25, 1), 999);
    text(go, label, size, new Color(0.18, 0.09, 0.02, 1)).fontStyle = 1;
    go.addComponent(Button).onClick.addListener(() => Playable.openStore());
  }
}

/** Opacity of the hint's backing pill. */
const HINT_BG_ALPHA = 0.6;

function rect(name: string, parent: GameObject, minX: number, minY: number, maxX: number, maxY: number, x: number, y: number, w: number, h: number): RectTransform {
  const go = new GameObject(name);
  go.layer = 5;
  go.transform.setParent(parent.transform, false);
  const rt = go.addComponent(RectTransform);
  rt.anchorMin = new Vector2(minX, minY);
  rt.anchorMax = new Vector2(maxX, maxY);
  rt.anchoredPosition = new Vector2(x, y);
  rt.sizeDelta = new Vector2(w, h);
  return rt;
}

function image(go: GameObject, color: Color, radius: number): Image {
  const img = go.addComponent(Image);
  img.color = color;
  img.cornerRadius = radius;
  return img;
}

/** A centred label filling `go` (a child object, so `go` can keep its Image). */
function text(go: GameObject, value: string, size: number, color: Color): TextMeshProUGUI {
  const label = rect('Label', go, 0, 0, 1, 1, 0, 0, 0, 0);
  const t = label.gameObject.addComponent(TextMeshProUGUI);
  t.text = value;
  t.fontSize = size;
  t.fontStyle = 1;
  t.horizontalAlignment = 'Center';
  t.verticalAlignment = 'Middle';
  t.textWrappingMode = 'NoWrap';
  t.color = color;
  t.raycastTarget = false;
  return t;
}

