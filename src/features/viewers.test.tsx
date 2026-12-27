import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useLayoutEffect } from "react";
import { vi } from "vitest";
import * as ipc from "../lib/ipc";
import * as state from "../stores/state";
import type { Job, Row } from "../lib/types";
import { Progress } from "../components/Data";
import { Hex, Inspector } from "./hex/Hex";
import { cache } from "./hex/cache";
import { Diff } from "./Diff";
import { Charts } from "./Charts";

function tab(id: string, size = "1"): state.Tab {
  return {
    id,
    key: id,
    name: id,
    path: id,
    size,
    format: "Binary",
    modified: "",
    created: "",
    magic: "",
    permissions: "read-only",
    changed: false,
    view: "hex",
  };
}
const scanning: Job = {
  id: "scan",
  doc: "a",
  kind: "yara",
  status: "Running",
  progress: null,
  started: 0,
  duration: 10,
  error: null,
};
function deferred<T>() {
  let resolve!: (r: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
beforeEach(() => {
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(240);
  vi.spyOn(ipc, "call").mockResolvedValue(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  cache.clear();
  state.selection.setState({}, true);
  state.prefs.setState(state.defaults);
  state.docs.setState({ tabs: [], active: "", screen: "home" });
  state.jobs.setState({ items: {} });
  state.ui.setState({ dialog: "", error: "" });
});

it("blocks duplicate cancellation and reports timeouts separately from cancellation", async () => {
  const { rerender } = render(<Progress job={scanning} />);
  const cancel = screen.getByRole<HTMLButtonElement>("button", {
    name: "Cancel",
  });
  expect(screen.getByRole("progressbar").hasAttribute("value")).toBe(false);
  fireEvent.click(cancel);
  fireEvent.click(cancel);
  expect(cancel.disabled).toBe(true);
  expect(ipc.call).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toContain(
    "Cancellation requested",
  );
  rerender(
    <Progress job={{ ...scanning, status: "Failed", error: "Timeout" }} />,
  );
  expect(screen.getByText("Scan timed out")).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
  rerender(<Progress job={{ ...scanning, id: "new" }} />);
  expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false);
});

it("allows retry if cancellation fails while a job is still active", async () => {
  state.jobs.setState({ items: { ayara: scanning } });
  vi.mocked(ipc.call).mockRejectedValueOnce(new Error("ipc unavailable"));
  render(<Progress job={scanning} />);
  const cancel = screen.getByRole<HTMLButtonElement>("button", {
    name: "Cancel",
  });
  fireEvent.click(cancel);
  await waitFor(() => expect(cancel.disabled).toBe(false));
  expect(state.ui.getState().error).toBe("ipc unavailable");
});

it("coalesces rapid switches through hydrated documents without delaying a new file", async () => {
  vi.useFakeTimers();
  try {
    const tabs = ["a", "b", "c"].map((id) => ({ ...tab(id), notes: [] }));
    state.docs.setState({ tabs, active: "a", screen: "hex" });
    vi.mocked(ipc.call).mockResolvedValue({ ASCII: "LAST" });
    const view = render(<Inspector key="a" d={tabs[0]} />);
    for (const d of tabs.slice(1)) {
      act(() => state.activate(d.id));
      view.rerender(<Inspector key={d.id} d={d} />);
      await act(async () => vi.advanceTimersByTimeAsync(10));
    }
    expect(ipc.call).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(20));
    expect(ipc.call).toHaveBeenCalledExactlyOnceWith("inspect", {
      id: "c",
      offset: "0",
      little: true,
    });
    expect(screen.getByText("LAST")).toBeTruthy();
    view.unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("shares only pending inspector requests across remounts and revalidates later", async () => {
  const pending = deferred<Row>();
  vi.mocked(ipc.call)
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce({ ASCII: "REFRESH" });
  const doc = tab("same");
  const first = render(<Inspector d={doc} />);
  expect(ipc.call).toHaveBeenCalledTimes(1);
  first.unmount();
  const second = render(<Inspector d={doc} />);
  expect(ipc.call).toHaveBeenCalledTimes(1);
  await act(async () => pending.resolve({ ASCII: "CURRENT" }));
  expect(screen.getByText("CURRENT")).toBeTruthy();
  second.unmount();
  render(<Inspector d={doc} />);
  await screen.findByText("REFRESH");
  expect(ipc.call).toHaveBeenCalledTimes(2);
});

it("never commits one document's inspector values under another document's offset", async () => {
  const old = deferred<Row>();
  vi.mocked(ipc.call)
    .mockResolvedValueOnce({ ASCII: "FIRST" })
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce({ ASCII: "THIRD" });
  const commits: string[] = [];
  function Probe({ d }: { d: state.Tab }) {
    useLayoutEffect(() => {
      commits.push(document.querySelector(".inspect")?.textContent ?? "");
    }, [d]);
    return <Inspector d={d} />;
  }
  const { rerender } = render(<Probe d={tab("a")} />);
  await screen.findByText("FIRST");
  rerender(<Probe d={tab("b")} />);
  expect(commits[1]).not.toContain("FIRST");
  await waitFor(() => expect(ipc.call).toHaveBeenCalledTimes(2));
  rerender(<Probe d={tab("c")} />);
  await screen.findByText("THIRD");
  await act(async () => old.resolve({ ASCII: "STALE" }));
  expect(screen.queryByText("STALE")).toBeNull();
  expect(screen.getByText("THIRD")).toBeTruthy();
});

it.each([8, 16, 32])(
  "requests only the last byte of a sparse 5 GiB file at %i bytes per row",
  async (bpr) => {
    const at = 5n << 30n;
    state.prefs.setState({ bpr });
    state.select("a", at);
    vi.mocked(ipc.call).mockResolvedValueOnce(new Uint8Array([0xa5]).buffer);
    const { container } = render(<Hex d={tab("a", String(at + 1n))} />);
    await waitFor(() =>
      expect(container.querySelector(".cursor")?.textContent).toBe("A5"),
    );
    expect(ipc.call).toHaveBeenCalledExactlyOnceWith("read", {
      id: "a",
      offset: String(at),
      length: 1,
    });
    expect(container.querySelectorAll("[data-at]")).toHaveLength(2);
    expect(container.querySelector(".cursor")?.getAttribute("data-at")).toBe(
      String(at),
    );
  },
);

it.each([8, 16, 32])(
  "keeps loading groups selectable without mounting placeholder byte grids at %i B/row",
  async (bpr) => {
    const pending = deferred<ArrayBuffer>();
    vi.mocked(ipc.call).mockReturnValueOnce(pending.promise);
    state.prefs.setState({ bpr });
    const { container } = render(<Hex d={tab("a", "256")} />);
    const selector = `.hexrow[aria-busy] > [data-first="${bpr}"]`;
    await waitFor(() => expect(container.querySelector(selector)).toBeTruthy());
    const group = container.querySelector(selector)!;
    vi.spyOn(group, "getBoundingClientRect").mockReturnValue(
      new DOMRect(10, 0, 80, 20),
    );
    expect(container.querySelectorAll(".hexrow > [data-at]")).toHaveLength(bpr);
    fireEvent.pointerDown(group, { button: 0, buttons: 1, clientX: 45 });
    fireEvent.pointerUp(window);
    const at = BigInt(bpr + 3);
    expect(state.selection.getState().a.at).toBe(at);
    await act(async () =>
      pending.resolve(new Uint8Array(256).fill(255).buffer),
    );
    await waitFor(() =>
      expect(container.querySelector(".cursor")?.textContent).toBe("FF"),
    );
    expect(container.querySelector(".cursor")?.getAttribute("data-at")).toBe(
      String(at),
    );
    expect(container.querySelector(selector)).toBeNull();
  },
);

it("stops dragging on pointer cancellation and keeps the keyboard selection in sync", async () => {
  vi.mocked(ipc.call).mockResolvedValueOnce(new Uint8Array([1, 2, 3]).buffer);
  const { container } = render(<Hex d={tab("a", "3")} />);
  await waitFor(() =>
    expect(container.querySelector('[data-at="2"]')?.textContent).toBe("03"),
  );
  const bytes = container.querySelectorAll(".hexrow > [data-at]");
  fireEvent.pointerDown(bytes[0], { button: 0, buttons: 1 });
  fireEvent.pointerOver(bytes[1], { buttons: 1 });
  expect(state.selection.getState().a).toEqual({ at: 1n, end: 0n });
  fireEvent.pointerCancel(window);
  fireEvent.pointerOver(bytes[2], { buttons: 1 });
  expect(state.selection.getState().a).toEqual({ at: 1n, end: 0n });
  fireEvent.keyDown(screen.getByRole("grid"), {
    key: "ArrowRight",
    shiftKey: true,
  });
  expect(state.selection.getState().a).toEqual({ at: 2n, end: 0n });
  expect(ipc.call).toHaveBeenCalledTimes(1);
});

it("does not apply a late search after leaving Hex Viewer", async () => {
  const pending = deferred<Job>();
  const job: Job = {
    ...scanning,
    id: "search",
    kind: "search",
    status: "Completed",
  };
  vi.spyOn(state, "run").mockReturnValueOnce(pending.promise);
  vi.mocked(ipc.call).mockResolvedValueOnce(new Uint8Array([1, 2]).buffer);
  state.ui.setState({ dialog: "find" });
  const { unmount } = render(<Hex d={tab("a", "2")} />);
  fireEvent.change(screen.getByPlaceholderText("Search"), {
    target: { value: "01" },
  });
  fireEvent.submit(document.querySelector("form")!);
  expect(state.run).toHaveBeenCalledTimes(1);
  unmount();
  state.jobs.setState({ items: { asearch: job } });
  state.select("a", 1n);
  await act(async () => pending.resolve(job));
  expect(ipc.call).toHaveBeenCalledTimes(1);
  expect(state.selection.getState().a.at).toBe(1n);
});

it("hides old diff bytes as soon as the partner changes and ignores a stale right side", async () => {
  const [a, b, c] = [tab("a"), tab("b"), tab("c")];
  const pending = deferred<ArrayBuffer>();
  state.docs.setState({ tabs: [a, b, c], active: "a", screen: "diff" });
  vi.mocked(ipc.call)
    .mockResolvedValueOnce(new Uint8Array([0x41]).buffer)
    .mockResolvedValueOnce(new Uint8Array([0x42]).buffer)
    .mockReturnValueOnce(pending.promise);
  render(<Diff d={a} />);
  await screen.findByText("42");
  const partner = screen.getByRole("combobox");
  fireEvent.change(partner, { target: { value: "c" } });
  expect(screen.queryByText("42")).toBeNull();
  fireEvent.change(partner, { target: { value: "b" } });
  await screen.findByText("42");
  await act(async () => pending.resolve(new Uint8Array([0x43]).buffer));
  expect(screen.queryByText("43")).toBeNull();
  expect(ipc.call).toHaveBeenCalledTimes(3);
});

it("does not fetch a hidden entropy page when displaying a structural map", () => {
  const d = tab("a");
  d.structure = {
    format: "ELF",
    arch: "I386",
    bits: 32,
    endian: "Little",
    entry: "0",
    headers: [],
    sections: [{ offset: "0", size: "1", name: "test", kind: "section" }],
    imports: [],
    exports: [],
    resources: [],
    warnings: [],
  };
  state.jobs.setState({
    items: {
      aentropy: {
        ...scanning,
        id: "entropy",
        kind: "entropy",
        status: "Completed",
      },
    },
  });
  render(<Charts d={d} map />);
  expect(screen.getByText("test")).toBeTruthy();
  fireEvent.change(screen.getAllByRole("textbox")[0], {
    target: { value: "2" },
  });
  expect(screen.getByText("Invalid offset or range")).toBeTruthy();
  expect(ipc.call).not.toHaveBeenCalled();
});
