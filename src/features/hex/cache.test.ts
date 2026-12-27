import { vi } from "vitest";
import { PageCache, PAGE } from "./cache";
import { call } from "../../lib/ipc";
vi.mock("../../lib/ipc", () => ({
  call: vi.fn(async () => new ArrayBuffer(65536)),
}));
beforeEach(() => {
  vi.clearAllMocks();
});

function deferred() {
  let fulfill!: (value: ArrayBuffer) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<ArrayBuffer>((resolve, fail) => {
    fulfill = resolve;
    reject = fail;
  });
  return { promise, reject, fulfill };
}

it("deduplicates in-flight pages independently of the finished-page LRU", async () => {
  const first = deferred();
  vi.mocked(call).mockReturnValueOnce(first.promise);
  const c = new PageCache(1);
  const a = c.get("a", 0n, PAGE);
  await c.get("b", 0n, PAGE);
  const again = c.get("a", 0n, PAGE);
  expect(again).toBe(a);
  expect(call).toHaveBeenCalledTimes(2);
  first.fulfill(new ArrayBuffer(Number(PAGE)));
  expect(await a).toBe(await again);
  expect(c.count).toBe(1);
});

it("does not let a failure before clear evict a replacement request", async () => {
  const first = deferred();
  vi.mocked(call).mockReturnValueOnce(first.promise);
  const c = new PageCache(2);
  const old = c.get("a", 0n, PAGE);
  c.clear("a");
  const current = await c.get("a", 0n, PAGE);
  first.reject(new Error("old read failed"));
  await expect(old).rejects.toThrow("old read failed");
  expect(await c.get("a", 0n, PAGE)).toBe(current);
  expect(call).toHaveBeenCalledTimes(2);
});

it("caps concurrent reads, discards old completions and cancels queued reads on close", async () => {
  const gate = deferred();
  const c = new PageCache(128);
  for (let i = 0; i < 6; i++) vi.mocked(call).mockReturnValueOnce(gate.promise);
  const range = c.range("a", 0n, 16n * PAGE, 16n * PAGE);
  expect(call).toHaveBeenCalledTimes(6);
  c.clear("a");
  const assertion = expect(range).rejects.toMatchObject({ name: "AbortError" });
  gate.fulfill(new ArrayBuffer(Number(PAGE)));
  await assertion;
  expect(c.count).toBe(0);
  expect(call).toHaveBeenCalledTimes(6);
  await c.get("b", 0n, PAGE);
  expect(c.count).toBe(1);
});

it("preserves actual bytes at an unaligned 5 GiB boundary and rejects truncated IPC", async () => {
  const c = new PageCache(2);
  const n = 5n << 30n;
  const first = new Uint8Array(Number(PAGE));
  first.set([1, 2], first.length - 2);
  vi.mocked(call)
    .mockResolvedValueOnce(first.buffer)
    .mockResolvedValueOnce(new Uint8Array([3]).buffer);
  expect(Array.from(await c.range("a", n - 2n, n + 1n, n + 1n))).toEqual([
    1, 2, 3,
  ]);
  expect(await c.range("b", 7n, 7n, 8n)).toHaveLength(0);
  expect(call).toHaveBeenCalledTimes(2);
  vi.mocked(call).mockResolvedValueOnce(new ArrayBuffer(2));
  await expect(c.range("b", 0n, 4n, 4n)).rejects.toThrow("Incomplete page");
  await expect(c.range("b", -1n, 1n, 4n)).rejects.toThrow(RangeError);
  expect(() => c.resize(-1)).toThrow(RangeError);
});
it("evicts old pages, isolates documents and fetches distant bytes directly", async () => {
  const c = new PageCache(2);
  const n = 5n << 30n;
  await c.range("a", n - 4n, n, n);
  expect(call).toHaveBeenCalledWith("read", {
    id: "a",
    offset: String(n - PAGE),
    length: 65536,
  });
  await c.get("a", 0n, n);
  await c.get("b", 0n, n);
  expect(c.count).toBe(2);
  await c.get("a", n - PAGE, n);
  expect(call).toHaveBeenCalledTimes(4);
  c.clear("a");
  expect(c.count).toBe(1);
});

it("bounds a burst of distant reads and releases queued document references", async () => {
  const gate = deferred();
  const c = new PageCache(128);
  for (let i = 0; i < 6; i++) vi.mocked(call).mockReturnValueOnce(gate.promise);
  const burst = Array.from({ length: 55 }, (_, i) =>
    c.get("a", BigInt(i) * PAGE, 55n * PAGE),
  );
  const outcome = Promise.allSettled(burst);
  expect(call).toHaveBeenCalledTimes(6);
  c.clear();
  gate.fulfill(new ArrayBuffer(Number(PAGE)));
  const results = await outcome;
  expect(
    results.filter(
      (v) => v.status === "rejected" && v.reason instanceof RangeError,
    ),
  ).toHaveLength(1);
  expect(
    results.filter(
      (v) => v.status === "rejected" && v.reason instanceof DOMException,
    ),
  ).toHaveLength(54);
  expect(call).toHaveBeenCalledTimes(6);
  expect(c.count).toBe(0);
});

it("releases all cached pages after 100 document lifecycles with distant reads", async () => {
  const c = new PageCache(3);
  const size = 5n << 30n;
  for (let i = 0; i < 100; i++) {
    const id = String(i);
    await Promise.all(
      [0n, PAGE, size / 2n, size - PAGE].map((start) =>
        c.range(id, start, start + 16n, size),
      ),
    );
    expect(c.count).toBe(3);
    c.clear(id);
    expect(c.count).toBe(0);
  }
  expect(call).toHaveBeenCalledTimes(400);
});
