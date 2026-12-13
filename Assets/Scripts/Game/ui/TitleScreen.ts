import { Button, CanvasGroup, MonoBehaviour, Time, field } from '@pia/core';
import { TextMeshProUGUI } from 'com.pia.textmeshpro';
import { AudioDirector } from '../audio/AudioDirector';
import { onClick, select } from './widgets';

/**
 * The title screen: Continue (when a save exists) / New Game. It only reports the choice; GameRoot opens the
 * session with the saved or a new profile.
 */
export class TitleScreen extends MonoBehaviour {
  @field(CanvasGroup) group: CanvasGroup | null = null;
  @field(Button) continueButton: Button | null = null;
  @field(Button) newGameButton: Button | null = null;
  /** Shown under the buttons (what Continue resumes). */
  @field(TextMeshProUGUI) saveText: TextMeshProUGUI | null = null;
  fadeSpeed = 3;

  private _open = false;
  private _choice: ((resume: boolean) => void) | null = null;

  get isOpen(): boolean {
    return this._open;
  }

  /** Shows the screen; `choice(resume)` runs once a button is pressed. `saveInfo` = '' when there is no save. */
  open(saveInfo: string, choice: (resume: boolean) => void): void {
    this._open = true;
    this._choice = choice;
    const hasSave = saveInfo !== '';
    this.continueButton?.gameObject.setActive(hasSave);
    if (this.saveText) this.saveText.text = saveInfo;
    onClick(this.continueButton, () => this.pick(true));
    onClick(this.newGameButton, () => this.pick(false));
    if (this.group) {
      this.group.alpha = 1;
      this.group.interactable = this.group.blocksRaycasts = true;
    }
    select((hasSave ? this.continueButton : this.newGameButton)?.gameObject ?? null);
  }

  update(): void {
    const g = this.group;
    if (g && !this._open && g.alpha > 0) g.alpha = Math.max(0, g.alpha - Time.unscaledDeltaTime * this.fadeSpeed);
  }

  private pick(resume: boolean): void {
    if (!this._open) return;
    this._open = false;
    AudioDirector.current?.playKey('ui.confirm');
    if (this.group) this.group.interactable = this.group.blocksRaycasts = false;
    select(null);
    this._choice?.(resume);
  }
}
