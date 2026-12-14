import { Button, CanvasGroup, GameObject, MonoBehaviour, Time, field, instantiate } from '@pia/core';
import { TMP_InputField, TextMeshProUGUI } from 'com.pia.textmeshpro';
import { tr, trf } from '../i18n/Loc';
import { AudioDirector } from '../audio/AudioDirector';
import { onClick, select } from './widgets';

/** The backend account, as the title screen needs it (GameRoot implements it with BackendClient). */
export interface TitleAccount {
  /** Signed-in name ('' = signed out). */
  readonly name: string;
  /** Signs in / creates the account; resolves to an error message ('' = done). */
  signIn(name: string, password: string, create: boolean): Promise<string>;
  signOut(): void;
}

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
  /** Opens the Settings screen (set by GameRoot); the button is a copy of Co-op, made once. */
  onSettings: ((back: () => void) => void) | null = null;
  private _settingsButton: Button | null = null;
  @field('gameObject') mainPanel: GameObject | null = null;
  @field('gameObject') coopPanel: GameObject | null = null;
  @field(Button) hostButton: Button | null = null;
  @field(Button) joinButton: Button | null = null;
  @field(Button) backButton: Button | null = null;
  @field(TMP_InputField) codeInput: TMP_InputField | null = null;
  /** Account: opens the account panel (sign in / create / sign out). */
  @field(Button) accountButton: Button | null = null;
  @field('gameObject') accountPanel: GameObject | null = null;
  @field(TMP_InputField) nameInput: TMP_InputField | null = null;
  @field(TMP_InputField) passwordInput: TMP_InputField | null = null;
  @field(Button) signInButton: Button | null = null;
  @field(Button) registerButton: Button | null = null;
  @field(Button) signOutButton: Button | null = null;
  @field(Button) accountBackButton: Button | null = null;
  /** Connection state / errors (co-op). */
  @field(TextMeshProUGUI) statusText: TextMeshProUGUI | null = null;
  fadeSpeed = 3;

  private _open = false;
  private _choice: ((c: TitleChoice) => void) | null = null;
  private _account: TitleAccount | null = null;
  private _busy = false;

  get isOpen(): boolean {
    return this._open;
  }

  /**
   * Shows the screen; `choice` runs once a button is pressed. `saveInfo` = '' when there is no save; `status` is a
   * message for the co-op panel (a failed connection: the panel opens with it). `account` = the backend account
   * (null: no backend, the Account button is hidden).
   */
  open(saveInfo: string, choice: (c: TitleChoice) => void, status = '', account: TitleAccount | null = null): void {
    this._open = true;
    this._choice = choice;
    this._account = account;
    this.accountButton?.gameObject.setActive(account !== null);
    this.refreshAccountButton();
    onClick(this.accountButton, () => this.showAccount(true, ''));
    onClick(this.accountBackButton, () => this.showAccount(false, ''));
    onClick(this.signInButton, () => void this.submitAccount(false));
    onClick(this.registerButton, () => void this.submitAccount(true));
    onClick(this.signOutButton, () => {
      this._account?.signOut();
      this.showAccount(true, 'Signed out. Your progress stays on this device.');
    });
    const hasSave = saveInfo !== '';
    this.continueButton?.gameObject.setActive(hasSave);
    if (this.saveText) this.saveText.text = saveInfo;
    onClick(this.continueButton, () => this.pick(new TitleChoice('continue')));
    onClick(this.newGameButton, () => this.pick(new TitleChoice('new')));
    onClick(this.coopButton, () => this.showCoop(true, ''));
    this.makeSettingsButton();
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

  /** The account panel (true) or the main buttons. */
  showAccount(on: boolean, status: string): void {
    this.coopPanel?.setActive(false);
    this.accountPanel?.setActive(on);
    this.mainPanel?.setActive(!on);
    this.refreshAccountButton();
    const signedIn = (this._account?.name ?? '') !== '';
    if (on) {
      this.nameInput?.gameObject.setActive(!signedIn);
      this.passwordInput?.gameObject.setActive(!signedIn);
      this.signInButton?.gameObject.setActive(!signedIn);
      this.registerButton?.gameObject.setActive(!signedIn);
      this.signOutButton?.gameObject.setActive(signedIn);
      if (this.passwordInput) this.passwordInput.text = '';
      this.setStatus(status || (signedIn ? trf('Signed in as {0}: your progress is saved online.', this._account!.name) : 'Sign in to save online and play co-op through the server.'));
      select(signedIn ? (this.signOutButton?.gameObject ?? null) : (this.nameInput?.gameObject ?? null));
    } else {
      this.setStatus(status);
      select(this.accountButton?.gameObject ?? null);
    }
  }

  /** The co-op panel (true) or the main buttons. */
  showCoop(on: boolean, status: string): void {
    this.accountPanel?.setActive(false);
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

  private refreshAccountButton(): void {
    const label = this.accountButton?.getComponentInChildren(TextMeshProUGUI);
    const name = this._account?.name ?? '';
    if (label) label.text = name ? trf('Account: {0}', name) : tr('Sign In');
  }

  private async submitAccount(create: boolean): Promise<void> {
    const account = this._account;
    if (!account || this._busy) return;
    const name = (this.nameInput?.text ?? '').trim();
    const password = this.passwordInput?.text ?? '';
    if (!name || !password) {
      this.setStatus('Enter a name and a password.');
      select(name ? (this.passwordInput?.gameObject ?? null) : (this.nameInput?.gameObject ?? null));
      return;
    }
    this._busy = true;
    this.setStatus(create ? 'Creating your account…' : 'Signing in…');
    const error = await account.signIn(name, password, create);
    this._busy = false;
    if (error) {
      this.setStatus(error);
      AudioDirector.current?.playKey('ui.denied');
    } else AudioDirector.current?.playKey('ui.confirm');
    // success: GameRoot re-opens the screen with the online save
  }

  /** Updates what Continue resumes while the screen is open (the online save arrived). */
  setSaveInfo(saveInfo: string): void {
    const had = !!this.continueButton && this.continueButton.gameObject.activeSelf;
    this.continueButton?.gameObject.setActive(saveInfo !== '');
    if (this.saveText) this.saveText.text = saveInfo;
    if (!had && saveInfo !== '' && this.mainPanel?.activeSelf) select(this.continueButton?.gameObject ?? null);
  }

  setStatus(text: string): void {
    if (this.statusText) this.statusText.text = tr(text);
  }

  update(): void {
    const g = this.group;
    if (g && !this._open && g.alpha > 0) g.alpha = Math.max(0, g.alpha - Time.unscaledDeltaTime * this.fadeSpeed);
  }

  private makeSettingsButton(): void {
    const coop = this.coopButton;
    if (!coop || !this.onSettings) return;
    if (!this._settingsButton) {
      const go = instantiate(coop.gameObject, coop.transform.parent);
      go.name = 'Settings Button';
      go.transform.setSiblingIndex(coop.transform.getSiblingIndex() + 1);
      const label = go.getComponentInChildren(TextMeshProUGUI);
      if (label) label.text = tr('Settings');
      this._settingsButton = go.getComponent(Button);
    }
    const b = this._settingsButton;
    onClick(b, () => {
      if (!this._open) return;
      this.onSettings?.(() => select(b ? b.gameObject : null));
    });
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
