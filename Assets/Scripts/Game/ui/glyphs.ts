import { Application, RuntimePlatform } from '@pia/core';
import { Gamepad, Keyboard } from 'com.pia.inputsystem';

/** How inputs are named on screen: keyboard, a generic (Xbox-style) gamepad, the touch buttons or a console's own pad. */
export const SCHEME_KEYBOARD = 0;
export const SCHEME_GAMEPAD = 1;
export const SCHEME_3DS = 2;
export const SCHEME_TOUCH = 3;
export const SCHEME_SWITCH = 4;
export const SCHEME_VITA = 5;

/**
 * Names of the inputs of `HINT_ACTIONS` (Sim/content/types.ts) per scheme, in that order. Kept next to the bindings
 * of Assets/Settings/Lumera Controls.inputactions.json (console pads by position: south B, east A, west Y, north X on the 3DS / Switch; the Vita's rear panel = L2 / R2).
 */
const NAMES: string[][] = [
  // Move, Jump, Attack, Dash, Skill, Ultimate, Interact, Switch, Down, Up, Menu
  ['A / D', 'Space', 'J', 'L', 'E', 'Q', 'F', '1 2 3', 'S', 'W', 'Esc'],
  ['Left Stick', 'A', 'X', 'B', 'Y', 'RT', 'LB', 'LT', 'Down', 'Up', 'Menu'],
  ['Circle Pad', 'B', 'Y', 'A', 'X', 'ZR', 'L', 'ZL', 'Down', 'Up', 'START'],
  ['Stick', 'JUMP', 'ATK', 'DASH', 'SKILL', 'ULT', 'USE', 'SWAP', 'Stick down', 'Stick up', 'MENU'],
  ['Left Stick', 'B', 'Y', 'A', 'X', 'ZR', 'L', 'ZL', 'Down', 'Up', '+'],
  ['Left Stick', 'Cross', 'Square', 'Circle', 'Triangle', 'Rear Right', 'L', 'Rear Left', 'Down', 'Up', 'START'],
];
const ACTIONS = ['Move', 'Jump', 'Attack', 'Dash', 'Skill', 'Ultimate', 'Interact', 'Switch', 'Down', 'Up', 'Menu'];

/** Color of an input name inside a text. */
export const GLYPH_COLOR = '#ffd77a';

/**
 * The scheme in use: the console's pad on a console, touch buttons where they are shown, else the last device that was
 * used (keyboard or gamepad; a connected pad counts until a key is pressed). `update` once per frame.
 */
export class InputScheme {
  static touch = false;
  private static _last = -1;

  // (web-only device code sits inside `!isConsolePlatform` branches: pia2cpp compiles them out)
  static get current(): number {
    if (InputScheme.touch) return SCHEME_TOUCH;
    if (InputScheme._last >= 0) return InputScheme._last;
    if (!Application.isConsolePlatform) return Gamepad.current ? SCHEME_GAMEPAD : SCHEME_KEYBOARD;
    if (Application.platform === RuntimePlatform.PSP2) return SCHEME_VITA;
    if (Application.platform === RuntimePlatform.Switch) return SCHEME_SWITCH;
    return SCHEME_3DS;
  }

  static update(): void {
    if (!Application.isConsolePlatform) {
      const kb = Keyboard.current;
      if (kb && kb.anyKey.wasPressedThisFrame) InputScheme._last = SCHEME_KEYBOARD;
      const pad = Gamepad.current;
      if (
        pad &&
        (pad.buttonSouth.wasPressedThisFrame ||
          pad.buttonEast.wasPressedThisFrame ||
          pad.buttonWest.wasPressedThisFrame ||
          pad.buttonNorth.wasPressedThisFrame ||
          pad.startButton.wasPressedThisFrame ||
          pad.leftStick.left.isPressed ||
          pad.leftStick.right.isPressed ||
          pad.dpad.left.isPressed ||
          pad.dpad.right.isPressed)
      )
        InputScheme._last = SCHEME_GAMEPAD;
    }
  }
}

/** The on-screen name of an input (`HINT_ACTIONS` entry) in `scheme`, '' when unknown. */
export function inputName(action: string, scheme: number): string {
  const i = ACTIONS.indexOf(action);
  return i >= 0 ? NAMES[scheme][i] : '';
}

/** Replaces every `{Action}` of `text` by the input's name in brackets, colored. */
export function withGlyphs(text: string, scheme: number): string {
  let out = '';
  let from = 0;
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', from)) {
    const end = text.indexOf('}', i);
    if (end < 0) break;
    out += text.substring(from, i);
    out += `<color=${GLYPH_COLOR}>[${inputName(text.substring(i + 1, end), scheme)}]</color>`;
    from = end + 1;
  }
  return out + text.substring(from);
}
