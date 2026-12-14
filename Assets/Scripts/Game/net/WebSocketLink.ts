import type { NetLink } from '../../Sim/session/RemoteSession';

/**
 * A RemoteSession's connection to a co-op server over a WebSocket (binary frames). Messages sent before the socket
 * opens are queued; incoming frames go to `onMessage`, the end of the connection to `onClose` with a reason.
 */
export class WebSocketLink implements NetLink {
  private readonly _ws: WebSocket;
  private readonly _queue: Uint8Array[] = [];
  private _closed = false;

  constructor(
    readonly url: string,
    onMessage: (data: Uint8Array) => void,
    private readonly _onClose: (reason: string) => void,
  ) {
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      for (const d of this._queue) ws.send(d);
      this._queue.length = 0;
    };
    ws.onmessage = (e: MessageEvent) => {
      // binaryType arraybuffer: every binary message is an ArrayBuffer
      if (typeof e.data !== 'string') onMessage(new Uint8Array(e.data as ArrayBuffer));
    };
    // a refused connection fires error then close: report once, from close
    ws.onerror = () => {};
    ws.onclose = (e: CloseEvent) => this.finish(e.reason || (e.wasClean ? 'disconnected' : `can't reach ${url}`));
    this._ws = ws;
  }

  send(data: Uint8Array): void {
    if (this._closed) return;
    if (this._ws.readyState === WebSocket.OPEN) this._ws.send(data);
    else this._queue.push(data);
  }

  close(): void {
    if (this._closed) return;
    this._closed = true;
    this._ws.close();
  }

  private finish(reason: string): void {
    if (this._closed) return;
    this._closed = true;
    this._onClose(reason);
  }
}
