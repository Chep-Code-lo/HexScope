import { useShallow } from "zustand/react/shallow";
import {
  memo,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from "react";
import { animate } from "motion/mini";
import { getCurrentWindow } from "@tauri-apps/api/window";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Activity,
  BookOpen,
  Bookmark,
  Box,
  Braces,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Columns2,
  Cpu,
  Database,
  File,
  FileCheck2,
  FileCode2,
  FileOutput,
  Files,
  FileText,
  FolderKanban,
  FolderOpen,
  GitCompareArrows,
  Grid2X2,
  History,
  House,
  Info,
  Layers3,
  ListTree,
  Logs,
  Map as MapIcon,
  Maximize,
  Minus,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  Rows2,
  ScanSearch,
  Search,
  Settings2,
  ShieldCheck,
  ShieldAlert,
  Skull,
  Square,
  StickyNote,
  TextCursorInput,
  Unplug,
  Workflow,
  X,
  ArrowDownToLine,
  ArrowUpFromLine,
  type LucideIcon,
} from "lucide-react";
import {
  activate,
  add,
  close,
  docs,
  error,
  go,
  jobs,
  layout,
  open,
  prefs,
  initialize,
  saveSession,
  ui,
  useCurrent,
  globalViews,
  library,
  copy,
} from "../stores/state";
import { call, native, size } from "../lib/ipc";
import type { Doc } from "../lib/types";
import { translate, useT } from "../lib/i18n";
import logo from "../assets/mark.svg";
import { Keys } from "./Home";
export const groups: [string, [string, LucideIcon][]][] = [
  [
    "workspace",
    [
      ["home", House],
      ["files", Files],
      ["recent", History],
      ["workspaces", FolderKanban],
    ],
  ],
  [
    "structure",
    [
      ["overview", Grid2X2],
      ["headers", ListTree],
      ["sections", Layers3],
      ["imports", ArrowDownToLine],
      ["exports", ArrowUpFromLine],
      ["resources", Box],
      ["signature", FileCheck2],
    ],
  ],
  [
    "inspection",
    [
      ["hex", Braces],
      ["asm", Cpu],
      ["strings", TextCursorInput],
      ["inspector", ScanSearch],
    ],
  ],
  [
    "analysis",
    [
      ["entropy", ChartNoAxesCombined],
      ["map", MapIcon],
      ["yara", ShieldCheck],
      ["diff", GitCompareArrows],
    ],
  ],
  [
    "management",
    [
      ["rules", FileCode2],
      ["bookmarks", Bookmark],
      ["notes", StickyNote],
      ["reports", FileOutput],
      ["modules", Workflow],
    ],
  ],
  [
    "system",
    [
      ["redteam", Skull],
      ["settings", Settings2],
      ["help", BookOpen],
      ["about", Info],
    ],
  ],
];
const entries = groups.flatMap((g) => g[1]);
const widths = { side: 216, right: 284, bottom: 156 };
const saved = { ...widths };
function toggle(key: keyof typeof widths) {
  const v = layout.getState()[key];
  if (v) saved[key] = v;
  layout.setState({ [key]: v ? 0 : saved[key] });
}
let stopDrag: (() => void) | undefined;
export function drag(e: PointerEvent, apply: (x: number, y: number) => void) {
  e.preventDefault();
  stopDrag?.();
  const { clientX, clientY, pointerId } = e;
  const move = (v: globalThis.PointerEvent) => {
    if (v.pointerId === pointerId)
      apply(v.clientX - clientX, v.clientY - clientY);
  };
  const end = (v: globalThis.PointerEvent) => {
    if (v.pointerId === pointerId) stopDrag?.();
  };
  const stop = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", end);
    document.removeEventListener("pointercancel", end);
    window.removeEventListener("blur", stop);
    stopDrag = undefined;
  };
  stopDrag = stop;
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
  window.addEventListener("blur", stopDrag);
}
function Grip({ name }: { name: keyof typeof widths }) {
  const v = layout((s) => s[name]);
  return (
    <div
      className={"grip " + name}
      onDoubleClick={() => toggle(name)}
      onPointerDown={(e) =>
        drag(e, (x, y) =>
          layout.setState({
            [name]: Math.max(
              name === "bottom" ? 84 : 178,
              Math.min(
                name === "side" ? 330 : 440,
                v + (name === "bottom" ? -y : name === "side" ? x : -x),
              ),
            ),
          }),
        )
      }
    />
  );
}
const Sidebar = memo(function Sidebar() {
  const t = useT(),
    view = docs((s) => s.screen),
    hasDocument = docs((s) => !!s.active),
    generic = docs(
      (s) =>
        s.tabs.find((tab) => tab.id === s.active)?.structure?.format ===
        "Binary",
    ),
    [fold, set] = useState<string[]>([]);
  return (
    <nav>
      <div className="navhead">
        {t("workspace")}
        <button
          className="icon ml-auto"
          title={t("open")}
          onClick={() => void open()}
        >
          <FolderOpen />
        </button>
      </div>
      {groups.map(([key, items]) => (
        <section key={key}>
          <button
            className="group"
            aria-expanded={!fold.includes(key)}
            onClick={() =>
              set(
                fold.includes(key)
                  ? fold.filter((v) => v !== key)
                  : [...fold, key],
              )
            }
          >
            {fold.includes(key) ? <ChevronRight /> : <ChevronDown />}
            {t(key)}
          </button>
          {!fold.includes(key) &&
            items.map(([k, I]) => {
              const reason =
                !hasDocument && !globalViews.includes(k)
                  ? "need"
                  : generic &&
                      [
                        "headers",
                        "sections",
                        "imports",
                        "exports",
                        "resources",
                        "signature",
                      ].includes(k)
                    ? "unsupported"
                    : "";
              return (
                <button
                  title={reason ? t(reason) : t(k)}
                  aria-current={view === k ? "page" : undefined}
                  disabled={!!reason}
                  key={k}
                  className={"navitem " + (view === k ? "on" : "")}
                  onClick={() => go(k)}
                >
                  <I />
                  {t(k)}
                  {k === "files" && <Count />}
                </button>
              );
            })}
        </section>
      ))}
    </nav>
  );
});
function Count() {
  const n = docs((s) => s.tabs.length);
  return <small className="ml-auto">{n}</small>;
}
const Title = memo(function Title() {
  const t = useT();
  return (
    <header data-tauri-drag-region>
      <img alt="" src={logo} />
      HexScope<span className="ver">v0.1.0</span>
      <button
        className="search"
        onClick={() => ui.setState({ dialog: "palette" })}
      >
        <Search />
        {t("command")}
        <Keys value="Ctrl Shift P" />
      </button>
      <div className="win">
        <button title={t("toggle")} onClick={() => toggle("side")}>
          <PanelLeft />
        </button>
        <button title={t("jobs")} onClick={() => toggle("bottom")}>
          <PanelBottom />
        </button>
        <button title={t("inspector")} onClick={() => toggle("right")}>
          <PanelRight />
        </button>
        <i />
        <button
          aria-label="Minimize"
          disabled={!native}
          onClick={() => void getCurrentWindow().minimize()}
        >
          <Minus />
        </button>
        <button
          aria-label="Maximize"
          disabled={!native}
          onClick={() => void getCurrentWindow().toggleMaximize()}
        >
          <Square />
        </button>
        <button
          aria-label={t("close")}
          disabled={!native}
          onClick={() => void getCurrentWindow().close()}
        >
          <X />
        </button>
      </div>
    </header>
  );
});
const Tabs = memo(function Tabs() {
  const t = useT(),
    { screen, tabs, active } = docs(),
    split = layout((s) => s.split);
  const global = globalViews.includes(screen);
  return (
    <div className="tabs">
      <div className="tabstrip">
        <button className={global ? "on" : ""} onClick={() => go("home")}>
          <House />
          {global ? t(screen) : t("home")}
        </button>
        {tabs.map((f) => (
          <div
            key={f.id}
            className={"tab " + (!global && active === f.id ? "on" : "")}
            onAuxClick={(e) => {
              if (e.button === 1) void close(f.id);
            }}
          >
            <button title={f.path} onClick={() => activate(f.id)}>
              <File />
              {f.name}
            </button>
            <button
              className="icon"
              title={t("close")}
              onClick={() => void close(f.id)}
            >
              <X />
            </button>
          </div>
        ))}
        <button title={t("open")} onClick={() => void open()}>
          <Plus />
        </button>
      </div>
      {["hex", "asm"].includes(screen) &&
        (["vertical", "horizontal"] as const).map((k) => (
          <button
            title={t("split") + " · " + k}
            className={split === k ? "on" : ""}
            key={k}
            onClick={() => layout.setState({ split: split === k ? "none" : k })}
          >
            {k === "horizontal" ? <Rows2 /> : <Columns2 />}
          </button>
        ))}
      <button
        className="icon"
        title={t("max")}
        onClick={() => ui.setState((s) => ({ focus: !s.focus }))}
      >
        <Maximize />
      </button>
    </div>
  );
});
function Jobs() {
  const items = jobs((s) => s.items),
    t = useT();
  return (
    <div className="jobs">
      <h3>
        <Logs />
        {t("jobs")}
        <button className="icon ml-auto" onClick={() => toggle("bottom")}>
          <X />
        </button>
      </h3>
      {!Object.keys(items).length && <p>{t("noJobs")}</p>}
      {Object.values(items).map((j) => (
        <div className="tools" key={j.id}>
          {j.kind} · {j.status} · {j.duration} ms{" "}
          {j.progress !== null && Math.floor(j.progress * 100) + "%"}
          {["Running", "Queued"].includes(j.status) && (
            <button
              onClick={() => void call("cancel", { job: j.id }).catch(error)}
            >
              {t("cancel")}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
export function Modal({
  title,
  children,
  dismiss,
}: {
  title: string;
  children: ReactNode;
  dismiss: () => void;
}) {
  const t = useT();
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) dismiss();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content aria-describedby={undefined} className="modal">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Close aria-label={t("close")} className="icon">
            <X />
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Palette() {
  const t = useT(),
    [q, set] = useState(""),
    doc = useCurrent();
  const items: [string, LucideIcon][] = [["open", FolderOpen], ...entries];
  const list = items.filter(
    ([k]) =>
      (doc || globalViews.includes(k) || k === "open") &&
      t(k).toLowerCase().includes(q.toLowerCase()),
  );
  function choose(k: string) {
    if (k === "open") void open();
    else go(k);
  }
  return (
    <Modal title={t("palette")} dismiss={() => ui.setState({ dialog: "" })}>
      <input
        autoFocus
        aria-label={t("command")}
        value={q}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && list[0]) choose(list[0][0]);
        }}
        placeholder={t("command")}
      />
      <div className="list">
        {list.map(([k, I]) => (
          <button key={k} onClick={() => choose(k)}>
            <I />
            {t(k)}
          </button>
        ))}
        {!list.length && t("noData")}
      </div>
    </Modal>
  );
}
function useLifecycle() {
  useEffect(() => {
    const clean: (() => void)[] = [];
    let live = true;
    if (native) {
      const win = getCurrentWindow();
      let closing = false;
      const listen = (subscription: Promise<() => void>) => {
        void subscription
          .then((unlisten) => {
            if (live) clean.push(unlisten);
            else unlisten();
          })
          .catch((e) => {
            if (live) error(e);
          });
      };
      void initialize(() => live).catch(error);
      listen(
        win.listen<Doc[]>("opened", (e) => void add(e.payload).catch(error)),
      );
      listen(win.listen<string>("open-error", (e) => error(e.payload)));
      listen(
        win.onDragDropEvent((e) => {
          const drag = ["enter", "over"].includes(e.payload.type);
          if (drag !== ui.getState().drag) ui.setState({ drag });
        }),
      );
      listen(
        win.onCloseRequested(async (e) => {
          e.preventDefault();
          if (!live || closing) return;
          closing = true;
          try {
            await saveSession();
            if (!live) return;
            const { dialog } = ui.getState();
            if (
              docs.getState().active &&
              (dialog === "note" || dialog.startsWith("edit:"))
            ) {
              closing = false;
              error(translate("noteBeforeClose", prefs.getState().lang));
              return;
            }
            await win.destroy();
          } catch (err) {
            closing = false;
            error(err);
          }
        }),
      );
    }
    function key(e: KeyboardEvent) {
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey,
        s = docs.getState(),
        input = (e.target as Element)?.closest?.(
          "input,textarea,select,[contenteditable]",
        );
      if (ui.getState().error || document.querySelector('[role="dialog"]'))
        return;
      if (input && !["escape", "f3"].includes(k)) return;
      let action: (() => void) | undefined;
      if (ctrl) {
        if (k === "o") action = () => void open();
        if (k === "w" && s.active) action = () => void close(s.active);
        if (k === "tab" && s.tabs.length)
          action = () =>
            activate(
              s.tabs[
                (s.tabs.findIndex((t) => t.id === s.active) +
                  (e.shiftKey ? -1 : 1) +
                  s.tabs.length) %
                  s.tabs.length
              ].id,
            );
        if (k === "b") action = () => toggle("side");
        if (k === "j") action = () => toggle("bottom");
        if (k === ",") action = () => go("settings");
        if (k === "p" && e.shiftKey)
          action = () => ui.setState({ dialog: "palette" });
        if (k === "e" && e.shiftKey && s.active) action = () => go("reports");
        if (["g", "f"].includes(k) && s.active)
          action = () => {
            if (k === "f") {
              const el =
                document.querySelector<HTMLInputElement>("[data-search]");
              if (el) {
                el.focus();
                return;
              }
            }
            go("hex");
            ui.setState({ dialog: k === "g" ? "jump" : "find" });
          };
      }
      if (k === "escape")
        action = () => ui.setState({ dialog: "", focus: false, drag: false });
      if (k === "f3" && s.active)
        action = () =>
          window.dispatchEvent(
            new CustomEvent("findNext", { detail: e.shiftKey ? -1 : 1 }),
          );
      if (action) {
        e.preventDefault();
        action();
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      live = false;
      stopDrag?.();
      clean.forEach((f) => f());
      window.removeEventListener("keydown", key);
    };
  }, []);
}
export function Shell({
  children,
  inspector,
}: {
  children: ReactNode;
  inspector?: ReactNode;
}) {
  useLifecycle();
  const toastElement = useRef<HTMLDivElement>(null),
    t = useT(),
    p = prefs(),
    s = docs((d) => d.screen),
    d = docs(
      useShallow((state) => {
        const tab = state.tabs.find((f) => f.id === state.active);
        return tab && { name: tab.name, format: tab.format, size: tab.size };
      }),
    ),
    { side, right, bottom } = layout(),
    { focus, dialog, message, error: err, drag: dragging, busy } = ui(),
    workspace = library((v) => v.workspace.name);
  useEffect(() => {
    const el = toastElement.current;
    if (
      !message ||
      !el ||
      !p.motion ||
      !el.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const entry = animate(
      el,
      { opacity: [0, 1], transform: ["translateY(6px)", "translateY(0)"] },
      { duration: 0.14 },
    );
    return () => entry.cancel();
  }, [message, p.motion]);
  useEffect(() => {
    const el = document.documentElement;
    el.lang = p.lang;
    el.dataset.theme = p.theme;
    el.dataset.dense = String(p.dense);
    el.dataset.motion = String(p.motion);
    el.style.setProperty("--mono", `"${p.font}",monospace`);
    el.style.setProperty("--fs", p.fontSize + "px");
    el.style.setProperty("--accent", p.accent);
    if (/^#[0-9a-f]{6}$/i.test(p.accent)) {
      // The two WCAG contrast ratios against black and white meet at L ≈ 0.179.
      const linear = (at: number) => {
        const v = parseInt(p.accent.slice(at, at + 2), 16) / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const luminance =
        0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
      el.style.setProperty(
        "--on-accent",
        luminance > 0.179 ? "black" : "white",
      );
    } else {
      el.style.removeProperty("--on-accent");
    }
  }, [p]);
  return (
    <div className="shell">
      <Title />
      <div className="desk">
        {!focus && (
          <>
            <aside>
              {[
                ["home", House],
                ["files", Files],
                ["workspaces", FolderKanban],
                ["palette", Search],
                ["rules", ShieldCheck],
                ["modules", Box],
                ["redteam", Skull],
                ["help", CircleHelp],
                ["settings", Settings2],
              ].map(([key, Icon]) => {
                const k = String(key);
                return (
                  <button
                    className={s === k ? "on" : ""}
                    title={t(k)}
                    key={k}
                    onClick={() =>
                      k === "palette" ? ui.setState({ dialog: k }) : go(k)
                    }
                  >
                    <Icon />
                  </button>
                );
              })}
            </aside>
            {side > 0 && (
              <div className="sidewrap" style={{ width: side }}>
                <Sidebar />
                <Grip name="side" />
              </div>
            )}
          </>
        )}
        <div className="work">
          <Tabs />
          <div className="editors">
            <div className="center">
              {d && !globalViews.includes(s) && (
                <div className="crumb">
                  <FileText />
                  {d.name}
                  <ChevronRight />
                  {t(s)}
                </div>
              )}
              {children}
            </div>
            {!focus &&
              right > 0 &&
              d &&
              !globalViews.includes(s) &&
              inspector && (
                <div className="rightwrap" style={{ width: right }}>
                  <Grip name="right" />
                  {inspector}
                </div>
              )}
          </div>
          {!focus && bottom > 0 && (
            <div className="botwrap" style={{ height: bottom }}>
              <Grip name="bottom" />
              <Jobs />
            </div>
          )}
        </div>
      </div>
      <footer>
        <button onClick={() => toggle("bottom")}>
          <Activity />
          {busy ? t("loading") : t("ready")}
        </button>
        <span>
          <Database />
          {workspace || t("workspace")}
        </span>
        {d && (
          <span>
            {d.format} · {size(d.size)}
          </span>
        )}
        <span className="ml-auto">
          <Unplug />
          {t("offline")}
        </span>
        <span>
          <ShieldAlert />
          {t("allBarriersOff")}
        </span>
        <button onClick={() => go("settings")}>{p.lang.toUpperCase()}</button>
      </footer>
      {dialog === "palette" && <Palette />}
      {message && (
        <div ref={toastElement} className="toast" role="status">
          <Check />
          {message}
        </div>
      )}
      {dragging && <div className="drag">{t("drop")}</div>}
      {err && (
        <Modal title={t("problem")} dismiss={() => ui.setState({ error: "" })}>
          <pre>{err}</pre>
          <p>{t("recover")}</p>
          <button onClick={() => copy(err)}>{t("details")}</button>
        </Modal>
      )}
    </div>
  );
}
