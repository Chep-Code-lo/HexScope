import { useEffect, useMemo, useState } from "react";
import { Copy, Download, FileCode2, RefreshCw } from "lucide-react";
import { call, size } from "../lib/ipc";
import { useT } from "../lib/i18n";
import {
  refreshTab,
  copy,
  error,
  run,
  type Tab,
  prefs,
  ui,
  changeNotes,
  select,
} from "../stores/state";
import {
  Fields,
  Progress,
  saveReport,
  Table,
  useJob,
  Export,
  Paginator,
} from "../components/Data";
import type { Row } from "../lib/types";
import { StructureTree } from "./StructureTree";
import { Lessons } from "./learning";
export function Overview({ d }: { d: Tab }) {
  const t = useT(),
    s = d.structure,
    { page, job } = useJob(d, "hash"),
    [sum, set] = useState(""),
    [busy, setBusy] = useState(false);
  const values = {
    Name: d.name,
    Path: d.path.replace(/^\\\\\\\\\\?\\\\/, ""),
    Size: size(d.size) + " · " + d.size + " B",
    Format: s?.format === "Binary" ? d.format : (s?.format ?? d.format),
    Architecture: s?.arch ?? "…",
    Bitness: s?.bits || "—",
    Endianness: s?.endian ?? "…",
    Entry: s?.entry || "—",
    Created: d.created || "N/A",
    Modified: d.modified || "N/A",
    Permissions: d.permissions,
    "Magic bytes": d.magic || "—",
    Sections: s?.sections.length ?? "…",
    Libraries: s
      ? new Set(s.imports.map((r) => r.library).filter(Boolean)).size
      : "…",
    Exports: s?.exports.length ?? "…",
    Parser: s
      ? s.warnings.length
        ? s.warnings.join(" · ")
        : s.format === "Binary"
          ? "Generic"
          : "OK"
      : t("loading"),
  };
  async function refresh() {
    setBusy(true);
    try {
      await refreshTab(d.id);
    } catch (e) {
      error(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="scroll pad overview">
      <div className="tools">
        <h2>
          <FileCode2 />
          {d.name}
        </h2>
        <button
          title={t("refresh")}
          disabled={busy}
          className="icon ml-auto"
          onClick={() => void refresh()}
        >
          <RefreshCw />
        </button>
        <button
          className="icon"
          title={t("copyAll")}
          onClick={() =>
            copy(JSON.stringify({ ...values, ...page?.summary }, null, 2))
          }
        >
          <Copy />
        </button>
        <button
          onClick={() =>
            void saveReport(d, "json", "", [
              "metadata",
              "hash",
              "sections",
              "headers",
            ])
          }
        >
          <Download /> JSON
        </button>
      </div>
      <Fields values={values} />
      <div className="tools">
        <h3>{t("hash")} &amp; Entropy</h3>
        <button
          className="ml-auto primary"
          onClick={() => void run(d.id, "hash")}
        >
          {t("calculate")}
        </button>
      </div>
      <small>{t("compat")}</small>
      <Progress job={job} />
      {page && (
        <>
          <Fields values={page.summary} />
          <div className="tools">
            <input
              className="grow"
              placeholder={t("checksum")}
              value={sum}
              onChange={(e) => set(e.target.value)}
            />
            {sum && (
              <strong>
                {t(
                  Object.entries(page.summary).some(
                    ([k, v]) =>
                      k !== "Entropy" && v === sum.trim().toLowerCase(),
                  )
                    ? "match"
                    : "mismatch",
                )}
              </strong>
            )}
          </div>
        </>
      )}
    </div>
  );
}
export type StructView =
  "headers" | "sections" | "imports" | "exports" | "resources";
export function Structure({ d, view }: { d: Tab; view: StructView }) {
  const t = useT(),
    s = d.structure,
    [selected, pick] = useState<Row>(),
    learn = prefs((s) => s.learn),
    [skip, set] = useState(0),
    pages = useJob(view === "sections" ? d : undefined, "sections", skip, 256),
    [tree, mode] = useState(false);
  if (!s) return <div className="nothing">{t("loading")}</div>;
  const sections = view === "sections",
    rows = sections && pages.page ? (pages.page?.rows ?? []) : s[view];
  return (
    <div className="pane">
      {s.warnings.length > 0 && (
        <small className="warn">{s.warnings.join(" · ")}</small>
      )}
      {!sections && (
        <div className="tools bar">
          <button className={!tree ? "on" : ""} onClick={() => mode(false)}>
            {t("table")}
          </button>
          <button className={tree ? "on" : ""} onClick={() => mode(true)}>
            {t("tree")}
          </button>
          {tree && <Export d={d} table={view} />}
        </div>
      )}
      {tree ? (
        <StructureTree d={d} view={view} rows={rows} onRow={pick} />
      ) : (
        <Table
          d={d}
          rows={rows}
          onRow={pick}
          groupBy={
            view === "headers"
              ? "group"
              : view === "imports"
                ? "library"
                : undefined
          }
          tools={
            <>
              {sections && (
                <button onClick={() => void run(d.id, "sections")}>
                  Entropy
                </button>
              )}
              <Export d={d} table={view} />
            </>
          }
        />
      )}
      {sections && (
        <>
          <Progress job={pages.job} />
          <Paginator skip={skip} set={set} page={pages.page} />
        </>
      )}
      {selected && learn && <Lessons row={selected} />}{" "}
      {view === "resources" && selected && (
        <pre className="preview">{selected.preview}</pre>
      )}
    </div>
  );
}
export function Signature({ d }: { d: Tab }) {
  const t = useT(),
    [data, set] = useState<Row>();
  useEffect(() => {
    let active = true;
    void call("verify", { id: d.id })
      .then((r) => {
        if (active) set(r);
      })
      .catch((e) => {
        if (active) {
          error(e);
          set({ Verification: "Unavailable" });
        }
      });
    return () => {
      active = false;
    };
  }, [d.id]);
  return (
    <div className="scroll pad">
      <h2>{t("signature")}</h2>
      <p>{t("verification")}</p>
      {data ? <Fields values={data} /> : t("loading")}
    </div>
  );
}
export function Notes({ d, notes }: { d: Tab; notes: boolean }) {
  const t = useT(),
    [row, pick] = useState<Row>(),
    [removing, setRemoving] = useState(false),
    rows = useMemo(
      () => (d.notes ?? []).filter((n) => !notes || n.body),
      [d.notes, notes],
    );
  async function remove() {
    if (removing || !row) return;
    setRemoving(true);
    try {
      await changeNotes(d.id, { remove: String(row.id) });
      pick(undefined);
    } catch (e) {
      error(e);
    } finally {
      setRemoving(false);
    }
  }
  return (
    <Table
      rows={rows}
      d={d}
      columns={["offset", "length", "body", "color"]}
      onRow={pick}
      tools={
        <>
          <button
            disabled={d.size === "0"}
            onClick={() => ui.setState({ dialog: "note" })}
          >
            {t("newNote")}
          </button>
          {row && rows.some((n) => n.id === row.id) && (
            <>
              <button
                onClick={() => {
                  select(d.id, BigInt(String(row.offset)));
                  ui.setState({ dialog: "edit:" + row.id });
                }}
              >
                {t("view")}
              </button>
              <button disabled={removing} onClick={() => void remove()}>
                {t("remove")}
              </button>
            </>
          )}
          <Export d={d} table="notes" />
        </>
      }
    />
  );
}
