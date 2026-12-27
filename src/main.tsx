import { lazy, Suspense, useEffect } from "react";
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
  useCurrent,
  refreshTab,
  update,
  globalViews,
} from "./stores/state";
import { Inspector } from "./features/hex/Hex";
import {
  Notes,
  Overview,
  Structure,
  Signature,
  type StructView,
} from "./features/Overview";
import { Strings, Editors } from "./features/Inspection";
import { Settings, Reports, NoteEditor, Other, Rules } from "./features/Manage";
const Diff = lazy(async () => ({
  default: (await import("./features/Diff")).Diff,
}));
const Charts = lazy(async () => ({
  default: (await import("./features/Charts")).Charts,
}));
function App() {
  const view = docs((s) => s.screen),
    d = useCurrent(),
    dialog = ui((s) => s.dialog);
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
    const timer = setInterval(() => void validate(), 3000);
    window.addEventListener("focus", validate);
    return () => {
      live = false;
      clearInterval(timer);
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
    <Shell inspector={d && !stale && <Inspector d={d} />}>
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
      {d && (dialog === "note" || dialog.startsWith("edit:")) && (
        <NoteEditor d={d} dialog={dialog} />
      )}
    </Shell>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
