import { MonoBehaviour, Vector2, field } from '@pia/core';
import { InputActionAsset, type InputAction } from 'com.pia.inputsystem';
import { BTN_ATTACK, BTN_DASH, BTN_DOWN, BTN_INTERACT, BTN_JUMP, BTN_LEFT, BTN_RIGHT, BTN_SKILL, BTN_UP } from '../../Sim/core/input';

/** Stick / d-pad deflection that counts as a direction. */
const DEADZONE = 0.4;

/**
 * Turns the Input System's "Player" action map into the Sim's held-button bits, once per frame. Rebinding,
 * gamepads and touch controls all happen at the action level; the Sim only ever sees bits.
 */
export class PlayerInputSource extends MonoBehaviour {
  @field(InputActionAsset) actions: InputActionAsset | null = null;

  private _move: InputAction | null = null;
  private _buttons: [InputAction | null, number][] = [];
  private readonly _v = new Vector2();

  awake(): void {
    const a = this.actions;
    if (!a) {
      console.warn('[Lumera] PlayerInputSource: no Input Actions asset assigned');
      return;
    }
    this._move = a.findAction('Player/Move');
    this._buttons = [
      [a.findAction('Player/Jump'), BTN_JUMP],
      [a.findAction('Player/Attack'), BTN_ATTACK],
      [a.findAction('Player/Dash'), BTN_DASH],
      [a.findAction('Player/Skill'), BTN_SKILL],
      [a.findAction('Player/Interact'), BTN_INTERACT],
    ];
  }

  onEnable(): void {
    this.actions?.enable();
  }

  onDisable(): void {
    this.actions?.disable();
  }

  /** The held buttons right now. */
  read(): number {
    let bits = 0;
    if (this._move) {
      const v = this._move.readValueInto(this._v);
      if (v.x < -DEADZONE) bits |= BTN_LEFT;
      else if (v.x > DEADZONE) bits |= BTN_RIGHT;
      if (v.y > DEADZONE) bits |= BTN_UP;
      else if (v.y < -DEADZONE) bits |= BTN_DOWN;
    }
    for (const [action, bit] of this._buttons) if (action?.isPressed()) bits |= bit;
    return bits;
  }
}
