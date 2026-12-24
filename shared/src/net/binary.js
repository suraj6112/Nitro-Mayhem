// Little-endian binary writing and reading for the network codec.

export class ByteWriter {
  constructor(size = 2048) {
    this.buffer = new ArrayBuffer(size);
    this.view = new DataView(this.buffer);
    this.bytesView = new Uint8Array(this.buffer);
    this.offset = 0;
  }

  reset() {
    this.offset = 0;
    return this;
  }

  ensure(n) {
    const need = this.offset + n;
    if (need <= this.buffer.byteLength) return;
    let size = this.buffer.byteLength * 2;
    while (size < need) size *= 2;
    const next = new ArrayBuffer(size);
    new Uint8Array(next).set(this.bytesView.subarray(0, this.offset));
    this.buffer = next;
    this.view = new DataView(next);
    this.bytesView = new Uint8Array(next);
  }

  u8(v) {
    this.ensure(1);
    this.view.setUint8(this.offset, v);
    this.offset += 1;
  }

  i8(v) {
    this.ensure(1);
    this.view.setInt8(this.offset, v);
    this.offset += 1;
  }

  u16(v) {
    this.ensure(2);
    this.view.setUint16(this.offset, v, true);
    this.offset += 2;
  }

  i16(v) {
    this.ensure(2);
    this.view.setInt16(this.offset, v, true);
    this.offset += 2;
  }

  u32(v) {
    this.ensure(4);
    this.view.setUint32(this.offset, v >>> 0, true);
    this.offset += 4;
  }

  f32(v) {
    this.ensure(4);
    this.view.setFloat32(this.offset, Number.isFinite(v) ? v : 0, true);
    this.offset += 4;
  }

  /** Writes raw bytes. */
  raw(bytes) {
    this.ensure(bytes.length);
    this.bytesView.set(bytes, this.offset);
    this.offset += bytes.length;
  }

  /** A copy of what has been written (safe to send while the writer is reused). */
  bytes() {
    return this.bytesView.slice(0, this.offset);
  }
}

/** Thrown when a message is shorter than its layout says. */
export class ShortMessageError extends RangeError {}

export class ByteReader {
  constructor(bytes) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.offset = 0;
    this.end = bytes.byteLength;
  }

  get remaining() {
    return this.end - this.offset;
  }

  need(n) {
    if (this.offset + n > this.end) throw new ShortMessageError('message too short');
  }

  u8() {
    this.need(1);
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  i8() {
    this.need(1);
    const v = this.view.getInt8(this.offset);
    this.offset += 1;
    return v;
  }

  u16() {
    this.need(2);
    const v = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return v;
  }

  i16() {
    this.need(2);
    const v = this.view.getInt16(this.offset, true);
    this.offset += 2;
    return v;
  }

  u32() {
    this.need(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }

  f32() {
    this.need(4);
    const v = this.view.getFloat32(this.offset, true);
    this.offset += 4;
    return v;
  }
}

/** Rounds v * scale into a signed integer range. */
export const quant = (v, scale, min, max) => {
  const q = Math.round((Number.isFinite(v) ? v : 0) * scale);
  return q < min ? min : q > max ? max : q;
};
