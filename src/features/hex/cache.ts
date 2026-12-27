import { call } from "../../lib/ipc";
export const PAGE = 65536n;
// A 1 MiB selection spans at most 17 pages. Reserve queue space for two
// simultaneous copies, the visible windows and their neighboring pages.
const MAX_READS = 6;
const MAX_WAITING = 48;
type WaitingRead = {
  key: string;
  start: () => void;
  cancel: () => void;
};
export class PageCache {
  private pages = new Map<string, Uint8Array>();
  private pending = new Map<string, Promise<Uint8Array>>();
  private waiting: WaitingRead[] = [];
  private active = 0;
  constructor(private capacity: number) {
    if (!Number.isSafeInteger(capacity) || capacity < 0)
      throw new RangeError("Page cache capacity");
  }
  get count() {
    return this.pages.size;
  }
  get(id: string, start: bigint, len: bigint) {
    const key = id + ":" + start;
    if (start < 0n || start >= len || start % PAGE !== 0n)
      return Promise.reject(new RangeError("Page offset"));
    const cached = this.pages.get(key);
    if (cached) {
      this.pages.delete(key);
      this.pages.set(key, cached);
      return Promise.resolve(cached);
    }
    const existing = this.pending.get(key);
    if (existing) return existing;
    if (this.waiting.length >= MAX_WAITING)
      return Promise.reject(new RangeError("Too many pending page reads"));
    const length = Number(len - start < PAGE ? len - start : PAGE);
    const promise: Promise<Uint8Array> = new Promise((resolve, reject) => {
      const cancel = () =>
        reject(new DOMException("Page invalidated", "AbortError"));
      const read = async () => {
        this.active++;
        try {
          const buf = await call("read", { id, offset: String(start), length });
          // A closed document or clear() may already have a new read at this key.
          if (this.pending.get(key) !== promise) return cancel();
          if (buf.byteLength !== length)
            throw new RangeError("Incomplete page read");
          const bytes = new Uint8Array(buf);
          this.pages.set(key, bytes);
          while (this.pages.size > this.capacity)
            this.pages.delete(this.pages.keys().next().value!);
          resolve(bytes);
        } catch (e) {
          reject(e);
        } finally {
          if (this.pending.get(key) === promise) this.pending.delete(key);
          this.active--;
          this.waiting.shift()?.start();
        }
      };
      this.waiting.push({ key, start: () => void read(), cancel });
    });
    this.pending.set(key, promise);
    if (this.active < MAX_READS) this.waiting.shift()?.start();
    return promise;
  }
  async range(id: string, start: bigint, end: bigint, size: bigint) {
    if (start < 0n || end > size || end - start > 1048576n || end < start)
      throw new RangeError("Range · 1 MiB");
    if (start === end) return new Uint8Array();
    const first = (start / PAGE) * PAGE,
      loads = [];
    for (let page = first; page < end; page += PAGE)
      loads.push(this.get(id, page, size));
    const pages = await Promise.all(loads);
    const offset = Number(start - first),
      length = Number(end - start);
    if (pages.length === 1) return pages[0].subarray(offset, offset + length);
    const bytes = new Uint8Array(length);
    let i = 0;
    pages.forEach((b, n) => {
      const part = b.subarray(n ? 0 : offset, (n ? 0 : offset) + length - i);
      bytes.set(part, i);
      i += part.length;
    });
    return bytes;
  }
  clear(id?: string) {
    const matches = (key: string) =>
      id === undefined || key.startsWith(id + ":");
    for (const key of this.pages.keys())
      if (matches(key)) this.pages.delete(key);
    for (const key of this.pending.keys())
      if (matches(key)) this.pending.delete(key);
    this.waiting = this.waiting.filter((entry) => {
      if (!matches(entry.key)) return true;
      entry.cancel();
      return false;
    });
  }
  resize(mib: number) {
    if (!Number.isSafeInteger(mib) || mib < 0 || mib > 64)
      throw new RangeError("Page cache size");
    this.capacity = mib * 16;
    this.clear();
  }
}
export const cache = new PageCache(128);
