import { lazy, Suspense, useEffect } from "react";
import { useShallow } from "zustand/react/shallow";
import { call, native } from "./lib/ipc";
import { cache } from "./features/hex/cache";
import { useT } from "./lib/i18n";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "./styles.css";
import "./features/hex/hex.css";
import "./features/features.css";
import { Shell } from "./components/Shell";
import { Home, Library } from "./components/Home";
import {
  docs,
  ui,
  layout,
  refreshTab,
  update,
  globalViews,
} from "./stores/state";
import type { StructView } from "./features/Overview";
import { NoteEditor } from "./features/NoteEditor";
const overview = () => import("./features/Overview");
const management = () => import("./features/Manage");
const inspection = () => import("./features/Inspection");
const Inspector = lazy(async () => ({
  default: (await import("./features/hex/Hex")).Inspector,
}));
const Notes = lazy(async () => ({ default: (await overview()).Notes }));
const Overview = lazy(async () => ({ default: (await overview()).Overview }));
const Structure = lazy(async () => ({ default: (await overview()).Structure }));
const Signature = lazy(async () => ({ default: (await overview()).Signature }));
const Strings = lazy(async () => ({ default: (await inspection()).Strings }));
const Editors = lazy(async () => ({ default: (await inspection()).Editors }));
const Settings = lazy(async () => ({ default: (await management()).Settings }));
const Reports = lazy(async () => ({ default: (await management()).Reports }));
const Other = lazy(async () => ({ default: (await management()).Other }));
const Rules = lazy(async () => ({ default: (await management()).Rules }));
const Diff = lazy(async () => ({
  default: (await import("./features/Diff")).Diff,
}));
const Charts = lazy(async () => ({
  default: (await import("./features/Charts")).Charts,
}));
const RedTeam = lazy(async () => ({
  default: (await import("./features/RedTeam")).RedTeam,
}));
function App() {
  const view = docs((s) => s.screen),
    dialog = ui((s) => s.dialog),
    standalone = layout((s) => s.split === "none"),
    editing = dialog === "note" || dialog.startsWith("edit:"),
    d = docs(
      useShallow((state) => {
        const tab = state.tabs.find((f) => f.id === state.active);
        if (!tab || editing) return tab;
        // Hydration may finish after navigation. Don't invalidate the editor
        // for data only used by the assembly, notes and structured views.
        if (state.screen === "hex" && standalone)
          return { ...tab, structure: undefined, notes: undefined };
        if (state.screen === "overview") return { ...tab, notes: undefined };
        return tab;
      }),
    );
  const t = useT();
  const activeId = d?.id,
    stale = d?.stale;
  useEffect(() => {
    if (!activeId || stale || !native) return;
    let live = true,
      pending = false;
    const validate = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        await call("validate", { id: activeId });
      } catch {
        if (live) {
          cache.clear(activeId);
          update(activeId, { stale: true });
        }
      } finally {
        pending = false;
      }
    };
    // A freshly opened handle is already validated during hydration. Recheck
    // cached tabs immediately when switching back, even between timer ticks.
    const tab = docs.getState().tabs.find((item) => item.id === activeId);
    if (tab?.structure || tab?.notes) void validate();
    const timer = setInterval(() => void validate(), 3000);
    document.addEventListener("visibilitychange", validate);
    window.addEventListener("focus", validate);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", validate);
      window.removeEventListener("focus", validate);
    };
  }, [activeId, stale]);
  function content() {
    if (d?.stale && !globalViews.includes(view))
      return (
        <div className="nothing">
          <p>{t("changedFile")}</p>
          <button onClick={() => void refreshTab(d.id)}>{t("refresh")}</button>
        </div>
      );
    if (["files", "recent", "workspaces"].includes(view))
      return <Library view={view} />;
    if (view === "settings") return <Settings />;
    if (view === "rules") return <Rules />;
    if (view === "redteam") return <RedTeam />;
    if (["modules", "help", "about"].includes(view))
      return <Other view={view} />;
    if (!d || view === "home") return <Home />;
    switch (view) {
      case "overview":
        return <Overview d={d} />;
      case "hex":
      case "asm":
        return <Editors d={d} view={view} />;
      case "strings":
        return <Strings d={d} />;
      case "signature":
        return <Signature d={d} />;
      case "map":
      case "entropy":
        return <Charts d={d} map={view === "map"} />;
      case "diff":
        return <Diff d={d} />;
      case "yara":
        return <Rules d={d} />;
      case "reports":
        return <Reports d={d} />;
      case "notes":
      case "bookmarks":
        return <Notes d={d} notes={view === "notes"} />;
      case "headers":
      case "sections":
      case "imports":
      case "exports":
      case "resources":
        return <Structure d={d} view={view as StructView} />;
      default:
        return <Overview d={d} />;
    }
  }
  return (
    <Shell
      inspector={
        d &&
        !stale && (
          <Suspense fallback={<span role="status">{t("loading")}</span>}>
            <Inspector key={d.id} d={d} />
          </Suspense>
        )
      }
    >
      <div
        className="pane"
        key={
          (d?.id ?? "") + (view === "hex" || view === "asm" ? "editor" : view)
        }
      >
        <Suspense
          fallback={
            <div className="nothing" role="status">
              {t("loading")}
            </div>
          }
        >
          {content()}
        </Suspense>
      </div>
      {d && editing && <NoteEditor key={dialog} d={d} dialog={dialog} />}
    </Shell>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
