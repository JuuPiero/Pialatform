import { Button, CanvasGroup, GameObject, MonoBehaviour, Time, field } from '@pia/core';
import { TMP_InputField, TextMeshProUGUI } from 'com.pia.textmeshpro';
import { AudioDirector } from '../audio/AudioDirector';
import { onClick, select } from './widgets';

/** What the player picked on the title screen. */
export class TitleChoice {
  constructor(
    /** 'continue' / 'new' (offline), 'host' / 'join' (co-op with the saved profile, or a new one). */
    readonly kind: string,
    /** Room code to join. */
    readonly code = '',
  ) {}
}

/**
 * The title screen: Continue (when a save exists) / New Game / Co-op (host a room or join one by its code). It only
 * reports the choice; GameRoot opens the session.
 */
export class TitleScreen extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(Button) continueButton: Button | null = null;
  @field(Button) newGameButton: Button | null = null;
  /** Shown under the buttons (what Continue resumes). */
  @field(TextMeshProUGUI) saveText: TextMeshProUGUI | null = null;
  /** Co-op: opens the co-op panel (host / join) in place of the main buttons. */
  @field(Button) coopButton: Button | null = null;
  @field('gameObject') mainPanel: GameObject | null = null;
  @field('gameObject') coopPanel: GameObject | null = null;
  @field(Button) hostButton: Button | null = null;
  @field(Button) joinButton: Button | null = null;
  @field(Button) backButton: Button | null = null;
  @field(TMP_InputField) codeInput: TMP_InputField | null = null;
  /** Connection state / errors (co-op). */
  @field(TextMeshProUGUI) statusText: TextMeshProUGUI | null = null;
  fadeSpeed = 3;

  private _open = false;
  private _choice: ((c: TitleChoice) => void) | null = null;

  get isOpen(): boolean {
    return this._open;
  }

  /**
   * Shows the screen; `choice` runs once a button is pressed. `saveInfo` = '' when there is no save; `status` is a
   * message for the co-op panel (a failed connection: the panel opens with it).
   */
  open(saveInfo: string, choice: (c: TitleChoice) => void, status = ''): void {
    this._open = true;
    this._choice = choice;
    const hasSave = saveInfo !== '';
    this.continueButton?.gameObject.setActive(hasSave);
    if (this.saveText) this.saveText.text = saveInfo;
    onClick(this.continueButton, () => this.pick(new TitleChoice('continue')));
    onClick(this.newGameButton, () => this.pick(new TitleChoice('new')));
    onClick(this.coopButton, () => this.showCoop(true, ''));
    onClick(this.backButton, () => this.showCoop(false, ''));
    onClick(this.hostButton, () => this.pick(new TitleChoice('host')));
    onClick(this.joinButton, () => {
      const code = (this.codeInput?.text ?? '').trim().toUpperCase();
      if (code.length === 0) {
        this.setStatus('Enter the room code of your friend.');
        select(this.codeInput?.gameObject ?? null);
        return;
      }
      this.pick(new TitleChoice('join', code));
    });
    if (this.group) {
      this.group.alpha = 1;
      this.group.interactable = this.group.blocksRaycasts = true;
    }
    if (status) this.showCoop(true, status);
    else {
      this.showCoop(false, '');
      select((hasSave ? this.continueButton : this.newGameButton)?.gameObject ?? null);
    }
  }

  /** The co-op panel (true) or the main buttons. */
  showCoop(on: boolean, status: string): void {
    this.coopPanel?.setActive(on);
    this.mainPanel?.setActive(!on);
    this.setStatus(status);
    if (on) select(this.hostButton?.gameObject ?? null);
    else select((this.continueButton?.gameObject.activeSelf ? this.continueButton : this.newGameButton)?.gameObject ?? null);
  }

  /** Fades the screen out without a choice (a co-op invite link skips it). */
  hide(): void {
    this._open = false;
    if (this.group) this.group.interactable = this.group.blocksRaycasts = false;
    select(null);
  }

  setStatus(text: string): void {
    if (this.statusText) this.statusText.text = text;
  }

  update(): void {
    const g = this.group;
    if (g && !this._open && g.alpha > 0) g.alpha = Math.max(0, g.alpha - Time.unscaledDeltaTime * this.fadeSpeed);
  }

  private pick(c: TitleChoice): void {
    if (!this._open) return;
    this._open = false;
    AudioDirector.current?.playKey('ui.confirm');
    if (this.group) this.group.interactable = this.group.blocksRaycasts = false;
    select(null);
    this._choice?.(c);
  }
}
