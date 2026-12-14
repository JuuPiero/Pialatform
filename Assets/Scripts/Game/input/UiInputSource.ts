import { MonoBehaviour, Vector2, field } from '@pia/core';
import { InputActionAsset, type InputAction } from 'com.pia.inputsystem';

/**
 * The "UI" action map's buttons the screens poll themselves (open / close the menu, cancel, switch tabs).
 * Navigate / Submit / Cancel on the selected control are the EventSystem's (InputSystemUIInputModule reads the same
 * map), so keyboard, gamepad and mouse all drive the same Buttons.
 */
export class UiInputSource extends MonoBehaviour {
  @field(InputActionAsset) actions: InputActionAsset | null = null;

  private _menu: InputAction | null = null;
  private _cancel: InputAction | null = null;
  private _submit: InputAction | null = null;
  private _prev: InputAction | null = null;
  private _next: InputAction | null = null;
  private _navigate: InputAction | null = null;
  private readonly _v = new Vector2();

  awake(): void {
    const a = this.actions;
    if (!a) return;
    this._menu = a.findAction('UI/Menu');
    this._cancel = a.findAction('UI/Cancel');
    this._submit = a.findAction('UI/Submit');
    this._prev = a.findAction('UI/TabPrev');
    this._next = a.findAction('UI/TabNext');
    this._navigate = a.findAction('UI/Navigate');
  }

  onEnable(): void {
    for (const x of [this._menu, this._cancel, this._submit, this._prev, this._next, this._navigate]) x?.enable();
  }

  get menu(): boolean {
    return this._menu?.wasPressedThisFrame() === true;
  }

  get cancel(): boolean {
    return this._cancel?.wasPressedThisFrame() === true;
  }

  get submit(): boolean {
    return this._submit?.wasPressedThisFrame() === true;
  }

  /** -1 / +1 while Navigate is held left / right (stick past half way, arrows, d-pad), else 0. */
  get horizontal(): number {
    const n = this._navigate;
    if (!n) return 0;
    const v = n.readValueInto(this._v);
    return v.x < -0.5 ? -1 : v.x > 0.5 ? 1 : 0;
  }

  /** -1 / +1 when a tab switch was pressed this frame, else 0. */
  get tab(): number {
    return (this._next?.wasPressedThisFrame() ? 1 : 0) - (this._prev?.wasPressedThisFrame() ? 1 : 0);
  }
}
