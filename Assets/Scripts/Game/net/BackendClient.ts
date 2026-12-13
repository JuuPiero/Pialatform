import { PlayerPrefs } from '@pia/core';
import type { SaveData } from '../../Sim/rpg/Profile';

/** PlayerPrefs key of the signed-in account (name + refresh token; the access token stays in memory). */
const KEY = 'lumera.account';

/** A failed backend call: the server's message (shown to the player) and its code. */
export class BackendError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Where a co-op room is: the realtime address and a one-time ticket. */
export class RoomPass {
  constructor(
    readonly code: string,
    readonly url: string,
    readonly ticket: string,
    readonly contentVersion: number,
  ) {}

  /** The WebSocket address with the ticket. */
  get socketUrl(): string {
    return `${this.url}?ticket=${encodeURIComponent(this.ticket)}`;
  }
}

export class ContentBundle {
  constructor(
    readonly version: number,
    readonly hash: string,
    readonly files: Record<string, unknown>,
  ) {}
}

export class PlayerData {
  constructor(
    readonly profile: SaveData,
    readonly rev: number,
  ) {}
}

/**
 * The game's side of the backend's REST API (GameDesign §7, LumeraBackend): accounts, the content bundle, the cloud
 * save and co-op room passes. Signing in keeps the refresh token in PlayerPrefs so the next start resumes the
 * session; an expired access token is refreshed once per failed call.
 */
export class BackendClient {
  private _access = '';
  private _refresh = '';
  private _name = '';
  private _refreshing: Promise<boolean> | null = null;

  constructor(readonly baseUrl: string) {
    try {
      const saved = JSON.parse(PlayerPrefs.getString(KEY, '') || 'null') as { name: string; refresh: string; server: string } | null;
      if (saved && saved.server === baseUrl) {
        this._name = saved.name;
        this._refresh = saved.refresh;
      }
    } catch {
      /* no saved account */
    }
  }

  /** Account name ('' = signed out). */
  get name(): string {
    return this._name;
  }

  get signedIn(): boolean {
    return this._refresh !== '';
  }

  /** Signs in (or creates the account); throws BackendError with the server's message. */
  async signIn(name: string, password: string, create: boolean): Promise<void> {
    const r = await this.send('POST', create ? '/auth/register' : '/auth/login', { name, password }, false);
    this.keep(r);
  }

  /** Resumes the saved session (false = it expired: signed out). */
  async resume(): Promise<boolean> {
    if (!this._refresh) return false;
    return this.refresh();
  }

  signOut(): void {
    if (this._refresh) void this.send('POST', '/auth/logout', { refreshToken: this._refresh }, false).catch(() => undefined);
    this.forget();
  }

  async contentVersion(): Promise<{ version: number; hash: string }> {
    return (await this.send('GET', '/content/version', undefined, false)) as { version: number; hash: string };
  }

  async contentBundle(): Promise<ContentBundle> {
    const r = (await this.send('GET', '/content/bundle', undefined, false)) as { version: number; hash: string; files: Record<string, unknown> };
    return new ContentBundle(r.version, r.hash, r.files);
  }

  async me(): Promise<PlayerData> {
    const r = (await this.send('GET', '/player/me')) as { profile: SaveData; rev: number };
    return new PlayerData(r.profile, r.rev);
  }

  /** Writes the cloud save based on `rev`; returns the new revision (409 BackendError: the server copy changed). */
  async save(profile: SaveData, rev: number): Promise<number> {
    return ((await this.send('PUT', '/player/save', { profile, rev })) as { rev: number }).rev;
  }

  async hostRoom(code = ''): Promise<RoomPass> {
    return this.pass((await this.send('POST', '/coop/rooms', { code })) as Record<string, unknown>);
  }

  async joinRoom(code: string): Promise<RoomPass> {
    return this.pass((await this.send('POST', `/coop/rooms/${encodeURIComponent(code)}/join`, {})) as Record<string, unknown>);
  }

  private pass(r: Record<string, unknown>): RoomPass {
    return new RoomPass(String(r.code), String(r.url), String(r.ticket), Number(r.contentVersion));
  }

  private async refresh(): Promise<boolean> {
    this._refreshing ??= (async () => {
      try {
        this.keep(await this.send('POST', '/auth/refresh', { refreshToken: this._refresh }, false));
        return true;
      } catch (e) {
        // only a refused token signs out; a network error keeps the account for the next try
        if (e instanceof BackendError && e.status > 0) this.forget();
        return false;
      } finally {
        this._refreshing = null;
      }
    })();
    return this._refreshing;
  }

  private keep(r: unknown): void {
    const t = r as { accessToken: string; refreshToken: string; account: { name: string } };
    this._access = t.accessToken;
    this._refresh = t.refreshToken;
    this._name = t.account.name;
    PlayerPrefs.setString(KEY, JSON.stringify({ name: this._name, refresh: this._refresh, server: this.baseUrl }));
    PlayerPrefs.save();
  }

  private forget(): void {
    this._access = this._refresh = this._name = '';
    PlayerPrefs.deleteKey(KEY);
    PlayerPrefs.save();
  }

  private async send(method: string, path: string, body?: unknown, authed = true): Promise<unknown> {
    if (authed && !this._access && !(await this.refresh())) throw new BackendError('Signed out: sign in again.', 401, 'unauthorized');
    let res = await this.fetch(method, path, body, authed);
    if (authed && res.status === 401 && (await this.refresh())) res = await this.fetch(method, path, body, authed);
    let json: Record<string, unknown> = {};
    try {
      json = (await res.json()) as Record<string, unknown>;
    } catch {
      /* empty body */
    }
    if (!res.ok) throw new BackendError(String(json.error ?? `HTTP ${res.status}`), res.status, String(json.code ?? ''), json);
    return json;
  }

  private async fetch(method: string, path: string, body: unknown, authed: boolean): Promise<Response> {
    try {
      return await fetch(this.baseUrl + path, {
        method,
        headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(authed ? { authorization: `Bearer ${this._access}` } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new BackendError(`Can't reach the server (${this.baseUrl}).`, 0, 'offline');
    }
  }
}
