import type { Party } from '../../../Sim/actors/Party';
import type { ContentDB } from '../../../Sim/content/ContentDB';
import type { Command } from '../../../Sim/rpg/Command';
import type { Profile } from '../../../Sim/rpg/Profile';
import type { RpgArt } from '../RpgArt';

/** What the menu / shop screens read and how they act: the local party's profile, and commands to the Session. */
export interface MenuContext {
  content: ContentDB;
  profile: Profile;
  party: Party;
  /** The room the party is in. */
  readonly room: string;
  art: RpgArt | null;
  /** Sends a command (applied by the Sim; the screens re-read the profile afterwards). */
  send(c: Command): void;
}
