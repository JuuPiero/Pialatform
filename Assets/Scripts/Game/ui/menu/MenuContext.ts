import type { GameObject } from '@pia/core';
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
  /** Opens the talent tree of a member over the menu. */
  openTalents(member: string): void;
}

/** A tab panel of the GameMenu: rebuilt from the profile, and the control to select when it opens. */
export interface Panel {
  readonly gameObject: GameObject;
  readonly first: GameObject | null;
  refresh(ctx: MenuContext): void;
}
