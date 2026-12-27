import { useEffect, useRef, useState } from "react";
import {
  docs,
  jobs,
  open,
  run,
  select,
  type Tab,
  error,
} from "../stores/state";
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
    comparedId = jobs((s) => s.items[d.id + "diff"]?.other),
    [id, set] = useState(comparedId ?? tabs[0]?.id ?? ""),
    partner = tabs.find((f) => f.id === id),
    other = partner?.stale ? undefined : partner,
    [skip, setSkip] = useState(0),
    { job, page } = useJob(
      other && comparedId === id ? d : undefined,
      "diff",
      skip,
      256,
    ),
    { at } = usePosition(d),
    [base, move] = useState((at / 8n) * 8n),
    [cursor, point] = useState(at),
    request = useRef({ serial: 0 }),
    [result, load] = useState<{ key: string; bytes: Uint8Array[] }>(),
    otherId = other?.id,
    otherSize = other?.size,
    key = d.id + ":" + otherId + ":" + base,
    pair = result?.key === key ? result.bytes : [],
    a = useJob(d, "hash"),
    b = useJob(other, "hash");
  const max =
    other && BigInt(other.size) > BigInt(d.size)
      ? BigInt(other.size)
      : BigInt(d.size);
  useEffect(() => {
    let live = true;
    const token = request.current;
    if (otherId && otherSize)
      void Promise.all(
        [
          { id: d.id, size: d.size },
          { id: otherId, size: otherSize },
        ].map((f) => {
          const n = BigInt(f.size);
          return n > base
            ? cache.range(f.id, base, base + 160n > n ? n : base + 160n, n)
            : new Uint8Array();
        }),
      )
        .then((v) => {
          if (live) load({ key, bytes: v });
        })
        .catch((e) => {
          if (live) error(e);
        });
    else load(undefined);
    return () => {
      live = false;
      token.serial++;
    };
  }, [d.id, d.size, otherId, otherSize, base, key]);
  function jump(r: Row) {
    request.current.serial++;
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
      if (
        !hit ||
        token.serial !== current ||
        jobs.getState().items[d.id + "diff"]?.id !== job.id
      )
        return;
      setSkip(Math.floor(hit[0] / 256) * 256);
      jump({ offset: hit[1] });
    } catch (e) {
      if (
        token.serial === current &&
        jobs.getState().items[d.id + "diff"]?.id === job.id
      )
        error(e);
    }
  }
  return (
    <div className="pane">
      <div className="tools bar">
        <select
          aria-label={t("compareWith")}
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
            <option key={f.id} value={f.id} disabled={f.stale}>
              {f.name}
            </option>
          ))}
        </select>
        <button onClick={() => void open(true)}>{t("open")}</button>
        <button
          className="primary"
          disabled={!other}
          onClick={() => {
            request.current.serial++;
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
      {partner?.stale && <p className="danger">{t("changedFile")}</p>}
      <Progress job={job} />
      {other && (
        <>
          <div
            className="compare"
            aria-busy={!pair.length}
            onWheel={(e) => {
              if (!e.deltaY || e.ctrlKey || e.shiftKey) return;
              const el = e.currentTarget;
              if (e.deltaY < 0) {
                if (el.scrollTop <= 0 && base > 0n)
                  move(base < 24n ? 0n : base - 24n);
              } else if (
                el.scrollTop + el.clientHeight >=
                el.scrollHeight - 1
              ) {
                const last = max > 160n ? ((max - 160n + 7n) / 8n) * 8n : 0n;
                if (base < last) move(base + 24n > last ? last : base + 24n);
              }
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
