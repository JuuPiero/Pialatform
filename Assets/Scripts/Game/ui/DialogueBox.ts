import { Button, CanvasGroup, GameObject, Image, MonoBehaviour, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import type { ContentDB } from '../../Sim/content/ContentDB';
import type { DialogueNodeDef } from '../../Sim/content/types';
import { Command } from '../../Sim/rpg/Command';
import type { DialogueState } from '../../Sim/rpg/PartyRpg';
import { AudioDirector } from '../audio/AudioDirector';
import type { RpgArt } from './RpgArt';
import { TemplateList, onClick, select } from './widgets';

/**
 * The dialogue box: speaker, portrait, the line typed out, then the choices the Sim offers. It only shows the
 * party's DialogueState and sends commands back (advance / choose); the Sim decides what comes next.
 * Submit (or a click) first finishes the typing, then moves on.
 */
export class DialogueBox extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(TextMeshProUGUI) speakerText: TextMeshProUGUI | null = null;
  @field(TextMeshProUGUI) lineText: TextMeshProUGUI | null = null;
  @field(Image) portrait: Image | null = null;
  /** Hidden when the speaker has no portrait. */
  @field('gameObject') portraitFrame: GameObject | null = null;
  /** Covers the box: selected while there are no choices (Submit / click = continue). */
  @field(Button) continueButton: Button | null = null;
  /** Blinks once the line is complete and there are no choices. */
  @field('gameObject') continueHint: GameObject | null = null;
  /** A Button with a TextMeshProUGUI child; copied per choice. */
  @field('gameObject') choiceTemplate: GameObject | null = null;
  /** Characters typed per second. */
  typeSpeed = 48;
  fadeSpeed = 8;

  private _choices: TemplateList | null = null;
  private _node: DialogueNodeDef | null = null;
  private _typed = 0;
  private _length = 0;
  private _send: ((c: Command) => void) | null = null;
  /** Texts of the current line's choices (shown once it is typed out). */
  private _pending: string[] = [];
  /** When the line appeared: the key press that opened the dialogue mustn't also skip its typing. */
  private _lineAt = 0;

  awake(): void {
    if (this.choiceTemplate) this._choices = new TemplateList(this.choiceTemplate);
    if (this.group) this.group.alpha = 0;
    onClick(this.continueButton, () => this.onContinue());
  }

  /** Called every frame with the local party's dialogue (null = closed). */
  present(d: DialogueState | null, content: ContentDB, art: RpgArt | null, send: (c: Command) => void): void {
    this._send = send;
    const g = this.group;
    const dt = Time.unscaledDeltaTime;
    if (g) {
      const target = d ? 1 : 0;
      g.alpha += Math.sign(target - g.alpha) * Math.min(Math.abs(target - g.alpha), dt * this.fadeSpeed);
      g.blocksRaycasts = g.interactable = d !== null;
    }
    if (!d) {
      this._node = null;
      return;
    }
    if (d.node !== this._node) this.showLine(d, content, art);
    if (this._typed < this._length) {
      this._typed = Math.min(this._length, this._typed + dt * this.typeSpeed);
      if (this.lineText) this.lineText.maxVisibleCharacters = Math.floor(this._typed);
      if (this._typed >= this._length) this.lineDone();
    }
    const hint = this.continueHint;
    if (hint) {
      const on = this._typed >= this._length && this._pending.length === 0 && Time.unscaledTime % 0.8 < 0.55;
      if (hint.activeSelf !== on) hint.setActive(on);
    }
  }

  private showLine(d: DialogueState, content: ContentDB, art: RpgArt | null): void {
    this._node = d.node;
    this._lineAt = Time.unscaledTime;
    const speaker = d.speaker;
    if (this.speakerText) this.speakerText.text = speaker;
    const npc = content.npcs.get(d.npc);
    const face = npc && npc.name === speaker ? (art?.portrait(npc.art) ?? null) : null;
    if (this.portrait && face) this.portrait.sprite = face;
    this.portraitFrame?.setActive(face !== null);
    const text = d.node.text;
    if (this.lineText) {
      this.lineText.text = text;
      this.lineText.maxVisibleCharacters = 0;
    }
    this._typed = 0;
    this._length = text.length;
    this._pending = d.choices.map((c) => c.text);
    this._choices?.show(0);
    select(this.continueButton?.gameObject ?? null);
  }

  private lineDone(): void {
    const texts = this._pending;
    const rows = this._choices?.show(texts.length) ?? [];
    for (let i = 0; i < texts.length; i++) {
      const row = rows[i];
      const label = row.getComponentInChildren(TextMeshProUGUI);
      if (label) label.text = texts[i];
      const index = i;
      onClick(row.getComponent(Button), () => this.choose(index));
    }
    if (texts.length > 0) select(rows[0]);
  }

  private onContinue(): void {
    if (!this._node) return; // closed (the box is still fading out)
    if (Time.unscaledTime - this._lineAt < 0.15) return;
    if (this._typed < this._length) {
      this._typed = this._length;
      if (this.lineText) this.lineText.maxVisibleCharacters = this._length;
      this.lineDone();
      return;
    }
    if (this._pending.length > 0) return;
    AudioDirector.current?.playKey('ui.confirm', 0.6);
    this._send?.(new Command('advance'));
  }

  private choose(i: number): void {
    AudioDirector.current?.playKey('ui.confirm');
    this._send?.(new Command('choose', '', '', i));
  }
}
