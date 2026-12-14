import { MonoBehaviour, Vector2, field } from '@pia/core';
import { InputActionAsset, type InputAction } from 'com.pia.inputsystem';
import {
  BTN_ATTACK,
  BTN_DASH,
  BTN_DOWN,
  BTN_INTERACT,
  BTN_JUMP,
  BTN_LEFT,
  BTN_RIGHT,
  BTN_SKILL,
  BTN_SWAP1,
  BTN_SWAP2,
  BTN_SWAP3,
  BTN_ULTIMATE,
  BTN_UP,
} from '../../Sim/core/input';

/** Stick / d-pad deflection that counts as a direction. */
const DEADZONE = 0.4;

/**
 * Turns the Input System's "Player" action map into the Sim's held-button bits, once per frame. Rebinding,
 * gamepads and touch controls all happen at the action level; the Sim only ever sees bits.
 */
export class PlayerInputSource extends MonoBehaviour {
  @field(InputActionAsset) actions: InputActionAsset | null = null;
  /**
   * Scripted input for automated play tests (overrides the devices while non-empty): steps `<buttons>:<frames>`
   * separated by ';', buttons = letters L R U D J A S (dash) K (skill) Q (ultimate) I 1 2 3 (switch), '-' = none.
   * E.g. "R:40;A:6;-:4;A:6".
   */
  replay = '';

  private _replay: number[] = [];
  private _replaySource = '';
  private _replayFrame = 0;

  private _move: InputAction | null = null;
  /** "Next character" (gamepad): becomes the switch bit of the member after the field one. */
  private _next: InputAction | null = null;
  private _buttons: (InputAction | null)[] = [];
  private _bits: number[] = [];
  private readonly _v = new Vector2();

  awake(): void {
    const a = this.actions;
    if (!a) {
      console.warn('[Lumera] PlayerInputSource: no Input Actions asset assigned');
      return;
    }
    this._move = a.findAction('Player/Move');
    this._buttons = [
      a.findAction('Player/Jump'),
      a.findAction('Player/Attack'),
      a.findAction('Player/Dash'),
      a.findAction('Player/Skill'),
      a.findAction('Player/Ultimate'),
      a.findAction('Player/Interact'),
      a.findAction('Player/Switch1'),
      a.findAction('Player/Switch2'),
      a.findAction('Player/Switch3'),
    ];
    this._bits = [BTN_JUMP, BTN_ATTACK, BTN_DASH, BTN_SKILL, BTN_ULTIMATE, BTN_INTERACT, BTN_SWAP1, BTN_SWAP2, BTN_SWAP3];
    this._next = a.findAction('Player/SwitchNext');
  }

  onEnable(): void {
    this.actions?.enable();
  }

  onDisable(): void {
    this.actions?.disable();
  }

  /** The held buttons right now; `active` / `partySize` turn "next character" into a switch bit. */
  read(active = 0, partySize = 1): number {
    if (this.replay) return this.readReplay();
    let bits = 0;
    if (this._move) {
      const v = this._move.readValueInto(this._v);
      if (v.x < -DEADZONE) bits |= BTN_LEFT;
      else if (v.x > DEADZONE) bits |= BTN_RIGHT;
      if (v.y > DEADZONE) bits |= BTN_UP;
      else if (v.y < -DEADZONE) bits |= BTN_DOWN;
    }
    for (let i = 0; i < this._buttons.length; i++) {
      const action = this._buttons[i];
      if (action && action.isPressed()) bits |= this._bits[i];
    }
    if (partySize > 1 && this._next && this._next.isPressed()) bits |= BTN_SWAP1 << (active + 1) % partySize;
    return bits;
  }

  private readReplay(): number {
    if (this.replay !== this._replaySource) {
      this._replaySource = this.replay;
      this._replay = parseReplay(this.replay);
      this._replayFrame = 0;
    }
    const f = this._replayFrame++;
    return f < this._replay.length ? this._replay[f] : 0;
  }
}

const REPLAY_BITS: Record<string, number> = {
  L: BTN_LEFT,
  R: BTN_RIGHT,
  U: BTN_UP,
  D: BTN_DOWN,
  J: BTN_JUMP,
  A: BTN_ATTACK,
  S: BTN_DASH,
  K: BTN_SKILL,
  Q: BTN_ULTIMATE,
  I: BTN_INTERACT,
  '1': BTN_SWAP1,
  '2': BTN_SWAP2,
  '3': BTN_SWAP3,
};

/** One entry of held bits per frame. */
function parseReplay(text: string): number[] {
  const frames: number[] = [];
  for (const step of text.split(';')) {
    const [keys, count] = step.trim().split(':');
    let bits = 0;
    for (const k of keys ?? '') bits |= REPLAY_BITS[k.toUpperCase()] ?? 0;
    for (let i = 0, n = Number(count) || 1; i < n; i++) frames.push(bits);
  }
  return frames;
}
