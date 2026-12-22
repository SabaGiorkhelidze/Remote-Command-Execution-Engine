/** Accumulates stream chunks up to `maxBytes`; further bytes are dropped and `truncated` is set. */
export class BoundedBuffer {
  private chunks: Buffer[] = [];
  private size = 0;
  truncated = false;

  constructor(private readonly maxBytes: number) {}

  push(chunk: Buffer | string): void {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    const remaining = this.maxBytes - this.size;
    if (remaining <= 0) {
      if (buf.length > 0) this.truncated = true;
      return;
    }
    if (buf.length > remaining) {
      this.chunks.push(buf.subarray(0, remaining));
      this.size += remaining;
      this.truncated = true;
      return;
    }
    this.chunks.push(buf);
    this.size += buf.length;
  }

  toString(): string {
    return Buffer.concat(this.chunks, this.size).toString("utf8");
  }
}
