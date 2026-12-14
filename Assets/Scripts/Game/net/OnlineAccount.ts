import { ContentDB } from '../../Sim/content/ContentDB';
import { Profile } from '../../Sim/rpg/Profile';
import { RemoteSession } from '../../Sim/session/RemoteSession';
import type { GameRoot } from '../GameRoot';
import { SaveStore } from '../save/SaveStore';
import type { TitleAccount, TitleChoice } from '../ui/TitleScreen';
import { BackendClient, BackendError } from './BackendClient';
import { type Online, RoomTicket } from './Online';

/**
 * The game's backend account (LumeraBackend, Docs/Backend.md): signing in, the server's content, the cloud save
 * (pulled after signing in and after co-op, pushed after every local save) and co-op rooms opened through the
 * server. Web builds only (GameRoot creates it outside the 3DS).
 */
export class OnlineAccount implements Online {
  readonly account: TitleAccount;
  private readonly _backend: BackendClient;
  private _contentVersion = 0;
  /** Revision of the cloud save this device last read / wrote. */
  private _rev = 0;
  private _pushing = false;
  private _pending: Profile | null = null;
  /** Writing the server's save locally (not pushed back). */
  private _pulling = false;

  constructor(
    private readonly root: GameRoot,
    baseUrl: string,
  ) {
    const b = new BackendClient(baseUrl);
    this._backend = b;
    this.account = {
      get name() {
        return b.name;
      },
      signIn: async (name, password, create) => {
        try {
          await b.signIn(name, password, create);
        } catch (e) {
          return e instanceof BackendError ? e.message : String(e);
        }
        await this.syncAccount();
        if (!root.session) root.showTitle();
        return '';
      },
      signOut: () => {
        b.signOut();
        this._rev = 0;
      },
    };
    SaveStore.onSaved = (p) => this.pushSave(p);
    if (b.signedIn) void this.resumeAccount();
  }

  get signedIn(): boolean {
    return this._backend.signedIn;
  }

  get contentVersion(): number {
    return this._contentVersion;
  }

  async openRoom(c: TitleChoice): Promise<RoomTicket> {
    const b = this._backend;
    try {
      const pass = c.kind === 'host' ? await b.hostRoom(c.code) : await b.joinRoom(c.code);
      if (pass.contentVersion !== this._contentVersion) await this.syncContent();
      return new RoomTicket(pass.socketUrl, pass.code, '');
    } catch (e) {
      return new RoomTicket('', '', e instanceof BackendError ? e.message : String(e));
    }
  }

  coopEnded(): void {
    const root = this.root;
    void this.pullSave(false).then(() => {
      if (!root.session && root.title?.isOpen) root.title.setSaveInfo(root.saveInfo());
    });
  }

  /** The saved session of the last run: resumed in the background, then the title shows the online save. */
  private async resumeAccount(): Promise<void> {
    if (!(await this._backend.resume())) return;
    await this.syncAccount();
    if (!this.root.session && this.root.title?.isOpen) this.root.showTitle();
  }

  /** After signing in: the server's content, then its save (or this device's progress for a fresh account). */
  private async syncAccount(): Promise<void> {
    await this.syncContent();
    await this.pullSave(true);
  }

  /** Uses the server's content when it differs from what the game runs. */
  private async syncContent(): Promise<void> {
    const b = this._backend;
    try {
      const v = await b.contentVersion();
      if (v.version === this._contentVersion) return;
      const bundle = await b.contentBundle();
      const db = new ContentDB();
      for (const [file, json] of Object.entries(bundle.files)) db.add(json, file);
      db.finish();
      if (this.root.session) return; // never swap the content under a running session
      this.root.useContent(db);
      this._contentVersion = bundle.version;
      console.log(`[Lumera] content v${bundle.version} from the server (${Object.keys(bundle.files).length} files)`);
    } catch (e) {
      console.warn(`[Lumera] server content not used: ${String((e as Error).message ?? e)}`);
    }
  }

  /**
   * The server's save becomes the local one. `adopt`: a fresh server save (never played) takes this device's
   * progress instead, so playing offline first loses nothing.
   */
  private async pullSave(adopt: boolean): Promise<void> {
    const b = this._backend;
    const db = this.root.contentDB!;
    try {
      const me = await b.me();
      const local = SaveStore.load(db);
      if (adopt && me.rev === 1 && me.profile.playTicks === 0 && local && local.playTicks > 0) {
        this._rev = await b.save(local.toJSON(), me.rev);
        console.log('[Lumera] this device\'s progress uploaded to the new account');
        return;
      }
      this._rev = me.rev;
      this._pulling = true;
      SaveStore.save(Profile.fromJSON(me.profile, db));
    } catch (e) {
      console.warn(`[Lumera] online save not read: ${String((e as Error).message ?? e)}`);
    } finally {
      this._pulling = false;
    }
  }

  /** Copies a local save to the cloud (one write at a time; the latest profile wins). Co-op rooms save themselves. */
  private pushSave(p: Profile): void {
    const b = this._backend;
    if (!b.signedIn || this._pulling || this.root.session instanceof RemoteSession) return;
    this._pending = p;
    if (this._pushing) return;
    this._pushing = true;
    void (async () => {
      while (this._pending) {
        const json = this._pending.toJSON();
        this._pending = null;
        try {
          this._rev = await b.save(json, this._rev);
        } catch (e) {
          if (e instanceof BackendError && e.code === 'conflict') {
            // another device wrote first: this one is being played, its progress wins
            const cur = e.body.current as { rev: number } | undefined;
            if (cur) {
              this._rev = cur.rev;
              this._pending ??= Profile.fromJSON(json, this.root.contentDB!);
            }
          } else console.warn(`[Lumera] online save failed: ${String((e as Error).message ?? e)}`);
        }
      }
      this._pushing = false;
    })();
  }
}
