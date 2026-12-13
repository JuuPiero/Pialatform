/**
 * Player input of one tick: bits of the buttons held. Edges (pressed this tick) are found by the Sim by comparing
 * with the previous tick, so the network only needs to send held bits (lost / duplicated packets can't create
 * phantom presses).
 */
export const BTN_LEFT = 1;
export const BTN_RIGHT = 2;
export const BTN_UP = 4;
export const BTN_DOWN = 8;
export const BTN_JUMP = 16;
export const BTN_ATTACK = 32;
export const BTN_DASH = 64;
export const BTN_SKILL = 128;
export const BTN_ULTIMATE = 256;
export const BTN_INTERACT = 512;
/** Switch to party member 1 / 2 / 3. */
export const BTN_SWAP1 = 1024;
export const BTN_SWAP2 = 2048;
export const BTN_SWAP3 = 4096;

/** Held buttons of the current tick + the previous one. */
export class InputState {
  held = 0;
  prev = 0;

  /** Starts a new tick with the given held bits. */
  feed(buttons: number): void {
    this.prev = this.held;
    this.held = buttons;
  }

  down(bit: number): boolean {
    return (this.held & bit) !== 0;
  }

  pressed(bit: number): boolean {
    return (this.held & bit) !== 0 && (this.prev & bit) === 0;
  }

  released(bit: number): boolean {
    return (this.held & bit) === 0 && (this.prev & bit) !== 0;
  }

  /** -1, 0 or 1 from Left / Right. */
  get moveX(): number {
    return (this.held & BTN_RIGHT ? 1 : 0) - (this.held & BTN_LEFT ? 1 : 0);
  }
}
