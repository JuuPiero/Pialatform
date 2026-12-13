/**
 * Binary writer / reader of the network messages (little endian). Strings: a varint (length × 2 + 1 when every
 * code unit is ASCII) then one byte per character, or two (UTF-16 code units) otherwise — ids and JSON need no
 * TextEncoder (not every platform has one) and stay exact.
 */
export class ByteWriter {
  private _buf: Uint8Array;
  private _view: DataView;
  length = 0;

  constructor(capacity = 1024) {
    this._buf = new Uint8Array(capacity);
    this._view = new DataView(this._buf.buffer);
  }

  /** Starts a new message (keeps the storage). */
  reset(): void {
    this.length = 0;
  }

  /** A copy of the bytes written. */
  toBytes(): Uint8Array {
    return this._buf.slice(0, this.length);
  }

  u8(v: number): void {
    this.ensure(1);
    this._view.setUint8(this.length, v);
    this.length += 1;
  }

  bool(v: boolean): void {
    this.u8(v ? 1 : 0);
  }

  u16(v: number): void {
    this.ensure(2);
    this._view.setUint16(this.length, v, true);
    this.length += 2;
  }

  i32(v: number): void {
    this.ensure(4);
    this._view.setInt32(this.length, v, true);
    this.length += 4;
  }

  u32(v: number): void {
    this.ensure(4);
    this._view.setUint32(this.length, v, true);
    this.length += 4;
  }

  f32(v: number): void {
    this.ensure(4);
    this._view.setFloat32(this.length, v, true);
    this.length += 4;
  }

  /** Exact (state that the client re-simulates from must be bit for bit the server's). */
  f64(v: number): void {
    this.ensure(8);
    this._view.setFloat64(this.length, v, true);
    this.length += 8;
  }

  str(s: string): void {
    const n = s.length;
    let ascii = true;
    for (let i = 0; i < n && ascii; i++) if (s.charCodeAt(i) > 127) ascii = false;
    varint(this, n * 2 + (ascii ? 1 : 0));
    if (ascii) {
      this.ensure(n);
      for (let i = 0; i < n; i++) this._buf[this.length + i] = s.charCodeAt(i);
      this.length += n;
      return;
    }
    this.ensure(n * 2);
    for (let i = 0; i < n; i++) this._view.setUint16(this.length + i * 2, s.charCodeAt(i), true);
    this.length += n * 2;
  }

  bytes(b: Uint8Array): void {
    this.u32(b.length);
    this.ensure(b.length);
    this._buf.set(b, this.length);
    this.length += b.length;
  }

  private ensure(n: number): void {
    if (this.length + n <= this._buf.length) return;
    let cap = this._buf.length * 2;
    while (cap < this.length + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this._buf.subarray(0, this.length));
    this._buf = next;
    this._view = new DataView(next.buffer);
  }
}

export class ByteReader {
  private readonly _view: DataView;
  pos = 0;

  constructor(readonly data: Uint8Array) {
    this._view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get remaining(): number {
    return this.data.length - this.pos;
  }

  u8(): number {
    const v = this._view.getUint8(this.pos);
    this.pos += 1;
    return v;
  }

  bool(): boolean {
    return this.u8() !== 0;
  }

  u16(): number {
    const v = this._view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }

  i32(): number {
    const v = this._view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }

  u32(): number {
    const v = this._view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f32(): number {
    const v = this._view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }

  f64(): number {
    const v = this._view.getFloat64(this.pos, true);
    this.pos += 8;
    return v;
  }

  str(): string {
    const head = readVarint(this);
    const n = Math.floor(head / 2);
    const ascii = (head & 1) === 1;
    const size = ascii ? 1 : 2;
    let s = '';
    // chunks: String.fromCharCode with a huge argument list overflows the stack
    for (let i = 0; i < n; i += 4096) {
      const m = Math.min(4096, n - i);
      const codes: number[] = [];
      for (let k = 0; k < m; k++) codes.push(ascii ? this.data[this.pos + i + k] : this._view.getUint16(this.pos + (i + k) * 2, true));
      s += String.fromCharCode(...codes);
    }
    this.pos += n * size;
    return s;
  }

  bytes(): Uint8Array {
    const n = this.u32();
    const b = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return b;
  }
}

/**
 * Sends byte blobs as differences from the previous blob of the same key. The connection is reliable and ordered
 * (WebSocket), so the receiver always holds the same previous blob: unchanged bytes cost almost nothing.
 * Format: u8 mode (0 = raw blob, 1 = delta), then for a delta runs of (varint equal bytes, varint changed bytes,
 * changed bytes XOR previous) until the blob's length.
 */
export class DeltaEncoder {
  private readonly _prev = new Map<number, Uint8Array>();
  private readonly _seen = new Set<number>();

  /** Starts a message: keys not written until `end` are forgotten then. */
  begin(): void {
    this._seen.clear();
  }

  write(o: ByteWriter, key: number, blob: Uint8Array): void {
    this._seen.add(key);
    const prev = this._prev.get(key);
    this._prev.set(key, blob);
    if (!prev || prev.length !== blob.length) {
      o.u8(0);
      o.bytes(blob);
      return;
    }
    o.u8(1);
    const n = blob.length;
    let i = 0;
    while (i < n) {
      let same = 0;
      while (i + same < n && blob[i + same] === prev[i + same]) same++;
      i += same;
      let diff = 0;
      while (i + diff < n && blob[i + diff] !== prev[i + diff]) diff++;
      varint(o, same);
      varint(o, diff);
      for (let k = 0; k < diff; k++) o.u8(blob[i + k] ^ prev[i + k]);
      i += diff;
    }
  }

  end(): void {
    for (const k of this._prev.keys()) if (!this._seen.has(k)) this._prev.delete(k);
  }
}

export class DeltaDecoder {
  private readonly _prev = new Map<number, Uint8Array>();
  private readonly _seen = new Set<number>();

  begin(): void {
    this._seen.clear();
  }

  read(i: ByteReader, key: number): Uint8Array {
    this._seen.add(key);
    const mode = i.u8();
    let out: Uint8Array;
    if (mode === 0) out = i.bytes().slice();
    else {
      const prev = this._prev.get(key);
      if (!prev) throw new Error(`delta: no previous blob for ${key}`);
      out = prev.slice();
      let p = 0;
      while (p < out.length) {
        p += readVarint(i);
        const diff = readVarint(i);
        for (let k = 0; k < diff; k++) out[p + k] ^= i.u8();
        p += diff;
      }
    }
    this._prev.set(key, out);
    return out;
  }

  end(): void {
    for (const k of this._prev.keys()) if (!this._seen.has(k)) this._prev.delete(k);
  }
}

export function varint(o: ByteWriter, v: number): void {
  while (v >= 0x80) {
    o.u8((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  o.u8(v);
}

export function readVarint(i: ByteReader): number {
  let v = 0;
  let mul = 1;
  for (;;) {
    const b = i.u8();
    v += (b & 0x7f) * mul;
    if (b < 0x80) return v;
    mul *= 128;
  }
}
