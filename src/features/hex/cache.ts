import { call } from "../../lib/ipc";
export const PAGE = 65536n;
export class PageCache {
  private pages = new Map<string, Promise<Uint8Array>>();
  constructor(private capacity: number) {}
  get count() {
    return this.pages.size;
  }
  get(id: string, start: bigint, len: bigint) {
    const key = id + ":" + start;
    let promise = this.pages.get(key);
    if (promise) this.pages.delete(key);
    else
      promise = call("read", {
        id,
        offset: String(start),
        length: Number(len - start < PAGE ? len - start : PAGE),
      })
        .then((buf) => new Uint8Array(buf))
        .catch((e) => {
          this.pages.delete(key);
          throw e;
        });
    this.pages.set(key, promise);
    while (this.pages.size > this.capacity)
      this.pages.delete(this.pages.keys().next().value!);
    return promise;
  }
  async range(id: string, start: bigint, end: bigint, size: bigint) {
    if (start < 0n || end > size || end - start > 1048576n || end < start)
      throw new RangeError("Range · 1 MiB");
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
    for (const key of this.pages.keys())
      if (!id || key.startsWith(id + ":")) this.pages.delete(key);
  }
  resize(mib: number) {
    this.capacity = mib * 16;
    this.clear();
  }
}
export const cache = new PageCache(128);
