import { useEffect, useState } from "react";
import {
  FolderOpen,
  RefreshCw,
  Trash2,
  Play,
  ShieldCheck,
  FileDown,
} from "lucide-react";
import { call } from "../lib/ipc";
import { useT } from "../lib/i18n";
import {
  change,
  docs,
  error,
  go,
  jobs,
  prefs,
  run,
  space,
  ui,
  update,
  type Tab,
} from "../stores/state";
import {
  useJob,
  Progress,
  Table,
  Export,
  saveReport,
  usePosition,
  Paginator,
} from "../components/Data";
import { Modal } from "../components/Shell";
import { shortcuts, Keys } from "../components/Home";
import type { Rule, Row, Preferences } from "../lib/types";
import { cache } from "./hex/cache";
import logo from "../assets/mark.svg";
import { Notices } from "./Notices";
export function Rules({ d }: { d?: Tab }) {
  const openRules = docs((s) => s.tabs).filter((tab) =>
    /\.yara?$/i.test(tab.name),
  );
  const [data, set] = useState<Rule[]>([]),
    [busy, wait] = useState(true),
    [key, pick] = useState(""),
    t = useT();
  const current = data.find((v) => v.id === key) ?? data[0];
  async function act(action: string, id?: string, rule?: string) {
    wait(true);
    try {
      set(await call("rules", { action, id, rule }));
    } catch (e) {
      error(e);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void act("list");
  }, []);
  return (
    <div className="scroll pad">
      <div className="tools">
        <h2>
          <ShieldCheck />
          {t(d ? "yara" : "rules")}
        </h2>
        <button
          className="ml-auto"
          disabled={busy}
          onClick={() => void act("import")}
        >
          <FolderOpen />
          {t("import")}
        </button>
      </div>
      <p>{t("neutral")}</p>
      <small>YARA-X · 256 KiB / collection · 64 MiB / file · 15 s</small>
      {openRules.length > 0 && (
        <div className="tools">
          {openRules.map((tab) => (
            <button
              key={tab.id}
              disabled={busy}
              onClick={() => void act("open", tab.id)}
            >
              {t("import")} · {tab.name}
            </button>
          ))}
        </div>
      )}
      {busy && <p>{t("loading")}</p>}
      {!busy && !data.length && <div className="nothing">{t("noRules")}</div>}
      <div className="collections">
        {data.map((r) => (
          <div className="tools" key={r.id}>
            <input
              aria-label={r.name}
              type="checkbox"
              checked={r.enabled}
              disabled={busy}
              onChange={() => void act("toggle", r.id)}
            />
            <button
              title={r.checksum}
              className={current?.id === r.id ? "on" : ""}
              onClick={() => pick(r.id)}
            >
              {r.name} · {r.rules.length}
            </button>
            <small>{r.updated.slice(0, 19)} · OK</small>
            {!d && (
              <>
                <button
                  title={t("refresh")}
                  className="icon"
                  onClick={() => void act("refresh", r.id)}
                >
                  <RefreshCw />
                </button>
                <button
                  title={t("remove")}
                  className="icon"
                  onClick={() => void act("remove", r.id)}
                >
                  <Trash2 />
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {d ? (
        <Scanner
          d={d}
          ready={
            !busy &&
            data.some(
              (r) =>
                r.enabled &&
                r.rules.some((v) => !r.disabled.includes(String(v.name))),
            )
          }
        />
      ) : (
        current && (
          <>
            <h3>{current.name}</h3>
            <small className="digest">SHA-256 · {current.checksum}</small>
            {current.warnings.map((w, i) => (
              <pre className="warn" key={i}>
                {w}
              </pre>
            ))}
            <div className="rulelist">
              {current.rules.map((r) => (
                <label key={String(r.name)}>
                  <input
                    disabled={busy}
                    type="checkbox"
                    checked={!current.disabled.includes(String(r.name))}
                    onChange={() =>
                      void act("rule", current.id, String(r.name))
                    }
                  />
                  <strong>
                    {r.namespace} / {r.name}
                  </strong>
                  <span>
                    {r.tags} · {r.author} {r.description}
                  </span>
                </label>
              ))}
            </div>
            <pre className="preview">{current.source}</pre>
          </>
        )
      )}
    </div>
  );
}
function Scanner({ d, ready }: { d: Tab; ready: boolean }) {
  const t = useT(),
    [skip, set] = useState(0),
    { page, job } = useJob(d, "yara", skip, 256),
    [row, pick] = useState<Row>();
  return (
    <>
      <div className="tools">
        <button
          className="primary"
          disabled={!ready || BigInt(d.size) > 67108864n}
          onClick={() => {
            pick(undefined);
            set(0);
            void run(d.id, "yara");
          }}
        >
          <Play />
          {t("scan")}
        </button>
        <button onClick={() => go("rules")}>{t("rules")}</button>
        {BigInt(d.size) > 67108864n
          ? t("scanLimit")
          : !ready
            ? t("enableRules")
            : !job && t("notScanned")}
        {page && (
          <>
            <span>{t(page.total ? "matches" : "noMatch")}</span>
            <Export d={d} table="yara" />
          </>
        )}
      </div>
      <Progress job={job} />
      <div className="scangrid">
        <Table
          rows={page?.rows ?? []}
          onRow={pick}
          columns={[
            "name",
            "namespace",
            "tags",
            "matches",
            "collection",
            "description",
          ]}
        />
      </div>
      <Paginator skip={skip} set={set} page={page} />
      {row && <pre className="preview">{JSON.stringify(row, null, 2)}</pre>}
    </>
  );
}
export function NoteEditor({ d, dialog }: { d: Tab; dialog: string }) {
  const t = useT(),
    old = d.notes?.find((n) => dialog === "edit:" + n.id),
    { at, end } = usePosition(d),
    [body, set] = useState(old?.body ?? ""),
    [color, paint] = useState(old?.color ?? "#60a5fa");
  const min = at < end ? at : end,
    max = at > end ? at : end;
  const dismiss = () => ui.setState({ dialog: "" });
  async function save() {
    try {
      const notes = await call("notes", {
        id: d.id,
        change: {
          id: old?.id ?? "",
          offset: old?.offset ?? String(min),
          length: old?.length ?? String(max - min + 1n),
          body,
          color,
        },
      });
      update(d.id, { notes });
      dismiss();
    } catch (e) {
      error(e);
    }
  }
  return (
    <Modal title={t("newNote")} dismiss={dismiss}>
      <div className="tools">
        Offset {old?.offset ?? String(min)} ·{" "}
        {old?.length ?? String(max - min + 1n)} B
        <input
          type="color"
          value={color}
          onChange={(e) => paint(e.target.value)}
        />
      </div>
      <textarea
        className="w-full mb-4"
        rows={5}
        autoFocus
        maxLength={1024}
        value={body}
        onChange={(e) => set(e.target.value)}
      />
      <button className="primary" onClick={() => void save()}>
        {t("save")}
      </button>
    </Modal>
  );
}
export function Reports({ d }: { d: Tab }) {
  const t = useT(),
    fields = [
      "metadata",
      "headers",
      "sections",
      "imports",
      "exports",
      "resources",
      "hash",
      "entropy",
      "notes",
      "strings",
      "asm",
      "yara",
      "diff",
      "path",
    ],
    [chosen, set] = useState([
      "metadata",
      "headers",
      "sections",
      "hash",
      "notes",
      "entropy",
    ]),
    [format, fmt] = useState("json"),
    [table, pick] = useState("sections"),
    csv = format === "csv";
  return (
    <div className="scroll pad">
      <h2>{t("reports")}</h2>
      <div className="tools">
        <select value={format} onChange={(e) => fmt(e.target.value)}>
          {["json", "html", "csv", "pdf"].map((v) => (
            <option key={v} value={v}>
              {v.toUpperCase()}
            </option>
          ))}
        </select>
        {csv && (
          <select value={table} onChange={(e) => pick(e.target.value)}>
            {fields
              .filter((v) => !["metadata", "path", "hash"].includes(v))
              .map((v) => (
                <option key={v} value={v}>
                  {t(v)}
                </option>
              ))}
          </select>
        )}
      </div>
      {!csv && (
        <div className="options">
          {fields.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={chosen.includes(k)}
                onChange={() =>
                  set(
                    chosen.includes(k)
                      ? chosen.filter((v) => v !== k)
                      : [...chosen, k],
                  )
                }
              />
              {t(k)}
            </label>
          ))}
        </div>
      )}
      <button
        className="primary"
        onClick={() =>
          void saveReport(d, format, csv ? table : "", csv ? [table] : chosen)
        }
      >
        <FileDown />
        {t("export")}
      </button>
    </div>
  );
}
export function Other({ view }: { view: string }) {
  const t = useT(),
    [rows, set] = useState<Row[]>([]);
  useEffect(() => {
    if (view === "modules") void call("modules").then(set).catch(error);
  }, [view]);
  if (view === "modules") return <Table rows={rows} />;
  return (
    <div className="scroll pad">
      <h2>
        <img src={logo} width={26} />
        HexScope · {t(view)}
      </h2>
      <p>{t("info")}</p>
      {view === "about" ? (
        <>
          <p>v0.1.0 · Tauri 2 / Rust / React · {navigator.platform}</p>
          <p>
            MIT · React, Tauri (MIT / Apache-2.0), Capstone (BSD), YARA-X
            (BSD-3-Clause), Inter &amp; JetBrains Mono (OFL-1.1)
          </p>
          <p>{t("redact")}</p>
          <Notices />
        </>
      ) : (
        <>
          <p>{t("helpText")}</p>
          <p>{t("linear")}</p>
          <p>{t("neutral")}</p>
          <p>{t("diffHint")}</p>
          <div className="settings">
            {shortcuts.map(([k, v]) => (
              <div key={k}>
                {t(k)}
                <Keys value={v} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
export function Settings() {
  const t = useT(),
    p = prefs();
  function check(key: keyof Preferences, label: string) {
    return (
      <label>
        {t(label)}
        <input
          type="checkbox"
          checked={!!p[key]}
          onChange={(e) => change({ [key]: e.target.checked })}
        />
      </label>
    );
  }
  function choice(
    key: keyof Preferences,
    values: (string | number)[],
    label: string,
  ) {
    return (
      <label>
        {t(label)}
        <select
          value={String(p[key])}
          onChange={(e) => {
            const v =
              typeof p[key] === "number"
                ? Number(e.target.value)
                : e.target.value;
            change({ [key]: v });
            if (key === "cache") cache.resize(Number(v));
          }}
        >
          {values.map((v) => (
            <option value={v} key={v}>
              {(
                {
                  en: "English",
                  vi: "Tiếng Việt",
                  dark: "Obsidian Dark",
                  light: t("light"),
                  system: t("auto"),
                } as Record<string, string>
              )[v] ?? v}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <div className="scroll pad">
      <h2>{t("settings")}</h2>
      <div className="settings">
        <h3>{t("general")}</h3>
        {choice("lang", ["en", "vi"], "language")}
        {choice("theme", ["dark", "light", "system"], "theme")}
        {check("restore", "restoreSession")}
        {check("recent", "recent")}
        {check("learn", "learn")}
        <h3>{t("appearance")}</h3>
        {choice(
          "font",
          ["JetBrains Mono Variable", "Consolas", "monospace"],
          "Font",
        )}
        {choice("fontSize", [11, 12, 13, 14, 15, 16, 18], "font")}
        {check("dense", "density")}
        {check("motion", "motion")}
        <label>
          {t("accent")}
          <input
            type="color"
            value={p.accent || "#60a5fa"}
            onChange={(e) => change({ accent: e.target.value })}
          />
        </label>
        <h3>{t("performance")}</h3>
        {choice("workers", [1, 2, 3, 4, 6, 8], "workers")}
        {choice("cache", [2, 4, 8, 16, 32, 64], "cache")}
        {choice("limit", [100, 500, 1000, 2000, 5000, 10000], "limit")}
        {check("auto", "autoHash")}
        <h3>{t("hex")}</h3>
        {choice("bpr", [8, 16, 32], "Bytes / row")}
        {check("decimal", "decimal")}
        {check("upper", "uppercase")}
        {check("little", "Little Endian")}
        <h3>{t("privacy")}</h3>
        <div>
          {t("recent")}
          <button onClick={() => void space("clear", "")}>{t("clear")}</button>
        </div>
        <div>
          {t("cache")}
          <button
            onClick={() => {
              cache.clear();
              void call("clear_cache")
                .then(() =>
                  jobs.setState((s) => ({
                    items: Object.fromEntries(
                      Object.entries(s.items).filter(([, j]) =>
                        ["Queued", "Running"].includes(j.status),
                      ),
                    ),
                  })),
                )
                .catch(error);
            }}
          >
            {t("clear")}
          </button>
        </div>
        <p>{t("redact")}</p>
      </div>
    </div>
  );
}
