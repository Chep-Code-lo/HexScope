import { cache } from "../features/hex/cache";
import { create } from "zustand";
import type {
  Doc,
  Layout,
  Preferences,
  Boot,
  Structure,
  Note,
  Job,
  Session,
} from "../lib/types";
import { call, native } from "../lib/ipc";
export const defaults: Preferences = {
  lang: "en",
  theme: "dark",
  font: "JetBrains Mono Variable",
  fontSize: 13,
  dense: false,
  accent: "",
  motion: true,
  bpr: 16,
  upper: true,
  decimal: false,
  little: true,
  workers: 2,
  cache: 8,
  limit: 2000,
  restore: false,
  recent: true,
  auto: false,
  learn: false,
  redteam: true,
};
export const prefs = create<Preferences>(() => defaults);
export const layout = create<Layout>(() => ({
  side: 216,
  right: 284,
  bottom: 0,
  split: "none",
  ratio: 50,
}));
export const library = create<Boot>(() => ({
  recent: [],
  spaces: [],
  workspace: { id: "", name: "" },
  settings: {},
  session: null,
}));
export type Tab = Doc & {
  view: string;
  stale?: boolean;
  structure?: Structure;
  notes?: Note[];
};
export const docs = create<{ tabs: Tab[]; active: string; screen: string }>(
  () => ({ tabs: [], active: "", screen: "home" }),
);
export const ui = create<{
  dialog: string;
  message: string;
  error: string;
  busy: number;
  drag: boolean;
  focus: boolean;
}>(() => ({
  dialog: "",
  message: "",
  error: "",
  busy: 0,
  drag: false,
  focus: false,
}));
export const jobs = create<{ items: Record<string, Job> }>(() => ({
  items: {},
}));
export const selection = create<Record<string, { at: bigint; end: bigint }>>(
  () => ({}),
);
export const emptySelection = { at: 0n, end: 0n };
export const select = (id: string, at: bigint, end = at) =>
  selection.setState({ [id]: { at, end } });
export const useCurrent = () =>
  docs((s) => s.tabs.find((f) => f.id === s.active));
export const current = () =>
  docs.getState().tabs.find((f) => f.id === docs.getState().active);
export function update(id: string, patch: Partial<Tab>) {
  docs.setState((s) => {
    const index = s.tabs.findIndex((t) => t.id === id);
    if (index < 0) return s;
    const tabs = s.tabs.slice();
    tabs[index] = { ...tabs[index], ...patch };
    return { tabs };
  });
}
export const error = (e: unknown) =>
  ui.setState({
    error:
      e instanceof Error
        ? e.message
        : typeof e === "string"
          ? e
          : JSON.stringify(e),
  });
let timer: ReturnType<typeof setTimeout>;
export function toast(message: string) {
  ui.setState({ message });
  clearTimeout(timer);
  timer = setTimeout(() => ui.setState({ message: "" }), 2800);
}
export function copy(value: string) {
  navigator.clipboard
    .writeText(value)
    .then(() =>
      toast(prefs.getState().lang === "vi" ? "Đã sao chép" : "Copied"),
    )
    .catch(error);
}
export function change(value: Partial<Preferences>) {
  prefs.setState(value);
  if (!native) return;
  pending = prefs.getState();
  clearTimeout(debounce);
  if (value.recent !== undefined) void flushSettings().catch(error);
  else debounce = setTimeout(() => void flushSettings().catch(error), 160);
}
let debounce: ReturnType<typeof setTimeout>;
let pending: Preferences | undefined;
let writing: Promise<void> | undefined;
async function flushSettings() {
  clearTimeout(debounce);
  while (pending) {
    if (!writing) {
      const value = pending;
      writing = call("settings", { value })
        .then(() => {
          if (pending === value) pending = undefined;
        })
        .finally(() => {
          writing = undefined;
        });
    }
    await writing;
  }
}
// The native store has one active workspace. Order operations that change it
// or consume its file keys, without serializing reads or analysis work.
let transition = Promise.resolve();
function ordered(work: () => Promise<void>) {
  const task = transition.then(work);
  transition = task.catch(() => {});
  return task;
}
export function changeNotes(
  id: string,
  edit: { change: Note } | { remove: string },
) {
  return ordered(async () => {
    const notes = await call("notes", { id, ...edit });
    update(id, { notes });
  });
}
export const globalViews = [
  "home",
  "files",
  "recent",
  "workspaces",
  "rules",
  "modules",
  "settings",
  "help",
  "about",
  "redteam",
];
export function go(screen: string) {
  const doc = current();
  if (!globalViews.includes(screen)) {
    if (!doc) return;
    if (screen === "inspector") {
      layout.setState({ right: 284 });
      screen = "hex";
    }
    update(doc.id, { view: screen });
  }
  docs.setState({ screen });
  ui.setState({ dialog: "" });
}
export function activate(id: string) {
  const t = docs.getState().tabs.find((f) => f.id === id);
  if (t) docs.setState({ active: id, screen: t.view });
}
function findTab(id: string) {
  return docs.getState().tabs.find((t) => t.id === id);
}
function hydrate(doc: Doc) {
  if (doc.changed)
    toast(
      prefs.getState().lang === "vi"
        ? "File đã thay đổi · không khôi phục vị trí"
        : "File changed · old selection skipped",
    );
  const onFailure = (e: unknown) => {
    if (findTab(doc.id)) error(e);
  };
  // Queue the small workspace read before a potentially large structure response.
  void call("notes", { id: doc.id })
    .then((notes) => {
      // A completed edit contains a newer snapshot than this initial read.
      if (findTab(doc.id)?.notes === undefined) update(doc.id, { notes });
    })
    .catch(onFailure);
  void call("structure", { id: doc.id })
    .then((structure) => update(doc.id, { structure }))
    .catch(onFailure);
  if (prefs.getState().auto) void run(doc.id, "hash");
}
async function attach(doc: Doc, view: string) {
  const old = docs.getState().tabs.find((t) => t.key === doc.key);
  if (old && (old.stale || doc.changed)) {
    await close(old.id);
  } else if (old) {
    activate(old.id);
    if (old.id !== doc.id) await call("release", { id: doc.id });
    return old.id;
  }
  docs.setState((s) => ({
    tabs: [...s.tabs, { ...doc, view }],
    active: doc.id,
    screen: view,
  }));
  skippedSession = false;
  deferredTabs = deferredTabs.filter((t) => t.key !== doc.key);
  hydrate(doc);
  return doc.id;
}
async function reloadRecent() {
  const recent = await call("list_recent_files");
  library.setState({ recent });
}
async function attachFiles(files: Doc[], view = "overview") {
  for (const doc of files) await attach(doc, view);
  // Reopening the current first item changes only SQLite's opened timestamp.
  // The list displays id, path and name. Keep Rust authoritative for reorders.
  const first = library.getState().recent[0];
  if (
    files.length === 1 &&
    first &&
    first.id === files[0].key &&
    first.name === files[0].name &&
    first.path === files[0].path
  )
    return;
  if (files.length) await reloadRecent();
}
export function add(files: Doc[], view = "overview") {
  const workspace = library.getState().workspace.id;
  return ordered(async () => {
    if (workspace && workspace !== library.getState().workspace.id) {
      for (const { id } of files) await call("release", { id }).catch(error);
      error(
        prefs.getState().lang === "vi"
          ? "Không gian đã thay đổi. Hãy mở lại file."
          : "Workspace changed. Please reopen the files.",
      );
      return;
    }
    await attachFiles(files, view);
  });
}
export async function open(compare = false, key?: string) {
  ui.setState((s) => ({ busy: s.busy + 1, dialog: "" }));
  try {
    await ordered(async () => {
      await flushSettings();
      const files = key
        ? [await call("recent", { key })]
        : await call("pick", { multiple: true });
      if (files.length) {
        await attachFiles(files);
        if (compare) go("diff");
      }
    });
  } catch (e) {
    error(e);
  } finally {
    ui.setState((s) => ({ busy: s.busy - 1 }));
  }
}
function forget(id: string) {
  cache.clear(id);
  for (const [key, request] of latest)
    if (request.doc === id || request.other === id) latest.delete(key);
  const positions = { ...selection.getState() };
  delete positions[id];
  selection.setState(positions, true);
  jobs.setState((s) => ({
    items: Object.fromEntries(
      Object.entries(s.items).filter(([, j]) => j.doc !== id && j.other !== id),
    ),
  }));
}
export async function close(id: string) {
  const s = docs.getState(),
    index = s.tabs.findIndex((t) => t.id === id);
  if (index < 0) return;
  const tabs = s.tabs.filter((t) => t.id !== id),
    next = tabs[Math.min(index, tabs.length - 1)];
  docs.setState({
    tabs,
    ...(s.active === id
      ? { active: next?.id ?? "", screen: next?.view ?? "home" }
      : {}),
  });
  forget(id);
  await call("release", { id }).catch(error);
}
export function refreshTab(id: string) {
  return ordered(async () => {
    if (!findTab(id)) return;
    let doc: Doc;
    try {
      doc = await call("refresh", { id });
    } catch (e) {
      if (findTab(id)) error(e);
      return;
    }
    const tab = findTab(id);
    if (!tab) {
      await call("release", { id: doc.id });
      return;
    }
    // Refresh already retired the old native handle. Keep this slot, focus
    // and view even if the user navigated elsewhere during the request.
    const position = selection.getState()[id];
    forget(id);
    if (
      position &&
      !doc.changed &&
      !tab.stale &&
      position.at < BigInt(doc.size) &&
      position.end < BigInt(doc.size)
    )
      select(doc.id, position.at, position.end);
    docs.setState((s) => ({
      tabs: s.tabs.map((t) => (t.id === id ? { ...doc, view: t.view } : t)),
      active: s.active === id ? doc.id : s.active,
    }));
    hydrate(doc);
    await reloadRecent();
  }).catch(error);
}
const latest = new Map<string, { doc: string; kind: string; other?: string }>();
const starting = new Map<string, Promise<Job | undefined>>();
export function invalidateScans() {
  for (const [key, request] of latest)
    if (request.kind === "yara") latest.delete(key);
  jobs.setState((s) => ({
    items: Object.fromEntries(
      Object.entries(s.items).filter(([, job]) => job.kind !== "yara"),
    ),
  }));
}
export async function run(
  id: string,
  kind: string,
  options: Record<string, unknown> = {},
) {
  const key = id + kind,
    other = typeof options.other === "string" ? options.other : undefined,
    request = { doc: id, kind, other };
  if (!findTab(id) || (other && !findTab(other))) return;
  latest.set(key, request);
  const current = () => latest.get(key) === request;
  const set = (job: Job) =>
    jobs.setState((s) => ({ items: { ...s.items, [key]: job } }));
  const previous = jobs.getState().items[key];
  if (previous) {
    const items = { ...jobs.getState().items };
    delete items[key];
    jobs.setState({ items });
  }
  // Rust replaces the previous job of the same kind as soon as start arrives.
  // Order only the starts, skip obsolete queued submissions, never wait for
  // the whole analysis before starting its replacement.
  const start = async () =>
    current() ? call("start", { id, kind, options }) : undefined;
  const prior = starting.get(key);
  const launch = prior ? prior.then(start, start) : start();
  starting.set(key, launch);
  let last: Job | undefined;
  try {
    try {
      last = await launch;
    } finally {
      if (starting.get(key) === launch) starting.delete(key);
    }
    if (!last) return;
    if (!current()) {
      // A scan submission may have reached Rust after a rule edit invalidated
      // the known job IDs. Do not keep that stale scan running.
      if (kind === "yara" && ["Queued", "Running"].includes(last.status))
        void call("cancel", { job: last.id }).catch(error);
      return;
    }
    set(last);
    while (["Running", "Queued"].includes(last.status)) {
      await new Promise((r) => setTimeout(r, 160));
      if (!current() || jobs.getState().items[key]?.id !== last.id) return;
      last = await call("poll", { job: last.id });
      if (!current() || jobs.getState().items[key]?.id !== last.id) return;
      set(last);
    }
    if (last.status === "Failed") error(last.error);
    return last;
  } catch (e) {
    if (!current()) return;
    // A terminal result can be evicted by clear_cache before the next poll.
    // Explicit cancellation is different: Rust returns a Job with that status.
    if (last && e === "JobCancelled") {
      if (jobs.getState().items[key]?.id === last.id) {
        const items = { ...jobs.getState().items };
        delete items[key];
        jobs.setState({ items });
      }
      return;
    }
    const held = last ?? previous;
    if (held && ["Queued", "Running"].includes(held.status))
      void call("cancel", { job: held.id }).catch(error);
    if (last) set({ ...last, status: "Failed", error: String(e) });
    error(e);
  } finally {
    if (current()) latest.delete(key);
  }
}
// A temporarily unavailable path must not disappear from the next automatic save.
let deferredTabs: Session["tabs"] = [];
let skippedSession = false;
async function snapshot() {
  await flushSettings();
  const { workspace, session } = library.getState();
  if (!workspace.id) return;
  const s = docs.getState();
  if (skippedSession && !s.tabs.length) return;
  const value: Session = {
    tabs: [
      ...s.tabs.map((t) => ({
        key: t.key,
        offset: String(selection.getState()[t.id]?.at ?? 0n),
        view: t.view,
      })),
      ...deferredTabs,
    ],
    active:
      current()?.key ?? (deferredTabs.length ? (session?.active ?? "") : ""),
    layout: layout.getState(),
  };
  await call("save_session", { workspace: workspace.id, value });
}
export function saveSession() {
  return ordered(snapshot);
}
async function restoreSession(boot: Boot, startup = false) {
  library.setState(boot);
  if (!pending) prefs.setState({ ...defaults, ...boot.settings });
  cache.resize(prefs.getState().cache);
  deferredTabs = [];
  skippedSession = startup && !!boot.session && !boot.settings.restore;
  if (!boot.session || skippedSession) {
    layout.setState(layout.getInitialState());
    return;
  }
  layout.setState({ ...layout.getInitialState(), ...boot.session.layout });
  for (const tab of boot.session.tabs) {
    try {
      const d = await call("recent", { key: tab.key });
      const id = await attach(d, tab.view || "overview");
      if (
        !d.changed &&
        /^\d+$/.test(tab.offset) &&
        BigInt(tab.offset) < BigInt(d.size)
      )
        select(id, BigInt(tab.offset));
    } catch (e) {
      deferredTabs.push(tab);
      error(e);
    }
  }
  const a = docs.getState().tabs.find((t) => t.key === boot.session?.active);
  if (a) activate(a.id);
  if (docs.getState().tabs.length) await reloadRecent();
}
export function restore(boot: Boot) {
  return ordered(() => restoreSession(boot));
}
export function initialize(alive: () => boolean) {
  return ordered(async () => {
    if (!alive()) return;
    const boot = await call("boot");
    if (!alive()) return;
    await restoreSession(boot, true);
    if (!alive()) return;
    const files = await call("initial");
    if (alive()) await attachFiles(files);
    else for (const { id } of files) await call("release", { id });
  });
}
export function space(action: string, value: string) {
  return ordered(async () => {
    if (["open", "create", "close"].includes(action)) {
      await snapshot();
      const boot = await call("workspace", { action, value });
      for (const t of docs.getState().tabs) await close(t.id);
      await restoreSession(boot);
    } else library.setState(await call("workspace", { action, value }));
  }).catch(error);
}
