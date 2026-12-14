import type { TitleAccount, TitleChoice } from '../ui/TitleScreen';

/** Where a co-op room opened through the backend is: its socket address and code, or why it failed. */
export class RoomTicket {
  constructor(
    readonly url: string,
    readonly code: string,
    /** '' = opened. */
    readonly error: string,
  ) {}
}

/**
 * The backend account as GameRoot uses it (OnlineAccount: LumeraBackend over fetch). An interface so builds without
 * it (the 3DS, where GameRoot never creates one) don't compile the web client.
 */
export interface Online {
  readonly signedIn: boolean;
  /** What the title screen shows and calls (sign in / out). */
  readonly account: TitleAccount;
  /** Content version from the server (0 = the game's own files). */
  readonly contentVersion: number;
  /** Hosts / joins a room through the server. */
  openRoom(c: TitleChoice): Promise<RoomTicket>;
  /** A co-op room ended: the server saved the account's progress, read it back. */
  coopEnded(): void;
}
