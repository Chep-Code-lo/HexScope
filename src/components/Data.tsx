import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as Context from "@radix-ui/react-context-menu";
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Download,
  Search,
  X,
} from "lucide-react";
import { call, hex } from "../lib/ipc";
import { rowRange } from "../lib/rowRange";
import type { Row, Page, Job } from "../lib/types";
import {
  copy,
  emptySelection,
  error,
  go,
  jobs,
  prefs,
  select,
  selection,
  toast,
  ui,
  type Tab,
} from "../stores/state";
import { useT } from "../lib/i18n";
import { drag } from "./Shell";
export function useJob(d: Tab | undefined, kind: string, skip = 0, take = 512) {
  const job = jobs((s) => (d ? s.items[d.id + kind] : undefined)),
    [result, set] = useState<{ key: string; page: Page }>();
  const key = job?.id + "-" + skip + "-" + take;
  useEffect(() => {
    let active = true;
    set(undefined);
    if (job?.status === "Completed")
      void call("page", { job: job.id, skip, take })
        .then((page) => {
          if (active) set({ key, page });
        })
        .catch((e) => {
          if (active) error(e);
        });
    return () => {
      active = false;
    };
  }, [job?.id, job?.status, key, skip, take]);
  return { job, page: result?.key === key ? result.page : undefined };
}
export function Progress({ job }: { job?: Job }) {
  const t = useT();
  const [cancelling, setCancelling] = useState<string>();
  if (!job) return null;
  const busy = ["Queued", "Running"].includes(job.status),
    pending = busy && cancelling === job.id;
  return (
    <div className="progress">
      {busy && (
        <progress
          aria-label={t("progress")}
          max={1}
          value={job.progress ?? undefined}
        />
      )}
      <span>
        {t(job.status)} · {job.duration} ms
      </span>
      {job.error && (
        <span className="danger">
          {job.kind === "yara" && job.error === "Timeout"
            ? t("timeout")
            : job.error}
        </span>
      )}
      {pending && job.kind === "yara" && (
        <span role="status">{t("cancelPending")}</span>
      )}
      {busy && (
        <button
          title={t("cancel")}
          disabled={pending}
          onClick={() => {
            setCancelling(job.id);
            void call("cancel", { job: job.id }).catch((e) => {
              setCancelling((id) => (id === job.id ? undefined : id));
              const active = jobs.getState().items[job.doc + job.kind];
              if (
                active?.id === job.id &&
                ["Queued", "Running"].includes(active.status)
              )
                error(e);
            });
          }}
        >
          <X />
          {t("cancel")}
        </button>
      )}
    </div>
  );
}
export function Paginator({
  page,
  skip,
  set,
  take = 256,
}: {
  page?: Page;
  skip: number;
  set: (n: number) => void;
  take?: number;
}) {
  const t = useT();
  if (!page) return null;
  return (
    <div className="pager">
      <button
        className="icon"
        aria-label={t("prev")}
        disabled={!skip}
        onClick={() => set(Math.max(skip - take, 0))}
      >
        <ChevronLeft />
      </button>
      {page.total ? skip + 1 : 0}–{skip + page.rows.length} / {page.total}
      <button
        className="icon"
        aria-label={t("next")}
        disabled={skip + take >= page.total}
        onClick={() => set(skip + take)}
      >
        <ChevronRight />
      </button>
      {page.incomplete && <small>{t("incomplete")}</small>}
    </div>
  );
}
export function Fields({ values }: { values: Row }) {
  const t = useT();
  return (
    <div className="fields">
      {Object.entries(values).map(([k, v]) => (
        <button
          onClick={() => copy(String(v ?? "N/A"))}
          title={String(v ?? "N/A")}
          key={k}
        >
          <small>{t(k)}</small>
          <code>{v ?? "N/A"}</code>
          <Copy />
        </button>
      ))}
    </div>
  );
}
export async function saveReport(
  d: Tab,
  format: string,
  table: string,
  fields = [table],
) {
  const ids = Object.values(jobs.getState().items)
    .filter((j) => j.doc === d.id && fields.includes(j.kind))
    .map((j) => j.id);
  try {
    const saved = await call("report", {
      id: d.id,
      format,
      table,
      fields,
      jobs: ids,
    });
    if (saved) toast(prefs.getState().lang === "vi" ? "Đã lưu" : "Saved");
  } catch (e) {
    error(e);
  }
}
export function Export({
  d,
  table,
  txt = false,
}: {
  d: Tab;
  table: string;
  txt?: boolean;
}) {
  const [format, set] = useState("csv"),
    t = useT();
  return (
    <span className="export">
      <select
        aria-label={t("format")}
        value={format}
        onChange={(e) => set(e.target.value)}
      >
        {(txt ? ["csv", "json", "txt"] : ["csv", "json"]).map((v) => (
          <option value={v} key={v}>
            {v.toUpperCase()}
          </option>
        ))}
      </select>
      <button
        title={t("export")}
        onClick={() => void saveReport(d, format, table)}
      >
        <Download />
      </button>
    </span>
  );
}
function display(k: string, v: Row[string]) {
  if (v === null || v === undefined) return "—";
  if (k === "offset" && /^\d+$/.test(String(v))) return "0x" + hex(String(v));
  if (typeof v === "number" && !Number.isInteger(v)) return v.toFixed(4);
  return String(v);
}
function Cell({ name, value }: { name: string; value: Row[string] }) {
  const val = display(name, value);
  return (
    <span role="cell" className={"cell " + name} title={val}>
      {name === "operands"
        ? val
            .split(
              /(\[[^\]]+\]|\b(?:0x[\da-f]+|\d+)\b|%?\b(?:[er]?[abcd]x|[re]?(?:sp|bp|di|si|ip)|[xwr]\d+|lr|pc)\b)/gi,
            )
            .map((s, i) =>
              i % 2 === 0 ? (
                s
              ) : (
                <b
                  key={i}
                  className={
                    s[0] === "[" ? "mem" : /^\d/.test(s) ? "imm" : "reg"
                  }
                >
                  {s}
                </b>
              ),
            )
        : val}
    </span>
  );
}

const numericOrder = new Intl.Collator("en", { numeric: true });
const DataRow = memo(function DataRow({
  row,
  columns,
  line,
  top,
  marked,
  onChoose,
  onMenu,
  onJump,
}: {
  row: Row;
  columns: string[];
  line: number;
  top: number;
  marked: boolean;
  onChoose: (row: Row, shift: boolean, ctrl: boolean) => void;
  onMenu: (row: Row) => void;
  onJump: (row: Row) => void;
}) {
  return (
    <div
      role="row"
      tabIndex={0}
      className={"datagrid tr " + (marked ? "marked" : "")}
      style={{ transform: `translateY(${top}px)`, height: line }}
      onClick={(e) => onChoose(row, e.shiftKey, e.ctrlKey || e.metaKey)}
      onKeyDown={(e) => {
        if (e.key === "Enter")
          onChoose(row, e.shiftKey, e.ctrlKey || e.metaKey);
      }}
      onDoubleClick={() => onJump(row)}
      onContextMenu={() => onMenu(row)}
    >
      {columns.map((k) => (
        <Cell key={k} name={k} value={row[k]} />
      ))}
    </div>
  );
});
const common = [
  "group",
  "field",
  "name",
  "library",
  "symbol",
  "address",
  "offset",
  "size",
  "bytes",
  "mnemonic",
  "operands",
  "raw",
  "value",
  "length",
  "encoding",
  "kind",
  "end",
  "tags",
  "description",
  "comment",
];
export function Table({
  rows,
  d,
  columns,
  onRow,
  tools,
  hideSearch = false,
  groupBy,
  selected,
}: {
  rows: Row[];
  d?: Tab;
  columns?: string[];
  onRow?: (r: Row) => void;
  tools?: ReactNode;
  hideSearch?: boolean;
  groupBy?: string;
  selected?: string;
}) {
  const t = useT(),
    parent = useRef<HTMLDivElement>(null),
    [query, set] = useState(""),
    [filter, setFilter] = useState(""),
    [sort, order] = useState(""),
    [desc, reverse] = useState(false),
    [widths, resize] = useState<Record<string, number>>({}),
    [hidden, hide] = useState<string[]>([]),
    [menu, toggle] = useState(false),
    [multi, choose] = useState<Set<Row>>(() => new Set()),
    [sourceAt, setSourceAt] = useState<bigint>(),
    [group, groupSet] = useState("");
  const at = selection((s) => (d ? s[d.id]?.at : undefined));
  useEffect(() => {
    const timer = setTimeout(() => setFilter(query.toLowerCase()), 180);
    return () => clearTimeout(timer);
  }, [query]);
  const all = useMemo(
    () =>
      columns ??
      Array.from(new Set(rows.flatMap((v) => Object.keys(v)))).sort(
        (a, b) =>
          (common.includes(a) ? common.indexOf(a) : 100) -
          (common.includes(b) ? common.indexOf(b) : 100),
      ),
    [columns, rows],
  );
  const cols = useMemo(
    () => all.filter((k) => !hidden.includes(k)),
    [all, hidden],
  );
  const filtered = useMemo(() => {
    if (!group && !filter && !sort) return rows;
    const r = rows.filter(
      (row) =>
        (!group || !groupBy || String(row[groupBy]) === group) &&
        (!filter ||
          Object.values(row).some((v) =>
            String(v).toLowerCase().includes(filter),
          )),
    );
    if (sort)
      r.sort(
        (a, b) =>
          numericOrder.compare(String(a[sort] ?? ""), String(b[sort] ?? "")) *
          (desc ? -1 : 1),
      );
    return r;
  }, [rows, filter, sort, desc, group, groupBy]);
  const line = prefs((p) => (p.dense ? 26 : 32));
  const vr = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => parent.current,
    estimateSize: () => line,
    overscan: 7,
  });
  const gridTemplateColumns = useMemo(
    () =>
      cols
        .map(
          (k) =>
            (widths[k] ??
              (
                {
                  offset: 126,
                  address: 146,
                  size: 80,
                  length: 88,
                  ordinal: 84,
                  bytes: 184,
                  mnemonic: 112,
                  operands: 232,
                  value: 245,
                  preview: 300,
                  symbol: 280,
                  description: 260,
                  bookmark: 62,
                  encoding: 110,
                } as Record<string, number>
              )[k] ??
              144) + "px",
        )
        .join(" "),
    [cols, widths],
  );
  const style: CSSProperties & { "--table-columns": string } = {
    "--table-columns": gridTemplateColumns,
  };
  const selectRange = useCallback(
    (row: Row) => {
      if (!d) return false;
      const range = rowRange(row, d.size);
      if (!range) return false;
      select(d.id, range.start, range.end);
      setSourceAt(range.start);
      return true;
    },
    [d],
  );
  const click = useCallback(
    (row: Row, shift: boolean, ctrl: boolean) => {
      choose((old) => {
        if (ctrl) {
          const next = new Set(old);
          if (!next.delete(row)) next.add(row);
          return next;
        }
        if (shift && old.size) {
          const anchor = old.values().next().value;
          const a = anchor && filtered.indexOf(anchor);
          const i = filtered.indexOf(row);
          if (a !== undefined && a >= 0 && i >= 0) {
            const range = filtered.slice(Math.min(i, a), Math.max(i, a) + 1);
            return new Set(i < a ? range.reverse() : range);
          }
        }
        return new Set([row]);
      });
      if (!selectRange(row)) setSourceAt(undefined);
      onRow?.(row);
    },
    [filtered, selectRange, onRow],
  );
  const jump = useCallback(
    (row: Row) => {
      if (selectRange(row)) go("hex");
    },
    [selectRange],
  );
  const [contextRow, setMenuRow] = useState<Row>();
  const menuRow =
    contextRow && filtered.includes(contextRow) ? contextRow : undefined;
  const context = useCallback(
    (row: Row) => {
      setMenuRow(row);
      click(row, false, false);
    },
    [click],
  );
  // Positions are transient after sorting, filtering or receiving another page.
  const chosen = useMemo(() => {
    if (!multi.size) return multi;
    // A cursor move in the adjacent Hex Viewer supersedes local row selection.
    if (sourceAt !== undefined && sourceAt !== at) return new Set<Row>();
    const visible = new Set(filtered);
    const rows = new Set([...multi].filter((r) => visible.has(r)));
    return rows.size === multi.size ? multi : rows;
  }, [filtered, multi, sourceAt, at]);
  useEffect(() => {
    if (chosen !== multi) choose(chosen);
    if (contextRow && !menuRow) setMenuRow(undefined);
  }, [chosen, multi, contextRow, menuRow]);
  const groups = useMemo(
    () =>
      groupBy
        ? Array.from(new Set(rows.map((r) => String(r[groupBy] ?? "")))).filter(
            Boolean,
          )
        : [],
    [rows, groupBy],
  );
  const copyRows = (list: Row[]) =>
    copy(
      list.map((r) => cols.map((k) => display(k, r[k])).join("\t")).join("\n"),
    );
  return (
    <div className="pane tableview">
      <div className="tools bar">
        {!hideSearch && (
          <label className="filter">
            <Search />
            <input
              data-search
              aria-label={t("find")}
              placeholder={t("find")}
              value={query}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        {groupBy && (
          <select
            aria-label={t(groupBy)}
            value={group}
            onChange={(e) => groupSet(e.target.value)}
          >
            <option value="">{t("all")}</option>
            {groups.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        )}
        <small>{filtered.length}</small>
        {tools}
        <button
          className="icon ml-auto"
          title={t("columns")}
          onClick={() => toggle(!menu)}
        >
          <Columns3 />
        </button>
        {chosen.size > 0 && (
          <button
            title={t("copyRow")}
            className="icon"
            onClick={() => copyRows([...chosen])}
          >
            <Copy />
          </button>
        )}
      </div>
      {menu && (
        <div className="tools bar">
          {all.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={cols.includes(k)}
                disabled={cols.length === 1 && cols[0] === k}
                onChange={() =>
                  hide(
                    hidden.includes(k)
                      ? hidden.filter((v) => v !== k)
                      : [...hidden, k],
                  )
                }
              />{" "}
              {t(k)}
            </label>
          ))}
        </div>
      )}
      <Context.Root
        onOpenChange={(open) => {
          if (!open) setMenuRow(undefined);
        }}
      >
        <Context.Trigger asChild>
          <div
            className="gridscroll"
            ref={parent}
            role="table"
            style={style}
            aria-rowcount={filtered.length + 1}
            onContextMenu={(e) => {
              if (!(e.target as Element).closest(".tr")) e.preventDefault();
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "c" && chosen.size) {
                e.preventDefault();
                copyRows([...chosen]);
              }
            }}
          >
            <div className="datagrid th" role="row">
              {cols.map((k) => (
                <button
                  key={k}
                  role="columnheader"
                  aria-sort={
                    sort === k ? (desc ? "descending" : "ascending") : "none"
                  }
                  onClick={() => {
                    reverse(sort === k && !desc);
                    order(k);
                  }}
                >
                  {t(k)}
                  {sort === k ? (desc ? " ↓" : " ↑") : ""}
                  <i
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => {
                      const w = e.currentTarget.parentElement!.offsetWidth;
                      drag(e, (x) =>
                        resize((v) => ({ ...v, [k]: Math.max(48, w + x) })),
                      );
                    }}
                  />
                </button>
              ))}
            </div>
            {!filtered.length && <div className="nothing">{t("noData")}</div>}
            <div style={{ position: "relative", height: vr.getTotalSize() }}>
              {vr.getVirtualItems().map((v) => {
                const r = filtered[v.index],
                  offset = r.offset == null ? null : String(r.offset);
                return (
                  <DataRow
                    key={v.index}
                    row={r}
                    columns={cols}
                    top={v.start}
                    line={line}
                    marked={
                      (at !== undefined && offset === String(at)) ||
                      chosen.has(r) ||
                      selected === offset
                    }
                    onChoose={click}
                    onMenu={context}
                    onJump={jump}
                  />
                );
              })}
            </div>
          </div>
        </Context.Trigger>
        <Context.Portal>
          <Context.Content className="context">
            {menuRow && (
              <>
                <Context.Item onSelect={() => copyRows([menuRow])}>
                  {t("copyRow")}
                </Context.Item>
                {["address", "offset", "bytes", "value", "symbol"]
                  .filter((k) => menuRow[k] != null)
                  .map((k) => (
                    <Context.Item
                      key={k}
                      onSelect={() => copy(display(k, menuRow[k]))}
                    >
                      {t("copy")} · {k}
                    </Context.Item>
                  ))}
                {d && rowRange(menuRow, d.size) && (
                  <>
                    <Context.Item onSelect={() => go("hex")}>
                      {t("hex")}
                    </Context.Item>
                    <Context.Item
                      onSelect={() => ui.setState({ dialog: "note" })}
                    >
                      <Bookmark />
                      {t("newMark")}
                    </Context.Item>
                  </>
                )}
              </>
            )}
          </Context.Content>
        </Context.Portal>
      </Context.Root>
    </div>
  );
}
export const usePosition = (d: Tab) =>
  selection((s) => s[d.id] ?? emptySelection);
