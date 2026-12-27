import { memo, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut } from "lucide-react";
import { useT } from "../lib/i18n";
import { go, run, select, type Tab } from "../stores/state";
import { Export, Progress, useJob, usePosition } from "../components/Data";
import { hex, parseOffset } from "../lib/ipc";
import type { Page } from "../lib/types";
const Histogram = memo(function Histogram({ values }: { values?: number[] }) {
  const peak = values ? Math.max(1, ...values) : 1;
  return (
    <div className="hist">
      {values?.map((n, i) => (
        <div
          key={i}
          title={hex(i, 2) + " · " + n}
          style={{ height: (n / peak) * 100 + "%" }}
        />
      ))}
    </div>
  );
});
function Plot({ d, page }: { d: Tab; page: Page }) {
  const ref = useRef<HTMLCanvasElement>(null),
    [hover, set] = useState(-1),
    anchor = useRef(-1),
    t = useT();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = -1,
      height = -1,
      ratio = 0;
    const draw = () => {
      const scale = window.devicePixelRatio,
        w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h || (width === w && height === h && ratio === scale)) return;
      width = w;
      height = h;
      ratio = scale;
      el.width = w * scale;
      el.height = h * scale;
      const ctx = el.getContext("2d");
      if (!ctx) return;
      ctx.scale(scale, scale);
      const style = getComputedStyle(document.documentElement);
      const token = (k: string) => style.getPropertyValue("--" + k).trim();
      const teal = token("teal"),
        blue = token("blue"),
        purple = token("purple");
      ctx.strokeStyle = token("border");
      ctx.font = "11px monospace";
      ctx.fillStyle = token("sub");
      for (let a = 0; a <= 8; a += 2) {
        const y = 12 + ((8 - a) * (h - 58)) / 8;
        ctx.fillText(String(a), 4, y + 4);
        ctx.beginPath();
        ctx.moveTo(22, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      const step = (w - 24) / page.rows.length;
      ctx.beginPath();
      page.rows.forEach((r, i) => {
        const v = Number(r.value),
          x = 24 + step * i,
          y = 12 + ((8 - v) * (h - 58)) / 8;
        if (i === 0) ctx.moveTo(x, y);
        ctx.lineTo(x + step / 2, y);
        if (i === page.rows.length - 1) ctx.lineTo(w, y);
        ctx.fillStyle = v < 3 ? teal : v < 6 ? blue : purple;
        ctx.globalAlpha = 0.4 + v * 0.075;
        ctx.fillRect(x, h - 28, step + 1, 22);
        ctx.globalAlpha = 1;
      });
      ctx.strokeStyle = blue;
      ctx.lineWidth = 1.75;
      ctx.stroke();
    };
    const ob = new ResizeObserver(draw);
    ob.observe(el);
    draw();
    return () => ob.disconnect();
  }, [page]);
  function index(x: number) {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(
      0,
      Math.min(
        page.rows.length - 1,
        Math.floor(
          ((x - r.left - 24) / Math.max(1, r.width - 24)) * page.rows.length,
        ),
      ),
    );
  }
  const r = page.rows[hover];
  return (
    <>
      <canvas
        ref={ref}
        className="plot"
        aria-label={t("entropy")}
        onPointerMove={(e) => set(index(e.clientX))}
        onPointerLeave={() => set(-1)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          anchor.current = index(e.clientX);
        }}
        onPointerCancel={() => {
          anchor.current = -1;
        }}
        onPointerUp={(e) => {
          const start = anchor.current;
          anchor.current = -1;
          if (start < 0 || start >= page.rows.length) return;
          const end = index(e.clientX);
          select(
            d.id,
            BigInt(String(page.rows[Math.min(end, start)].offset)),
            BigInt(String(page.rows[Math.max(end, start)].end)) - 1n,
          );
        }}
        onDoubleClick={() => go("hex")}
      />
      <div className="tools">
        <small>
          {r
            ? `0x${hex(String(r.offset))} – 0x${hex(BigInt(String(r.end)) - 1n)} · ${Number(r.value).toFixed(5)} bits/B`
            : t("range") +
              " · " +
              page.summary.Start +
              " – " +
              page.summary.End}
        </small>
      </div>
      <h3>{t("chart")}</h3>
      <Histogram values={page.histogram} />
    </>
  );
}
export function Charts({ d, map }: { d: Tab; map: boolean }) {
  const t = useT(),
    { at, end } = usePosition(d),
    size = BigInt(d.size),
    [block, set] = useState(4096),
    [from, setFrom] = useState("0"),
    [to, setTo] = useState(d.size),
    sections =
      d.structure?.regions ??
      d.structure?.sections.filter((s) => s.offset != null) ??
      [],
    structural = map && sections.length > 0,
    { job, page } = useJob(structural ? undefined : d, "entropy");
  const a = parseOffset(from, size),
    b = parseOffset(to, size + 1n),
    valid = a !== null && b !== null && a < b;
  function apply(x: bigint, y: bigint) {
    setFrom(String(x));
    setTo(String(y));
    if (!map || !sections.length)
      void run(d.id, "entropy", { start: String(x), end: String(y), block });
  }
  function zoom(k: number) {
    if (!valid) return;
    const span = b - a,
      center = at >= a && at < b ? at : (a + b) / 2n;
    let n = k === 1 ? span / 2n : k === -1 ? span * 2n : span;
    n = n < 1n ? 1n : n > size ? size : n;
    let x = Math.abs(k) === 2 ? a + (BigInt(k) * span) / 4n : center - n / 2n;
    x = x < 0n ? 0n : x + n > size ? size - n : x;
    apply(x, x + n);
  }
  if (!size) return <div className="nothing">{t("empty")}</div>;
  return (
    <div className="scroll pad">
      <h2>{t(map ? "map" : "entropy")}</h2>
      <div className="tools bar">
        <input
          aria-label={t("start")}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        –
        <input
          aria-label={t("end")}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        {(!map || !sections.length) && (
          <select
            aria-label={t("block")}
            value={block}
            onChange={(e) => set(Number(e.target.value))}
          >
            {[256, 1024, 4096, 16384, 65536].map((v) => (
              <option value={v} key={v}>
                {v} B
              </option>
            ))}
          </select>
        )}
        <button
          disabled={!valid}
          className="primary"
          onClick={() => {
            if (valid) apply(a, b);
          }}
        >
          {t("run")}
        </button>
        <button
          title={t("range")}
          onClick={() => apply(at < end ? at : end, (at > end ? at : end) + 1n)}
        >
          {t("selected")}
        </button>
        <button title={t("prev")} onClick={() => zoom(-2)}>
          <ChevronLeft />
        </button>
        <button title={t("zoomOut")} onClick={() => zoom(-1)}>
          <ZoomOut />
        </button>
        <button title={t("zoomIn")} onClick={() => zoom(1)}>
          <ZoomIn />
        </button>
        <button title={t("next")} onClick={() => zoom(2)}>
          <ChevronRight />
        </button>
        <button onClick={() => go("hex")}>{t("hex")}</button>
      </div>
      {!valid && <p className="danger">{t("invalid")}</p>}
      {structural ? (
        valid && (
          <>
            <div className="map">
              {sections.map((r, i) => {
                const start = BigInt(String(r.offset)),
                  stop = start + BigInt(String(r.size));
                if (stop <= a || start >= b) return null;
                const ratio = (n: bigint) =>
                  Number((n * 100000n) / (b - a)) / 1000;
                return (
                  <button
                    key={i}
                    className={
                      "mapitem " +
                      r.kind +
                      " c" +
                      (i % 5) +
                      (start <= at && at < stop ? " active" : "")
                    }
                    title={
                      r.name + " · 0x" + hex(start) + " · " + r.size + " B"
                    }
                    style={{
                      left: ratio((start < a ? a : start) - a) + "%",
                      width:
                        ratio((stop > b ? b : stop) - (start < a ? a : start)) +
                        "%",
                    }}
                    onClick={() => select(d.id, start, stop - 1n)}
                    onDoubleClick={() => go("hex")}
                  >
                    {r.name}
                  </button>
                );
              })}
            </div>
            <div className="legend">
              {sections.map((r, i) => (
                <button
                  key={i}
                  className={String(r.kind) + " c" + (i % 5)}
                  onClick={() => select(d.id, BigInt(String(r.offset)))}
                >
                  {r.name} · {r.size} B
                </button>
              ))}
              <small>· {t("unclassified")}</small>
            </div>
            <p>{d.structure?.warnings.join(" · ")}</p>
          </>
        )
      ) : (
        <>
          <Progress job={job} />
          {page && page.rows.length > 0 ? (
            <>
              <div className="stats">
                {Object.entries(page.summary)
                  .slice(0, 5)
                  .map(([k, v]) => (
                    <span key={k}>
                      {t(k)}
                      <code>{typeof v === "number" ? v.toFixed(4) : v}</code>
                    </span>
                  ))}
              </div>
              <Plot page={page} d={d} />
              <Export d={d} table="entropy" />
            </>
          ) : (
            <div className="nothing">{t("noData")}</div>
          )}
        </>
      )}
    </div>
  );
}
