import { vi } from "vitest";
import { PageCache, PAGE } from "./cache";
import { call } from "../../lib/ipc";
vi.mock("../../lib/ipc", () => ({
  call: vi.fn(async () => new ArrayBuffer(65536)),
}));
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
