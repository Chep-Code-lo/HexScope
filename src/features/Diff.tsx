import { useEffect, useRef, useState } from "react";
import { docs, open, run, select, type Tab, error } from "../stores/state";
import {
  usePosition,
  useJob,
  Progress,
  Table,
  Fields,
  Paginator,
  Export,
} from "../components/Data";
import { useT } from "../lib/i18n";
import { cache } from "./hex/cache";
import { call, hex, size } from "../lib/ipc";
import type { Row } from "../lib/types";
export function Diff({ d }: { d: Tab }) {
  const t = useT(),
    tabs = docs((s) => s.tabs).filter((f) => f.id !== d.id),
    [id, set] = useState(tabs[0]?.id ?? ""),
    other = tabs.find((f) => f.id === id),
    [skip, setSkip] = useState(0),
    { job, page: result } = useJob(d, "diff", skip, 256),
    page = job?.other === id ? result : undefined,
    { at } = usePosition(d),
    [base, move] = useState((at / 8n) * 8n),
    [cursor, point] = useState(at),
    request = useRef({ serial: 0 }),
    [pair, load] = useState<Uint8Array[]>([]),
    a = useJob(d, "hash"),
    b = useJob(other ?? d, "hash");
  const max =
    other && BigInt(other.size) > BigInt(d.size)
      ? BigInt(other.size)
      : BigInt(d.size);
  useEffect(() => {
    let live = true;
    const token = request.current;
    load([]);
    if (other)
      void Promise.all(
        [d, other].map((f) => {
          const n = BigInt(f.size);
          return n > base
            ? cache.range(f.id, base, base + 160n > n ? n : base + 160n, n)
            : new Uint8Array();
        }),
      )
        .then((v) => {
          if (live) load(v);
        })
        .catch(error);
    return () => {
      live = false;
      token.serial++;
    };
  }, [d, other, base]);
  function jump(r: Row) {
    const n = BigInt(String(r.offset));
    point(n);
    move((n / 8n) * 8n);
    if (n < BigInt(d.size)) select(d.id, n);
  }
  async function seek(forward: boolean) {
    if (!page || !job) return;
    const token = request.current;
    const current = ++token.serial;
    try {
      const hit = await call("adjacent_change", {
        job: job.id,
        offset: String(cursor),
        forward,
      });
      if (!hit || token.serial !== current) return;
      setSkip(Math.floor(hit[0] / 256) * 256);
      jump({ offset: hit[1] });
    } catch (e) {
      if (token.serial === current) error(e);
    }
  }
  return (
    <div className="pane">
      <div className="tools bar">
        <select
          value={id}
          onChange={(e) => {
            set(e.target.value);
            point(0n);
            move(0n);
            setSkip(0);
          }}
        >
          <option value="">—</option>
          {tabs.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <button onClick={() => void open(true)}>{t("open")}</button>
        <button
          className="primary"
          disabled={!other}
          onClick={() => {
            setSkip(0);
            void run(d.id, "diff", { other: id });
            if (!a.job || ["Cancelled", "Failed"].includes(a.job.status))
              void run(d.id, "hash");
            if (
              other &&
              (!b.job || ["Cancelled", "Failed"].includes(b.job.status))
            )
              void run(other.id, "hash");
          }}
        >
          {t("compare")}
        </button>
        <button
          disabled={
            !page ||
            !page.total ||
            (page.total === 1 && page.rows[0]?.kind === "Equal")
          }
          onClick={() => void seek(false)}
        >
          {t("prev")}
        </button>
        <button
          disabled={
            !page ||
            !page.total ||
            (page.total === 1 && page.rows[0]?.kind === "Equal")
          }
          onClick={() => void seek(true)}
        >
          {t("next")}
        </button>
      </div>
      <small className="warn">{t("diffHint")}</small>
      <Progress job={job?.other === id ? job : undefined} />
      {other && (
        <>
          <div
            className="compare"
            onWheel={(e) => {
              const n = base + (e.deltaY > 0 ? 24n : -24n);
              if (n >= 0n && n < max) move(n);
            }}
          >
            {[d, other].map((f, i) => (
              <div key={f.id}>
                <h3>
                  {f.name} · {size(f.size)} · {f.format}
                </h3>
                <small
                  title={String((i ? b : a).page?.summary["SHA-256"] ?? "—")}
                >
                  SHA-256 ·{" "}
                  {String((i ? b : a).page?.summary["SHA-256"] ?? "—").slice(
                    0,
                    16,
                  )}
                </small>
                {Array.from({ length: 20 }, (_, j) => (
                  <div className="diffline" key={j}>
                    <code>{hex(base + BigInt(j * 8))}</code>
                    {Array.from({ length: 8 }, (_, k) => {
                      const n = j * 8 + k,
                        v = pair[i]?.[n];
                      return (
                        <span
                          key={k}
                          className={pair[1 - i]?.[n] !== v ? "different" : ""}
                        >
                          {v === undefined ? "  " : hex(v, 2)}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            ))}
          </div>
          {page && (
            <>
              <Fields values={page.summary} />
              <Table
                rows={page.rows}
                onRow={jump}
                tools={<Export d={d} table="diff" />}
              />
              <Paginator skip={skip} set={setSkip} page={page} />
            </>
          )}
        </>
      )}
    </div>
  );
}
