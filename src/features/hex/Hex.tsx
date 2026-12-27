import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as Context from "@radix-ui/react-context-menu";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Search,
  X,
} from "lucide-react";
import { cache, PAGE } from "./cache";
import { call, hex, parseOffset } from "../../lib/ipc";
import {
  change,
  copy,
  current,
  emptySelection,
  error,
  jobs,
  prefs,
  run,
  select,
  selection,
  ui,
  type Tab,
} from "../../stores/state";
import { useT } from "../../lib/i18n";
import type { Row } from "../../lib/types";
const segment = 65536n;
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
const ascii = Array.from({ length: 256 }, (_, b) =>
  b >= 32 && b < 127 ? String.fromCharCode(b) : ".",
);
type LineProps = {
  off: bigint;
  size: bigint;
  cursor: bigint;
  start: bigint;
  end: bigint;
  page?: { start: bigint; data: Uint8Array };
  bpr: number;
  height: number;
  y: number;
  upper: boolean;
  label: string;
  digits: number;
};
const digits = Array.from({ length: 256 }, (_, i) => hex(i, 2));
const lowercase = digits.map((v) => v.toLowerCase());
const HexLine = memo(function HexLine({
  off,
  size,
  cursor,
  start,
  end,
  page,
  bpr,
  height,
  y,
  upper,
  label,
  digits: width,
}: LineProps) {
  const bytes = upper ? digits : lowercase;
  const base =
    page && off >= page.start && off < page.start + BigInt(page.data.length)
      ? Number(off - page.start)
      : -1;
  // A range miss can otherwise mount ~2,600 disposable spans at 32 B/row.
  // Keep marked rows byte-addressable and group only unselected loading cells.
  if (base < 0 && start < 0n) {
    const count = Number(min(size - off, BigInt(bpr)));
    return (
      <div
        className="hexrow"
        aria-busy="true"
        style={{ transform: `translateY(${y}px)`, height }}
      >
        <code style={{ width: width + "ch" }}>{label}</code>
        {Array.from({ length: bpr / 8 }, (_, i) => (
          <i key={i} data-first={String(off + BigInt(i * 8))} data-columns={8}>
            {"·".repeat(Math.max(0, Math.min(8, count - i * 8)))}
          </i>
        ))}
        <em>
          <i
            data-first={String(off)}
            data-columns={bpr}
            style={{ width: bpr * 1.16 + "ch" }}
          >
            {"·".repeat(count)}
          </i>
        </em>
      </div>
    );
  }
  const arr = Array.from({ length: bpr }, (_, i) => {
    const n = off + BigInt(i),
      value = base < 0 ? undefined : page?.data[base + i];
    return {
      at: n < size ? String(n) : undefined,
      value,
      cls:
        n === cursor
          ? "cursor"
          : n >= start && n <= end
            ? "selected"
            : value === 0
              ? "zero"
              : "",
    };
  });
  function cell(i: number, isAscii: boolean) {
    const { at, value, cls } = arr[i];
    return (
      <span key={i} className={cls} data-at={at}>
        {value === undefined
          ? at !== undefined
            ? "·"
            : " "
          : isAscii
            ? ascii[value]
            : bytes[value]}
      </span>
    );
  }
  return (
    <div className="hexrow" style={{ transform: `translateY(${y}px)`, height }}>
      <code style={{ width: width + "ch" }}>{label}</code>
      {arr.map((_, i) => cell(i, false))}
      <em>{arr.map((_, i) => cell(i, true))}</em>
    </div>
  );
});
// Only share an outstanding read. Never reuse a settled value after a file change.
let inspection:
  | {
      id: string;
      at: bigint;
      little: boolean;
      request: Promise<Row>;
    }
  | undefined;
function inspect(id: string, at: bigint, little: boolean) {
  if (
    inspection?.id === id &&
    inspection.at === at &&
    inspection.little === little
  )
    return inspection.request;
  const request = call("inspect", { id, offset: String(at), little });
  inspection = { id, at, little, request };
  const clear = () => {
    if (inspection?.request === request) inspection = undefined;
  };
  void request.then(clear, clear);
  return request;
}

export function Inspector({ d }: { d: Tab }) {
  const t = useT(),
    { at, end } = selection((s) => s[d.id] ?? emptySelection),
    little = prefs((s) => s.little),
    [result, set] = useState<{
      id: string;
      at: bigint;
      little: boolean;
      data: Row;
    }>(),
    data =
      result &&
      result.id === d.id &&
      result.at === at &&
      result.little === little
        ? result.data
        : undefined;
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    if (d.size !== "0") {
      const load = () => {
        void inspect(d.id, at, little)
          .then((r) => {
            if (live) set({ id: d.id, at, little, data: r });
          })
          .catch((e) => {
            if (live) {
              set({ id: d.id, at, little, data: {} });
              error(e);
            }
          });
      };
      // Let fresh opens overlap hydration. Coalesce both pointer motion and
      // repeated Ctrl+Tab through documents whose hydration already finished.
      const tab = current();
      const immediate =
        previous.current !== d.id &&
        !(tab?.id === d.id && (tab.structure || tab.notes));
      previous.current = d.id;
      const timer = immediate ? undefined : setTimeout(load, 30);
      if (immediate) load();
      return () => {
        live = false;
        clearTimeout(timer);
      };
    }
  }, [at, d.id, d.size, little]);
  return (
    <section className="inspect scroll">
      <h3>{t("inspector")}</h3>
      <select
        aria-label={t("endian")}
        value={little ? "le" : "be"}
        onChange={(e) => change({ little: e.target.value === "le" })}
      >
        <option value="le">Little Endian</option>
        <option value="be">Big Endian</option>
      </select>
      {Object.entries({
        "Offset HEX": "0x" + hex(at),
        "Offset DEC": String(at),
        [t("selected")]:
          d.size === "0" ? "0" : String(max(at, end) - min(at, end) + 1n),
        ...data,
      }).map(([k, v]) => (
        <button
          key={k}
          title={t("copy") + " · " + (v ?? "N/A")}
          onClick={() => copy(String(v ?? "N/A"))}
        >
          <span>{k}</span>
          <code>{v ?? "N/A"}</code>
        </button>
      ))}
      {d.size !== "0" && data === undefined && (
        <p role="status">{t("loading")}</p>
      )}
    </section>
  );
}
export const Hex = memo(function Hex({ d }: { d: Tab }) {
  const t = useT(),
    id = d.id,
    size = BigInt(d.size),
    { at, end } = selection((s) => s[id] ?? emptySelection),
    bpr = prefs((p) => p.bpr),
    upper = prefs((p) => p.upper),
    decimal = prefs((p) => p.decimal),
    fontSize = prefs((p) => p.fontSize),
    b = BigInt(bpr),
    rows = (size + b - 1n) / b,
    dialog = ui((s) => s.dialog),
    job = jobs((s) => s.items[id + "search"]);
  const [base, setBase] = useState((at / b / segment) * segment),
    [page, setPage] = useState<{
      id: string;
      start: bigint;
      data: Uint8Array;
    }>(),
    [q, setQ] = useState(""),
    [mode, setMode] = useState("hex"),
    [match, setMatch] = useState<{
      job: string;
      index: number;
      total: number;
      limited: boolean;
    }>(),
    [jump, setJump] = useState(""),
    [bad, setBad] = useState(false);
  const parent = useRef<HTMLDivElement>(null),
    anchor = useRef<bigint | null>(null),
    height = fontSize + 10,
    count = Number(min(segment, max(0n, rows - base)));
  const vr = useVirtualizer({
    count,
    getScrollElement: () => parent.current,
    estimateSize: () => height,
    overscan: 10,
    scrollPaddingEnd: 42,
  });
  const items = vr.getVirtualItems(),
    first = items[0]?.index ?? 0,
    last = items.at(-1)?.index ?? 40;
  const start = (((base + BigInt(first)) * b) / PAGE) * PAGE,
    stop = min(
      size,
      (((base + BigInt(last) + 1n) * b + PAGE - 1n) / PAGE) * PAGE,
    );
  useLayoutEffect(() => {
    const row = at / b;
    if (row < base || row >= base + segment) {
      setBase((row / segment) * segment);
      return;
    }
    const el = parent.current;
    if (!el || !count) return;
    const index = Number(row - base),
      y = index * height;
    if (y < el.scrollTop || y + height + 42 > el.scrollTop + el.clientHeight)
      vr.scrollToIndex(index, { align: "center" });
  }, [at, b, base, count, vr, height]);
  useEffect(() => {
    let live = true;
    if (stop > start)
      void cache
        .range(id, start, stop, size)
        .then((data) => {
          if (live) {
            setPage({ id, start, data });
            if (stop < size)
              void cache.get(id, stop, size).catch(() => undefined);
          }
        })
        .catch((e) => {
          if (live) error(e);
        });
    return () => {
      live = false;
    };
  }, [id, start, stop, size]);
  useEffect(() => {
    const up = () => {
      anchor.current = null;
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("blur", up);
    };
  }, []);
  function selectByte(e: PointerEvent<HTMLDivElement>) {
    if (!(e.target instanceof HTMLElement)) return;
    const { at: offset, first, columns } = e.target.dataset;
    let n: bigint;
    if (offset !== undefined) {
      if (e.type === "pointermove") return;
      n = BigInt(offset);
    } else if (first && columns) {
      if (e.type === "pointermove" && anchor.current === null) return;
      // Only the loading groups need a hit test. Never measure loaded rows.
      const { left, width } = e.target.getBoundingClientRect();
      const index = Math.floor(((e.clientX - left) / width) * Number(columns));
      if (!(index >= 0 && index < Number(columns))) return;
      n = BigInt(first) + BigInt(index);
    } else return;
    if (n < 0n || n >= size) return;
    if (e.type === "pointerdown") {
      if (e.button === 2 && (n < min(at, end) || n > max(at, end)))
        select(id, n);
      if (e.button !== 0) return;
      e.currentTarget.focus({ preventScroll: true });
      anchor.current = e.shiftKey ? end : n;
    } else if (!(e.buttons & 1)) {
      anchor.current = null;
    }
    if (anchor.current !== null && (at !== n || end !== anchor.current))
      select(id, n, anchor.current);
  }
  const previous = useRef(0);
  useEffect(
    () => () => {
      previous.current++;
    },
    [id],
  );
  const show = useCallback(
    async (job: string, index: number) => {
      const seq = ++previous.current;
      const p = await call("page", { job, skip: index, take: 1 }).catch((e) => {
        if (
          previous.current === seq &&
          jobs.getState().items[id + "search"]?.id === job
        )
          error(e);
      });
      if (
        !p ||
        previous.current !== seq ||
        jobs.getState().items[id + "search"]?.id !== job
      )
        return;
      setMatch({ job, index, total: p.total, limited: p.incomplete });
      if (p.rows.length) {
        const n = BigInt(String(p.rows[0].offset));
        select(id, n, n + BigInt(String(p.summary.length)) - 1n);
      }
    },
    [id],
  );
  const next = useCallback(
    (step: number) => {
      if (job?.status === "Completed" && match?.job !== job.id)
        void show(job.id, 0).catch(error);
      else if (match?.total && job?.status === "Completed")
        void show(
          job.id,
          (match.index + step + match.total) % match.total,
        ).catch(error);
      else ui.setState({ dialog: "find" });
    },
    [job, match, show],
  );
  useEffect(() => {
    const nav = (e: Event) => next((e as CustomEvent<number>).detail);
    window.addEventListener("findNext", nav);
    return () => window.removeEventListener("findNext", nav);
  }, [next]);
  async function search() {
    const seq = ++previous.current;
    const result = await run(id, "search", { text: q, hex: mode === "hex" });
    if (seq === previous.current && result?.status === "Completed")
      await show(result.id, 0);
  }
  function move(n: bigint, extend = false) {
    if (n >= 0n && n < size) select(id, n, extend ? end : n);
  }
  function key(e: KeyboardEvent) {
    const k = e.key,
      steps: Record<string, bigint> = {
        ArrowUp: -b,
        ArrowDown: b,
        ArrowLeft: -1n,
        ArrowRight: 1n,
        PageDown: b * 16n,
        PageUp: -b * 16n,
        Home: -at,
        End: size - 1n - at,
      };
    if (k in steps) {
      e.preventDefault();
      move(max(0n, min(size - 1n, at + steps[k])), e.shiftKey);
    }
    if (e.ctrlKey && k === "c") void copyRange("hex").catch(error);
  }
  async function copyRange(type: string) {
    const data = await cache.range(id, min(at, end), max(at, end) + 1n, size);
    const lookup = type === "hex" ? (upper ? digits : lowercase) : ascii;
    copy(Array.from(data, (n) => lookup[n]).join(type === "hex" ? " " : ""));
  }
  function format(n: number | bigint, width: number) {
    const str = hex(n, width);
    return upper ? str : str.toLowerCase();
  }
  const position = (n: bigint) => (decimal ? String(n) : format(n, 8));
  const labelWidth = Math.max(10, position(size).length + 2);
  const low = min(at, end),
    high = max(at, end);
  const action = (v: string) => ui.setState({ dialog: dialog === v ? "" : v });
  if (!size) return <div className="nothing">{t("empty")}</div>;
  return (
    <div className="hexview">
      <div className="tools bar">
        <select
          aria-label="Bytes / row"
          value={bpr}
          onChange={(e) => change({ bpr: Number(e.target.value) })}
        >
          {[8, 16, 32].map((n) => (
            <option key={n} value={n}>
              {n} B
            </option>
          ))}
        </select>
        <button title={t("jump")} onClick={() => action("jump")}>
          <CornerDownRight />
          {"0x" + format(at, 8)}
        </button>
        <button
          className="icon"
          title={t("find")}
          onClick={() => action("find")}
        >
          <Search />
        </button>
        <button
          title={t("newMark")}
          className="icon"
          onClick={() => action("note")}
        >
          <Bookmark />
        </button>
        {rows > segment && (
          <>
            <button
              className="icon"
              title={t("prev")}
              disabled={base === 0n}
              onClick={() => move((base - 1n) * b)}
            >
              <ChevronLeft />
            </button>
            <span>
              {String(base / segment + 1n)} /{" "}
              {String((rows + segment - 1n) / segment)}
            </span>
            <button
              className="icon"
              title={t("next")}
              disabled={base + segment >= rows}
              onClick={() => move((base + segment) * b)}
            >
              <ChevronRight />
            </button>
          </>
        )}
      </div>
      {dialog === "jump" && (
        <form
          className="tools bar"
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseOffset(jump, size);
            if (n === null) setBad(true);
            else {
              move(n);
              action("jump");
              setBad(false);
            }
          }}
        >
          <input
            autoFocus
            aria-label={t("jump")}
            placeholder="0x00 / DEC"
            value={jump}
            onChange={(e) => setJump(e.target.value)}
          />
          <button>{t("jump")}</button>
          {bad && <span className="danger">{t("invalid")}</span>}
        </form>
      )}
      {dialog === "find" && (
        <form
          className="tools bar"
          onSubmit={(e) => {
            e.preventDefault();
            void search().catch(error);
          }}
        >
          <select
            aria-label={t("encoding")}
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="hex">Hex</option>
            <option value="ascii">ASCII / UTF-8</option>
          </select>
          <input
            autoFocus
            data-search
            aria-label={t("find")}
            maxLength={4096}
            value={q}
            placeholder={t("find")}
            onChange={(e) => setQ(e.target.value)}
          />
          <button aria-label={t("find")} disabled={!q}>
            <Search />
          </button>
          <button type="button" title={t("prev")} onClick={() => next(-1)}>
            <ArrowUp />
          </button>
          <button type="button" title={t("next")} onClick={() => next(1)}>
            <ArrowDown />
          </button>
          {job?.status === "Completed" && match?.job === job.id
            ? `${match.total ? match.index + 1 : 0} / ${match.total}${match.limited ? "+" : ""}`
            : job && t(job.status)}
          <button
            type="button"
            aria-label={t("close")}
            className="icon"
            onClick={() => action("find")}
          >
            <X />
          </button>
        </form>
      )}
      <Context.Root>
        <Context.Trigger asChild>
          <div
            className="hexscroll"
            ref={parent}
            role="grid"
            tabIndex={0}
            onKeyDown={key}
            onPointerDown={selectByte}
            onPointerOver={selectByte}
            onPointerMove={selectByte}
            aria-label={t("hex")}
          >
            <div className="hexrow head">
              <code
                style={{
                  width: labelWidth + "ch",
                }}
              >
                Offset
              </code>
              {Array.from({ length: bpr }, (_, i) => (
                <span key={i}>{format(i, 2)}</span>
              ))}
              <em>ASCII</em>
            </div>
            <div style={{ height: vr.getTotalSize(), position: "relative" }}>
              {items.map(({ index, start: y }) => {
                const off = (base + BigInt(index)) * b,
                  marked = off <= high && off + b > low;
                return (
                  <HexLine
                    key={index}
                    off={off}
                    size={size}
                    cursor={at >= off && at < off + b ? at : -1n}
                    start={marked ? max(low, off) : -1n}
                    end={marked ? min(high, off + b - 1n) : -1n}
                    page={page?.id === id ? page : undefined}
                    bpr={bpr}
                    height={height}
                    y={y}
                    upper={upper}
                    label={position(off)}
                    digits={labelWidth}
                  />
                );
              })}
            </div>
          </div>
        </Context.Trigger>
        <Context.Portal>
          <Context.Content className="context">
            {["copyHex", "copyAscii", "copyOffset", "newMark"].map((k, i) => (
              <Context.Item
                key={k}
                onSelect={() => {
                  if (i < 2) void copyRange(i ? "ascii" : "hex").catch(error);
                  else if (i === 2) copy("0x" + hex(at));
                  else action("note");
                }}
              >
                {t(k)}
              </Context.Item>
            ))}
          </Context.Content>
        </Context.Portal>
      </Context.Root>
    </div>
  );
});
