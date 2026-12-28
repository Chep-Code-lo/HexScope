import { useEffect, useRef, useState } from "react";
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
  invalidateScans,
  prefs,
  run,
  space,
  type Tab,
} from "../stores/state";
import {
  useJob,
  Progress,
  Table,
  Export,
  saveReport,
  Paginator,
} from "../components/Data";
import { shortcuts, Keys } from "../components/Home";
import type { Rule, Row, Preferences } from "../lib/types";
import { cache } from "./hex/cache";
import logo from "../assets/mark.svg";
import { Notices } from "./Notices";
// A picker may outlive the view that opened it. A new mount must list the
// committed collections, even when the user switched to the scanner meanwhile.
let ruleUpdate: Promise<void> | undefined;
export function Rules({ d }: { d?: Tab }) {
  const openRules = docs((s) => s.tabs).filter((tab) =>
    /\.yara?$/i.test(tab.name),
  );
  const [data, set] = useState<Rule[]>([]),
    [busy, wait] = useState(true),
    [key, pick] = useState(""),
    t = useT();
  const current = data.find((v) => v.id === key) ?? data[0];
  const mounted = useRef(false);
  async function act(action: string, id?: string, rule?: string) {
    if (ruleUpdate) return;
    wait(true);
    ruleUpdate = call("rules", { action, id, rule })
      .then((next) => {
        if (!next) return;
        invalidateScans();
        if (mounted.current) set(next);
      })
      .catch((e: unknown) => {
        if (
          e &&
          typeof e === "object" &&
          "kind" in e &&
          e.kind === "RuleDependency" &&
          "rule" in e &&
          typeof e.rule === "string" &&
          "dependent" in e &&
          typeof e.dependent === "string"
        ) {
          error(
            t("ruleDependency")
              .replaceAll("{rule}", e.rule)
              .replaceAll("{dependent}", e.dependent),
          );
        } else {
          error(e);
        }
      })
      .finally(() => {
        ruleUpdate = undefined;
        if (mounted.current) wait(false);
      });
    await ruleUpdate;
  }
  useEffect(() => {
    let live = true;
    mounted.current = true;
    async function load() {
      await ruleUpdate;
      if (!live) return;
      try {
        const next = await call("rules", { action: "list" });
        if (live && next) set(next);
      } catch (e) {
        if (live) error(e);
      } finally {
        if (live) wait(false);
      }
    }
    void load();
    return () => {
      live = false;
      mounted.current = false;
    };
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
          <div key={r.id}>
            <div className="tools">
              <input
                aria-label={r.name}
                type="checkbox"
                checked={r.enabled && !r.compileError}
                disabled={busy || !!r.compileError}
                onChange={() => void act("toggle", r.id)}
              />
              <button
                title={r.checksum}
                className={current?.id === r.id ? "on" : ""}
                onClick={() => pick(r.id)}
              >
                {r.name}
                {!r.compileError && ` · ${r.rules.length}`}
              </button>
              <small className={r.compileError ? "danger" : undefined}>
                {r.updated.slice(0, 19)} ·{" "}
                {r.compileError ? t("ruleCompileFailed") : "OK"}
              </small>
              {!d && (
                <>
                  <button
                    title={t("refresh")}
                    disabled={busy}
                    className="icon"
                    onClick={() => void act("refresh", r.id)}
                  >
                    <RefreshCw />
                  </button>
                  <button
                    title={t("remove")}
                    disabled={busy}
                    className="icon"
                    onClick={() => void act("remove", r.id)}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
            {r.compileError && (
              <pre className="warn" role="alert">
                {r.compileError}
              </pre>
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
                !r.compileError &&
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
    [row, pick] = useState<Row>(),
    scanning = job?.status === "Queued" || job?.status === "Running";
  return (
    <>
      <div className="tools">
        <button
          className="primary"
          disabled={!ready || scanning || BigInt(d.size) > 67108864n}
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
      {scanning && <small>{t("scanHint")}</small>}
      <div className="scangrid" aria-busy={scanning}>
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
      {row && page?.rows.includes(row) && (
        <pre className="preview">{JSON.stringify(row, null, 2)}</pre>
      )}
    </>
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
    csv = format === "csv",
    selected = csv ? [table] : chosen,
    missing = jobs((s) =>
      selected.some(
        (field) =>
          ["hash", "entropy", "strings", "asm", "yara", "diff"].includes(
            field,
          ) && s.items[d.id + field]?.status !== "Completed",
      ),
    );
  return (
    <div className="scroll pad">
      <h2>{t("reports")}</h2>
      <div className="tools">
        <select
          aria-label={t("format")}
          value={format}
          onChange={(e) => fmt(e.target.value)}
        >
          {["json", "html", "csv", "pdf"].map((v) => (
            <option key={v} value={v}>
              {v.toUpperCase()}
            </option>
          ))}
        </select>
        {csv && (
          <select
            aria-label={t("reportTable")}
            value={table}
            onChange={(e) => pick(e.target.value)}
          >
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
      {missing && (
        <p className="warn" role="status">
          {t(csv ? "missingTable" : "partialExport")}
        </p>
      )}
      <button
        disabled={csv && missing}
        className="primary"
        onClick={() => void saveReport(d, format, csv ? table : "", selected)}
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
        {check("redteam", "redteam")}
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
