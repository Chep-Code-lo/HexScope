import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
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
export function useJob(d: Tab, kind: string, skip = 0, take = 512) {
  const job = jobs((s) => s.items[d.id + kind]),
    [result, set] = useState<{ key: string; page: Page }>();
  const key = job?.id + "-" + skip + "-" + take;
  useEffect(() => {
    let active = true;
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
  if (!job) return null;
  const busy = ["Queued", "Running"].includes(job.status);
  return (
    <div className="progress">
      {busy && <progress max={1} value={job.progress ?? undefined} />}
      <span>
        {t(job.status)} · {job.duration} ms
      </span>
      {job.error && <span className="danger">{job.error}</span>}
      {busy && (
        <button
          title={t("cancel")}
          onClick={() => void call("cancel", { job: job.id }).catch(error)}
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
        disabled={!skip}
        onClick={() => set(Math.max(skip - take, 0))}
      >
        <ChevronLeft />
      </button>
      {page.total ? skip + 1 : 0}–{skip + page.rows.length} / {page.total}
      <button
        className="icon"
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
      <select value={format} onChange={(e) => set(e.target.value)}>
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
const Cell = memo(function Cell({
  name,
  value,
}: {
  name: string;
  value: Row[string];
}) {
  const val = display(name, value);
  return (
    <span role="cell" className={"cell " + name} title={val}>
      {name === "operands"
        ? val
            .split(
              /(\[[^\]]+\]|\b(?:0x[\da-f]+|\d+)\b|%?\b(?:[er]?[abcd]x|[re]?(?:sp|bp|di|si|ip)|[xwr]\d+|lr|pc)\b)/gi,
            )
            .map((s, i) => (
              <b
                key={i}
                className={
                  i % 2
                    ? s[0] === "["
                      ? "mem"
                      : /^\d/.test(s)
                        ? "imm"
                        : "reg"
                    : ""
                }
              >
                {s}
              </b>
            ))
        : val}
    </span>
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
    [multi, choose] = useState<number[]>([]),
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
  const cols = all.filter((k) => !hidden.includes(k));
  const filtered = useMemo(() => {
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
          String(a[sort] ?? "").localeCompare(String(b[sort] ?? ""), "en", {
            numeric: true,
          }) * (desc ? -1 : 1),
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
  const gridTemplateColumns = cols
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
    .join(" ");
  function click(row: Row, i: number, shift: boolean, ctrl: boolean) {
    choose((old) => {
      if (ctrl)
        return old.includes(i) ? old.filter((n) => n !== i) : [...old, i];
      if (shift && old.length) {
        const a = old[0];
        return Array.from(
          { length: Math.abs(i - a) + 1 },
          (_, j) => a + (i < a ? -j : j),
        );
      }
      return [i];
    });
    if (
      d &&
      row.offset != null &&
      BigInt(row.offset as string) < BigInt(d.size)
    ) {
      const a = BigInt(String(row.offset)),
        n = BigInt(
          String(row.size ?? (row.encoding ? row.bytes : row.length) ?? 1),
        );
      select(d.id, a, n > 0n && a + n <= BigInt(d.size) ? a + n - 1n : a);
    }
    onRow?.(row);
  }
  const [menuRow, setMenuRow] = useState<Row>();
  const chosen = multi.map((i) => filtered[i]).filter(Boolean);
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
              placeholder={t("find")}
              value={query}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        )}
        {groupBy && (
          <select value={group} onChange={(e) => groupSet(e.target.value)}>
            <option value="">{t("all")}</option>
            {Array.from(new Set(rows.map((r) => String(r[groupBy] ?? ""))))
              .filter(Boolean)
              .map((v) => (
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
        {chosen.length > 0 && (
          <button
            title={t("copyRow")}
            className="icon"
            onClick={() => copyRows(chosen)}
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
      <Context.Root>
        <Context.Trigger asChild>
          <div
            className="gridscroll"
            ref={parent}
            role="table"
            onKeyDown={(e) => {
              if (e.ctrlKey && e.key === "c" && chosen.length) {
                e.preventDefault();
                copyRows(chosen);
              }
            }}
          >
            <div
              className="datagrid th"
              style={{ gridTemplateColumns }}
              role="row"
            >
              {cols.map((k) => (
                <button
                  key={k}
                  role="columnheader"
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
                  offset = r.offset == null ? null : String(r.offset),
                  canJump =
                    d && offset !== null && BigInt(offset) < BigInt(d.size);
                return (
                  <div
                    key={v.index}
                    onContextMenu={() => {
                      setMenuRow(r);
                      if (canJump) select(d.id, BigInt(offset));
                    }}
                    role="row"
                    tabIndex={0}
                    className={
                      "datagrid tr " +
                      ((at !== undefined && offset === String(at)) ||
                      multi.includes(v.index) ||
                      (selected && selected === offset)
                        ? "marked"
                        : "")
                    }
                    style={{
                      gridTemplateColumns,
                      transform: `translateY(${v.start}px)`,
                      height: line,
                    }}
                    onClick={(e) => click(r, v.index, e.shiftKey, e.ctrlKey)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter")
                        click(r, v.index, e.shiftKey, e.ctrlKey);
                    }}
                    onDoubleClick={() => {
                      if (canJump) {
                        select(d.id, BigInt(offset));
                        go("hex");
                      }
                    }}
                  >
                    {cols.map((k) => (
                      <Cell key={k} name={k} value={r[k]} />
                    ))}
                  </div>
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
                {d &&
                  menuRow.offset != null &&
                  BigInt(String(menuRow.offset)) < BigInt(d.size) && (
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
