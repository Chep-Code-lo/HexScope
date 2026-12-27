import type { Row } from "./types";

// Sizes in character-based results differ from their byte spans on disk.
// Reject unmapped offsets instead of jumping to the previous selection.
export function rowRange(row: Row, fileSize: string) {
  const offset = String(row.offset);
  if (!/^\d+$/.test(offset)) return;
  const start = BigInt(offset);
  const size = BigInt(fileSize);
  if (start >= size) return;
  const raw = String(row.size ?? (row.encoding ? row.bytes : row.length) ?? 1);
  const length = /^\d+$/.test(raw) ? BigInt(raw) : 1n;
  const end =
    length > 0n && length <= size - start ? start + length - 1n : start;
  return { start, end };
}
