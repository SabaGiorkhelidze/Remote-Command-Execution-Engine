/**
 * Docker multiplexes stdout/stderr of non-TTY containers into frames:
 * [stream type (1 byte), 0, 0, 0, payload size (uint32 BE)] + payload.
 * Returns the payloads in order. Falls back to plain text if the buffer is not framed.
 */
export function demuxDockerLogs(buffer: Buffer): string {
  const parts: Buffer[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (offset + 8 > buffer.length || buffer[offset] > 2) return buffer.toString("utf8");
    const size = buffer.readUInt32BE(offset + 4);
    const end = offset + 8 + size;
    if (end > buffer.length) return buffer.toString("utf8");
    parts.push(buffer.subarray(offset + 8, end));
    offset = end;
  }
  return Buffer.concat(parts).toString("utf8");
}

export function toLogLines(text: string): string[] {
  return text.split(/\r?\n/).filter((line) => line.length > 0);
}
