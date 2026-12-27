import {
  memo,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useCallback,
  type KeyboardEvent,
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
const ascii = (b: number) =>
  b >= 32 && b < 127 ? String.fromCharCode(b) : ".";
type LineProps = {
  id: string;
  off: bigint;
  size: bigint;
  at: bigint;
  end: bigint;
  page?: { start: bigint; data: Uint8Array };
  bpr: number;
  height: number;
  y: number;
  upper: boolean;
  label: string;
  digits: number;
  anchor: RefObject<bigint | null>;
};
const digits = Array.from({ length: 256 }, (_, i) => hex(i, 2));
const HexLine = memo(function HexLine({
  id,
  off,
  size,
  at,
  end,
  page,
  bpr,
  height,
  y,
  upper,
  label,
  digits: width,
  anchor,
}: LineProps) {
  const arr = Array.from({ length: bpr }, (_, i) => {
    const n = off + BigInt(i),
      value = page?.data[Number(n - (page?.start ?? 0n))];
    return {
      n,
      value,
      cls:
        n === at
          ? "cursor"
          : n >= min(at, end) && n <= max(at, end)
            ? "selected"
            : value === 0
              ? "zero"
              : "",
    };
  });
  function cell(i: number, isAscii: boolean) {
    const { n, value, cls } = arr[i];
    return (
      <span
        key={i}
        className={cls}
        data-at={String(n)}
        onPointerDown={(e) => {
          if (n >= size || e.button !== 0) return;
          e.currentTarget
            .closest<HTMLElement>(".hexscroll")
            ?.focus({ preventScroll: true });
          anchor.current = e.shiftKey
            ? (selection.getState()[id]?.end ?? 0n)
            : n;
          select(id, n, anchor.current);
        }}
        onPointerEnter={() => {
          if (anchor.current !== null && n < size)
            select(id, n, anchor.current);
        }}
      >
        {value === undefined
          ? n < size
            ? "·"
            : " "
          : isAscii
            ? ascii(value)
            : upper
              ? digits[value]
              : digits[value].toLowerCase()}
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
export function Inspector({ d }: { d: Tab }) {
  const t = useT(),
    { at, end } = selection((s) => s[d.id] ?? emptySelection),
    little = prefs((s) => s.little),
    [data, set] = useState<Row>({});
  useEffect(() => {
    let live = true;
    set({});
    if (d.size !== "0") {
      const timer = setTimeout(
        () =>
          void call("inspect", { id: d.id, offset: String(at), little })
            .then((r) => {
              if (live) set(r);
            })
            .catch((e) => {
              if (live) error(e);
            }),
        30,
      );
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
    </section>
  );
}
export function Hex({ d }: { d: Tab }) {
  const t = useT(),
    id = d.id,
    size = BigInt(d.size),
    { at, end } = selection((s) => s[id] ?? emptySelection),
    { bpr, upper, decimal, fontSize } = prefs(),
    b = BigInt(bpr),
    rows = (size + b - 1n) / b,
    dialog = ui((s) => s.dialog),
    job = jobs((s) => s.items[id + "search"]);
  const [base, setBase] = useState((at / b / segment) * segment),
    [page, setPage] = useState<{ start: bigint; data: Uint8Array }>(),
    [q, setQ] = useState(""),
    [mode, setMode] = useState("hex"),
    [match, setMatch] = useState({ index: 0, total: 0, limited: false }),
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
            setPage({ start, data });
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
    return () => window.removeEventListener("pointerup", up);
  }, []);
  const previous = useRef(0);
  const show = useCallback(
    async (job: string, index: number) => {
      const seq = ++previous.current;
      const p = await call("page", { job, skip: index, take: 1 });
      if (
        previous.current !== seq ||
        jobs.getState().items[id + "search"]?.id !== job
      )
        return;
      setMatch({ index, total: p.total, limited: p.incomplete });
      if (p.rows.length) {
        const n = BigInt(String(p.rows[0].offset));
        select(id, n, n + BigInt(String(p.summary.length)) - 1n);
      }
    },
    [id],
  );
  const next = useCallback(
    (step: number) => {
      if (match.total && job?.status === "Completed")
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
    const result = await run(id, "search", { text: q, hex: mode === "hex" });
    if (result?.status === "Completed") await show(result.id, 0);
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
    copy(
      Array.from(data, (n) => (type === "hex" ? format(n, 2) : ascii(n))).join(
        type === "hex" ? " " : "",
      ),
    );
  }
  function format(n: number | bigint, width: number) {
    const str = hex(n, width);
    return upper ? str : str.toLowerCase();
  }
  const position = (n: bigint) => (decimal ? String(n) : format(n, 8));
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
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="hex">Hex</option>
            <option value="ascii">ASCII / UTF-8</option>
          </select>
          <input
            autoFocus
            data-search
            maxLength={4096}
            value={q}
            placeholder={t("find")}
            onChange={(e) => setQ(e.target.value)}
          />
          <button disabled={!q}>
            <Search />
          </button>
          <button type="button" title={t("prev")} onClick={() => next(-1)}>
            <ArrowUp />
          </button>
          <button type="button" title={t("next")} onClick={() => next(1)}>
            <ArrowDown />
          </button>
          {job?.status === "Completed"
            ? `${match.total ? match.index + 1 : 0} / ${match.total}${match.limited ? "+" : ""}`
            : job?.status}
          <button type="button" className="icon" onClick={() => action("find")}>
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
            aria-label={t("hex")}
          >
            <div className="hexrow head">
              <code
                style={{
                  width: Math.max(10, position(size).length + 2) + "ch",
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
                  marked = off <= max(at, end) && off + b > min(at, end);
                return (
                  <HexLine
                    key={index}
                    id={id}
                    off={off}
                    size={size}
                    at={marked ? at : -1n}
                    end={marked ? end : -1n}
                    page={page}
                    bpr={bpr}
                    height={height}
                    y={y}
                    upper={upper}
                    label={position(off)}
                    digits={Math.max(10, position(size).length + 2)}
                    anchor={anchor}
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
}
