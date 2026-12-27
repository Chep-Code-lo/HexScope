import { vi } from "vitest";
import { call } from "../lib/ipc";
import {
  open,
  close,
  activate,
  docs,
  select,
  selection,
  change,
  prefs,
  saveSession,
  restore,
  defaults,
  library,
  ui,
  add,
  changeNotes,
  refreshTab,
  jobs,
  run,
  go,
  initialize,
  invalidateScans,
  space,
} from "./state";
import type { Doc, Boot, Job, Note, Session } from "../lib/types";
vi.mock("../lib/ipc", () => ({ native: true, call: vi.fn() }));
const file = (key: string): Doc => ({
  id: key,
  key,
  path: "test/" + key,
  size: "12",
  format: "Binary",
  modified: "",
  created: "",
  magic: "",
  name: key,
  changed: false,
  permissions: "Read-only",
});
const boot: Boot = {
  recent: [],
  spaces: [],
  workspace: { id: "w", name: "Testing" },
  settings: {},
  session: null,
};
beforeEach(async () => {
  docs.setState({ tabs: [], active: "", screen: "home" });
  selection.setState({}, true);
  jobs.setState({ items: {} });
  ui.setState(ui.getInitialState());
  library.setState(boot);
  prefs.setState(defaults);
  vi.mocked(call).mockReset();
  vi.mocked(call).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case "pick":
        return [file("a"), file("b")];
      case "boot":
        return boot;
      case "list_recent_files":
        return boot.recent;
      case "recent":
        return file((args as { key: string }).key);
      case "notes":
        return [];
      default:
        return undefined;
    }
  });
  await restore(boot);
});
it("opens multiple files, keeps independent selections and closes active tab", async () => {
  await open();
  expect(docs.getState().active).toBe("b");
  select("b", 3n);
  activate("a");
  select("a", 8n);
  expect(selection.getState().b.at).toBe(3n);
  await close("a");
  expect(docs.getState().active).toBe("b");
  expect(selection.getState().a).toBeUndefined();
  expect(call).toHaveBeenCalledWith("release", { id: "a" });
});
it("reopens the first recent entry without a duplicate boot, reloads after a reorder", async () => {
  library.setState({ recent: [{ id: "a", name: "a", path: "test/a" }] });
  await open(false, "a");
  expect(call).toHaveBeenCalledWith("recent", { key: "a" });
  expect(count("boot")).toBe(0);
  expect(count("list_recent_files")).toBe(0);
  await close("a");
  await open(false, "b");
  expect(count("list_recent_files")).toBe(1);
  expect(count("boot")).toBe(0);
});
it("fetches only recent rows after multi-open and preserves the active workspace", async () => {
  const recent = [
    { id: "b", name: "b", path: "test/b" },
    { id: "a", name: "a", path: "test/a" },
  ];
  const saved = {
    ...boot,
    spaces: [{ id: "other", name: "other" }],
    settings: { lang: "vi" as const },
  };
  library.setState(saved);
  const previous = vi.mocked(call).getMockImplementation();
  vi.mocked(call).mockImplementation(async (cmd, args) =>
    cmd === "list_recent_files" ? recent : previous?.(cmd, args),
  );
  await open();
  expect(count("list_recent_files")).toBe(1);
  expect(count("boot")).toBe(0);
  expect(library.getState()).toEqual({ ...saved, recent });
  vi.mocked(call).mockResolvedValueOnce({ ...saved, recent: [] });
  await space("clear", "");
  expect(library.getState().recent).toEqual([]);
  expect(count("list_recent_files")).toBe(1);
});
it("persists preferences and restores workspace positions", async () => {
  change({ lang: "vi", theme: "light" });
  await saveSession();
  expect(call).toHaveBeenCalledWith("settings", {
    value: expect.objectContaining({ lang: "vi", theme: "light" }),
  });
  await restore({
    ...boot,
    settings: { lang: "vi" },
    session: {
      tabs: [{ key: "a", view: "hex", offset: "11" }],
      active: "a",
      layout: { side: 220, right: 0, bottom: 0, ratio: 50, split: "none" },
    },
  });
  expect(docs.getState().screen).toBe("hex");
  expect(selection.getState().a.at).toBe(11n);
  expect(prefs.getState().lang).toBe("vi");
});
it("does not reuse an offset after external modification", async () => {
  select("b", 0n);
  vi.mocked(call).mockResolvedValueOnce({ ...file("b"), changed: true });
  await restore({
    ...boot,
    session: {
      tabs: [{ key: "b", view: "hex", offset: "9" }],
      active: "b",
      layout: { side: 0, right: 0, bottom: 0, ratio: 50, split: "none" },
    },
  });
  expect(selection.getState().b.at).toBe(0n);
});
it("reports a rejected native picker", async () => {
  vi.mocked(call).mockRejectedValueOnce("PermissionDenied");
  await open();
  expect(ui.getState().error).toBe("PermissionDenied");
  expect(ui.getState().busy).toBe(0);
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const session: Session = {
  tabs: ["a", "b"].map((key) => ({ key, view: "hex", offset: "7" })),
  active: "a",
  layout: { side: 220, right: 0, bottom: 0, ratio: 50, split: "none" },
};
const count = (command: string) =>
  vi.mocked(call).mock.calls.filter(([cmd]) => cmd === command).length;

it("keeps the session intact when startup restoration is disabled", async () => {
  vi.mocked(call)
    .mockResolvedValueOnce({ ...boot, session })
    .mockResolvedValueOnce([]);
  await initialize(() => true);
  await saveSession();
  expect(count("recent")).toBe(0);
  expect(count("save_session")).toBe(0);
});

it("refreshes recents once per restore and retains temporarily unavailable files", async () => {
  await restore({ ...boot, session });
  expect(count("list_recent_files")).toBe(1);
  expect(count("boot")).toBe(0);
  expect(docs.getState().tabs).toHaveLength(2);
  await close("a");
  await close("b");
  vi.mocked(call).mockRejectedValueOnce("FileNotFound");
  await restore({ ...boot, session });
  expect(ui.getState().error).toBe("FileNotFound");
  await saveSession();
  expect(call).toHaveBeenLastCalledWith("save_session", {
    workspace: "w",
    value: expect.objectContaining({
      tabs: expect.arrayContaining(session.tabs),
    }),
  });
  await open(false, "a");
  await saveSession();
  expect(call).toHaveBeenLastCalledWith("save_session", {
    workspace: "w",
    value: expect.objectContaining({
      tabs: [session.tabs[1], { key: "a", view: "overview", offset: "0" }],
    }),
  });
});

it("orders workspace transitions and releases dropped handles from the old workspace", async () => {
  await open();
  const switched = deferred<Boot>();
  vi.mocked(call)
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => switched.promise);
  const first = space("open", "other");
  const late = add([file("dropped")]);
  const save = saveSession();
  switched.resolve({ ...boot, workspace: { id: "other", name: "Other" } });
  await Promise.all([first, late, save]);
  expect(call).toHaveBeenCalledWith("release", { id: "dropped" });
  expect(docs.getState().tabs).toEqual([]);
  expect(call).toHaveBeenLastCalledWith("save_session", {
    workspace: "other",
    value: expect.objectContaining({ tabs: [] }),
  });
});

it("coalesces settings, reports failed writes and retries before saving a session", async () => {
  change({ accent: "#000001" });
  change({ accent: "#000002" });
  vi.mocked(call).mockRejectedValueOnce("DatabaseError");
  await expect(saveSession()).rejects.toBe("DatabaseError");
  expect(count("save_session")).toBe(0);
  expect(count("settings")).toBe(1);
  await saveSession();
  expect(count("settings")).toBe(2);
  expect(call).toHaveBeenCalledWith("settings", {
    value: expect.objectContaining({ accent: "#000002" }),
  });
  expect(count("save_session")).toBe(1);
});

it("does not resurrect a closed tab when its refresh returns", async () => {
  await open();
  const reply = deferred<Doc>();
  vi.mocked(call).mockImplementationOnce(() => reply.promise);
  const refreshing = refreshTab("b");
  await vi.waitFor(() => expect(count("refresh")).toBe(1));
  await close("b");
  reply.resolve({ ...file("b"), id: "replacement" });
  await refreshing;
  expect(call).toHaveBeenCalledWith("release", { id: "replacement" });
  expect(docs.getState().tabs.map((d) => d.id)).toEqual(["a"]);
  expect(selection.getState().replacement).toBeUndefined();
});

it("retains the refreshed tab slot, view and range without stealing focus", async () => {
  await open();
  activate("a");
  go("hex");
  select("a", 8n, 3n);
  const reply = deferred<Doc>();
  vi.mocked(call).mockImplementationOnce(() => reply.promise);
  const refreshing = refreshTab("a");
  await vi.waitFor(() => expect(count("refresh")).toBe(1));
  activate("b");
  reply.resolve({ ...file("a"), id: "fresh" });
  await refreshing;
  expect(docs.getState().active).toBe("b");
  expect(docs.getState().tabs[0]).toMatchObject({ id: "fresh", view: "hex" });
  expect(selection.getState().fresh).toEqual({ at: 8n, end: 3n });
  expect(selection.getState().a).toBeUndefined();
  expect(count("release")).toBe(0);
});

it("ignores a late initial note read after a newer mutation", async () => {
  const read = deferred<Note[]>();
  vi.mocked(call)
    .mockResolvedValueOnce(undefined)
    .mockImplementationOnce(() => read.promise);
  await add([file("a")]);
  const note = {
    id: "n",
    body: "kept",
    offset: "4",
    length: "1",
    color: "#123456",
  };
  vi.mocked(call).mockResolvedValueOnce([note]);
  await changeNotes("a", { change: note });
  read.resolve([]);
  await read.promise;
  expect(docs.getState().tabs[0].notes).toEqual([note]);
});

const job = (id: string, kind = "hash"): Job => ({
  id,
  kind,
  doc: "a",
  started: 0,
  duration: 1,
  error: null,
  progress: 1,
  status: "Completed",
});
it("orders starts and skips superseded requests before they reach Rust", async () => {
  await open();
  const first = deferred<Job>();
  vi.mocked(call)
    .mockImplementationOnce(() => first.promise)
    .mockResolvedValueOnce(job("last"));
  const old = run("a", "hash");
  const skipped = run("a", "hash");
  const newest = run("a", "hash");
  expect(count("start")).toBe(1);
  first.resolve(job("old"));
  expect(await Promise.all([old, skipped, newest])).toEqual([
    undefined,
    undefined,
    job("last"),
  ]);
  expect(count("start")).toBe(2);
  expect(jobs.getState().items.ahash).toEqual(job("last"));
});

it("discards late diff starts when the peer closes and scans after rule changes", async () => {
  await open();
  const diff = deferred<Job>();
  vi.mocked(call).mockImplementationOnce(() => diff.promise);
  const pendingDiff = run("a", "diff", { other: "b" });
  await close("b");
  diff.resolve({ ...job("late", "diff"), other: "b" });
  expect(await pendingDiff).toBeUndefined();
  const scan = deferred<Job>();
  vi.mocked(call).mockImplementationOnce(() => scan.promise);
  jobs.setState({ items: { ahash: job("keep"), ayara: job("prior", "yara") } });
  const pendingScan = run("a", "yara");
  invalidateScans();
  scan.resolve({ ...job("scan", "yara"), status: "Queued" });
  expect(await pendingScan).toBeUndefined();
  expect(call).toHaveBeenCalledWith("cancel", { job: "scan" });
  expect(jobs.getState().items).toEqual({ ahash: job("keep") });
});

it("does not publish a stale poll while the next start is pending", async () => {
  await open();
  const poll = deferred<Job>();
  const next = deferred<Job>();
  vi.mocked(call)
    .mockResolvedValueOnce({ ...job("old"), status: "Running" })
    .mockImplementationOnce(() => poll.promise)
    .mockImplementationOnce(() => next.promise);
  vi.useFakeTimers();
  try {
    const old = run("a", "hash");
    await vi.advanceTimersByTimeAsync(160);
    expect(count("poll")).toBe(1);
    const newest = run("a", "hash");
    poll.resolve({ ...job("old"), status: "Failed", error: "stale" });
    expect(await old).toBeUndefined();
    expect(ui.getState().error).toBe("");
    expect(jobs.getState().items.ahash).toBeUndefined();
    next.resolve(job("last"));
    await newest;
    expect(jobs.getState().items.ahash.id).toBe("last");
  } finally {
    vi.useRealTimers();
  }
});

it("drops only the retired ID if cache cleanup wins the race with the final poll", async () => {
  await open();
  jobs.setState({ items: { asearch: job("keep", "search") } });
  vi.mocked(call)
    .mockResolvedValueOnce({ ...job("cleared"), status: "Queued" })
    .mockRejectedValueOnce("JobCancelled");
  vi.useFakeTimers();
  try {
    const done = run("a", "hash");
    await vi.advanceTimersByTimeAsync(500);
    expect(await done).toBeUndefined();
    expect(ui.getState().error).toBe("");
    expect(jobs.getState().items).toEqual({ asearch: job("keep", "search") });
    expect(count("poll")).toBe(1);
    expect(count("cancel")).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps a real poll failure visible and terminates polling", async () => {
  await open();
  vi.mocked(call)
    .mockResolvedValueOnce({ ...job("live"), status: "Running" })
    .mockRejectedValueOnce("Worker stopped");
  vi.useFakeTimers();
  try {
    const done = run("a", "hash");
    await vi.advanceTimersByTimeAsync(500);
    await done;
    expect(ui.getState().error).toBe("Worker stopped");
    expect(jobs.getState().items.ahash).toMatchObject({
      id: "live",
      status: "Failed",
      error: "Worker stopped",
    });
    expect(count("poll")).toBe(1);
    expect(call).toHaveBeenCalledWith("cancel", { job: "live" });
  } finally {
    vi.useRealTimers();
  }
});
