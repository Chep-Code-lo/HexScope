import {
  FolderOpen,
  GitCompareArrows,
  FolderKanban,
  History,
  File,
  Layers3,
  ArrowUpRight,
  Keyboard,
  Plus,
  UploadCloud,
  Box,
} from "lucide-react";
import {
  library,
  open,
  go,
  space,
  docs,
  activate,
  saveSession,
  error,
  toast,
} from "../stores/state";
import { useT } from "../lib/i18n";
import { useState } from "react";
export const shortcuts = [
  ["open", "Ctrl O"],
  ["palette", "Ctrl Shift P"],
  ["jump", "Ctrl G"],
  ["find", "Ctrl F"],
  ["close", "Ctrl W"],
  ["toggle", "Ctrl B"],
  ["jobs", "Ctrl J"],
  ["settings", "Ctrl ,"],
  ["reports", "Ctrl Shift E"],
  ["next", "F3"],
  ["prev", "Shift F3"],
];
export function Keys({ value }: { value: string }) {
  return (
    <span className="keys">
      {value.split(" ").map((k) => (
        <kbd key={k}>{k}</kbd>
      ))}
    </span>
  );
}
function Chip() {
  return (
    <svg className="chip" viewBox="0 0 380 200" aria-hidden="true">
      <defs>
        <pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="currentColor" opacity=".27" />
        </pattern>
        <linearGradient id="layer" x2="0.6" y2="1">
          <stop stopColor="var(--selected)" />
          <stop offset="1" stopColor="var(--surface)" />
        </linearGradient>
      </defs>
      <rect width="380" height="200" fill="url(#dots)" />
      <g stroke="currentColor" fill="none" opacity=".55">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <g key={i} transform={`translate(0 ${i * 9})`}>
            <path d={`M172 82 l-70 -35 h-${24 + i * 7}`} />
            <circle cx={78 - i * 7} cy="47" r="2" />
            <path d={`M234 86 l66 33 h${16 + i * 7}`} />
            <circle cx={316 + i * 7} cy={119} r="2" />
          </g>
        ))}
      </g>
      {[2, 1, 0].map((i) => (
        <g
          key={i}
          transform={`translate(198 ${70 + i * 28})`}
          stroke={i === 2 ? "var(--teal)" : "currentColor"}
          strokeLinejoin="round"
        >
          <path d="M-96 0v10l96 50 96-50V0" fill="var(--elevated)" />
          <path
            d="M-96 0 0-50 96 0 0 50Z"
            fill="url(#layer)"
            strokeWidth="1.5"
          />
          <path d="M-78 0 0-40 78 0 0 40Z" fill="none" opacity=".6" />
          {Array.from({ length: 11 }, (_, j) => (
            <path
              key={j}
              d={`M${-86 + j * 7} ${9 + j * 3.65}v4 M${86 - j * 7} ${9 + j * 3.65}v4`}
            />
          ))}
        </g>
      ))}
      <g
        transform="matrix(1 .52 -1 .52 198 70)"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinejoin="round"
      >
        <path d="M-25-10 -10-25M-25-10 -10 5M25 10 10-5M25 10 10 25" />
        <path d="M-4 20 4-20" stroke="var(--teal)" />
      </g>
    </svg>
  );
}
export function Recent({ spaces = false }: { spaces?: boolean }) {
  const t = useT(),
    list = library((s) => (spaces ? s.spaces : s.recent));
  return (
    <div className="recent">
      <h3>
        {spaces ? <Layers3 /> : <History />}
        {t(spaces ? "recentSpace" : "recent")}
        <button
          className="icon ml-auto"
          title={t("view")}
          onClick={() => go(spaces ? "workspaces" : "recent")}
        >
          <ArrowUpRight />
        </button>
      </h3>
      {list.length === 0 ? (
        <div className="nothing">
          {spaces ? <FolderKanban /> : <File />}
          <strong>{t(spaces ? "emptySpaces" : "emptyFiles")}</strong>
          <small>{t(spaces ? "spaceHint" : "fileHint")}</small>
        </div>
      ) : (
        <div className="list">
          {list.map((item) =>
            "path" in item && typeof item.path === "string" ? (
              <button
                key={item.id}
                onClick={() => void open(false, item.id)}
                title={item.path}
              >
                <File />
                <span>
                  {item.name}
                  <small>{item.path}</small>
                </span>
              </button>
            ) : (
              <button key={item.id} onClick={() => void space("open", item.id)}>
                <FolderKanban />
                {item.name}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
export function Home() {
  const t = useT();
  return (
    <div className="scroll">
      <main className="home">
        <div className="hero">
          <div>
            <div className="eyebrow">
              <span />
              HEX SCOPE &nbsp;/&nbsp; v0.1.0
            </div>
            <h1>
              Hex<span>Scope</span>
            </h1>
            <p>{t("info")}</p>
          </div>
          <Chip />
        </div>
        <div className="actions">
          <button className="primary" onClick={() => void open()}>
            <FolderOpen />
            {t("open")}
            <Keys value="Ctrl O" />
          </button>
          <button onClick={() => void open(true)}>
            <GitCompareArrows />
            {t("compare")}
          </button>
          <button onClick={() => go("workspaces")}>
            <FolderKanban />
            {t("openSpace")}
          </button>
        </div>
        <button className="drop" onClick={() => void open()}>
          <UploadCloud />
          <span>
            {t("drop")} <small>{t("or")}</small> <b>{t("browse")}</b>
          </span>
        </button>
        <div className="history">
          <Recent />
          <Recent spaces />
        </div>
        <div className="shortcuts">
          <h3>
            <Keyboard />
            {t("keys")}
          </h3>
          <div>
            {shortcuts.slice(1, 4).map(([name, keys]) => (
              <span key={name}>
                {t(name)}
                <Keys value={keys} />
              </span>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
export function Library({ view }: { view: string }) {
  const t = useT(),
    tabs = docs((s) => s.tabs),
    w = library((s) => s.workspace),
    [name, set] = useState("");
  return (
    <div className="scroll pad">
      <h2>
        <Box />
        {t(view)}
      </h2>
      {view === "files" ? (
        <div className="list">
          <button onClick={() => void open()}>
            <Plus />
            {t("open")}
          </button>
          {tabs.map((d) => (
            <button key={d.id} onClick={() => activate(d.id)}>
              <File />
              {d.name}
              <small>{d.path}</small>
            </button>
          ))}
        </div>
      ) : view === "recent" ? (
        <Recent />
      ) : (
        <>
          <div className="tools">
            <input
              value={name}
              placeholder={t("name")}
              onChange={(e) => set(e.target.value)}
              maxLength={100}
            />
            <button
              className="primary"
              disabled={!name.trim()}
              onClick={() => void space("create", name)}
            >
              {t("create")}
            </button>
            <button
              disabled={!name.trim() || w.id === "default"}
              onClick={() => void space("rename", name)}
            >
              {t("rename")}
            </button>
          </div>
          <div className="tools">
            {w.name}
            <button
              onClick={() =>
                void saveSession()
                  .then(() => toast(t("saved")))
                  .catch(error)
              }
            >
              {t("save")}
            </button>
            <button
              disabled={w.id === "default"}
              onClick={() => void space("close", "")}
            >
              {t("close")}
            </button>
          </div>
          <Recent spaces />
        </>
      )}
    </div>
  );
}
