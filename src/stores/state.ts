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
  docs.setState((s) => ({
    tabs: s.tabs.map((t) => (t.id === id ? { ...t, ...patch } : t)),
  }));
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
  if (native) persist();
}
let queue = Promise.resolve();
export async function refreshTab(id: string) {
  try {
    const doc = await call("refresh", { id });
    await close(id);
    await add([doc]);
  } catch (e) {
    error(e);
  }
}
function persist() {
  const value = prefs.getState();
  queue = queue.then(() => call("settings", { value })).catch(error);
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
export async function add(files: Doc[], view = "overview") {
  for (const doc of files) {
    const old = docs.getState().tabs.find((t) => t.key === doc.key);
    if (old && (old.stale || doc.changed)) {
      await close(old.id);
    } else if (old) {
      activate(old.id);
      if (old.id !== doc.id) await call("release", { id: doc.id });
      continue;
    }
    docs.setState((s) => ({
      tabs: [...s.tabs, { ...doc, view }],
      active: doc.id,
      screen: view,
    }));
    if (doc.changed)
      toast(
        prefs.getState().lang === "vi"
          ? "File đã thay đổi · không khôi phục vị trí"
          : "File changed · old selection skipped",
      );
    const onFailure = (e: unknown) => {
      if (docs.getState().tabs.some((t) => t.id === doc.id)) error(e);
    };
    void call("structure", { id: doc.id })
      .then((structure) => update(doc.id, { structure }))
      .catch(onFailure);
    void call("notes", { id: doc.id })
      .then((notes) => update(doc.id, { notes }))
      .catch(onFailure);
    if (prefs.getState().auto) void run(doc.id, "hash");
  }
  if (files.length) await reload();
}
export async function reload() {
  library.setState(await call("boot"));
}
export async function open(compare = false, key?: string) {
  ui.setState((s) => ({ busy: s.busy + 1, dialog: "" }));
  try {
    const files = key
      ? [await call("recent", { key })]
      : await call("pick", { multiple: true });
    if (files.length) {
      await add(files);
      if (compare) go("diff");
    }
  } catch (e) {
    error(e);
  } finally {
    ui.setState((s) => ({ busy: s.busy - 1 }));
  }
}
export async function close(id: string) {
  const s = docs.getState(),
    index = s.tabs.findIndex((t) => t.id === id),
    tabs = s.tabs.filter((t) => t.id !== id),
    next = tabs[Math.min(index, tabs.length - 1)];
  docs.setState({
    tabs,
    ...(s.active === id
      ? { active: next?.id ?? "", screen: next?.view ?? "home" }
      : {}),
  });
  cache.clear(id);
  for (const k of latest.keys()) if (k.startsWith(id)) latest.delete(k);
  const positions = { ...selection.getState() };
  delete positions[id];
  selection.setState(positions, true);
  jobs.setState((s) => ({
    items: Object.fromEntries(
      Object.entries(s.items).filter(([, j]) => j.doc !== id && j.other !== id),
    ),
  }));
  await call("release", { id }).catch(error);
}
const latest = new Map<string, symbol>();
export async function run(
  id: string,
  kind: string,
  options: Record<string, unknown> = {},
) {
  const key = id + kind,
    token = Symbol();
  latest.set(key, token);
  try {
    const job = await call("start", { id, kind, options });
    if (
      latest.get(key) !== token ||
      !docs.getState().tabs.some((t) => t.id === id)
    )
      return;
    const set = (j: Job) =>
      jobs.setState((s) => ({ items: { ...s.items, [key]: j } }));
    set(job);
    let last = job;
    while (["Running", "Queued"].includes(last.status)) {
      await new Promise((r) => setTimeout(r, 160));
      if (jobs.getState().items[key]?.id !== job.id) return;
      last = await call("poll", { job: job.id });
      if (jobs.getState().items[key]?.id !== job.id) return;
      set(last);
    }
    if (last.status === "Failed") error(last.error);
    return last;
  } catch (e) {
    if (
      latest.get(key) === token &&
      docs.getState().tabs.some((t) => t.id === id)
    )
      error(e);
  }
}
export async function saveSession() {
  await queue;
  const workspace = library.getState().workspace.id;
  if (!workspace) return Promise.resolve();
  const s = docs.getState();
  const value: Session = {
    tabs: s.tabs.map((t) => ({
      key: t.key,
      offset: String(selection.getState()[t.id]?.at ?? 0n),
      view: t.view,
    })),
    active: current()?.key ?? "",
    layout: layout.getState(),
  };
  return call("save_session", { workspace, value });
}
export async function restore(boot: Boot) {
  library.setState(boot);
  prefs.setState({ ...defaults, ...boot.settings });
  cache.resize(prefs.getState().cache);
  if (!boot.session) {
    layout.setState({
      side: 216,
      right: 284,
      bottom: 0,
      split: "none",
      ratio: 50,
    });
    return;
  }
  layout.setState(boot.session.layout);
  for (const tab of boot.session.tabs) {
    try {
      const d = await call("recent", { key: tab.key });
      await add([d], tab.view);
      if (!d.changed && BigInt(tab.offset) < BigInt(d.size))
        select(d.id, BigInt(tab.offset));
    } catch (e) {
      error(e);
    }
  }
  const a = docs.getState().tabs.find((t) => t.key === boot.session?.active);
  if (a) activate(a.id);
}
export async function space(action: string, value: string) {
  try {
    if (["open", "create", "close"].includes(action)) {
      await saveSession();
      const boot = await call("workspace", { action, value });
      for (const t of docs.getState().tabs) await close(t.id);
      await restore(boot);
    } else library.setState(await call("workspace", { action, value }));
  } catch (e) {
    error(e);
  }
}
