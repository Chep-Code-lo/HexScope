import { memo, useState, useMemo } from "react";
import { ArrowRight, Bookmark, Play } from "lucide-react";
import { useT } from "../lib/i18n";
import { error, layout, prefs, run, ui, type Tab } from "../stores/state";
import {
  useJob,
  Table,
  Progress,
  Export,
  Paginator,
  usePosition,
} from "../components/Data";
import { Hex } from "./hex/Hex";
import { drag } from "../components/Shell";
import { Lessons } from "./learning";
import type { Row } from "../lib/types";
import { hex } from "../lib/ipc";
export function Strings({ d }: { d: Tab }) {
  const t = useT(),
    [skip, setSkip] = useState(0),
    { job, page } = useJob(d, "strings", skip, 256),
    [opts, set] = useState({
      encoding: "ASCII",
      min: 4,
      max: 256,
      text: "",
      case: false,
    });
  return (
    <div className="pane">
      <form
        className="bar tools"
        onSubmit={(e) => {
          e.preventDefault();
          setSkip(0);
          void run(d.id, "strings", opts);
        }}
      >
        <select
          aria-label={t("encoding")}
          value={opts.encoding}
          onChange={(e) => set({ ...opts, encoding: e.target.value })}
        >
          {["ASCII", "UTF-8", "UTF-16 LE", "UTF-16 BE"].map((e) => (
            <option key={e}>{e}</option>
          ))}
        </select>
        {(["min", "max"] as const).map((k) => (
          <label key={k}>
            {t(k === "min" ? "minimum" : "maximum")}{" "}
            <input
              type="number"
              min={1}
              max={4096}
              required
              value={opts[k]}
              onChange={(e) => set({ ...opts, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
        <input
          data-search
          aria-label={t("find")}
          placeholder={t("find")}
          maxLength={512}
          value={opts.text}
          onChange={(e) => set({ ...opts, text: e.target.value })}
        />
        <label>
          <input
            type="checkbox"
            checked={opts.case}
            onChange={(e) => set({ ...opts, case: e.target.checked })}
          />{" "}
          {t("case")}
        </label>
        <button className="primary">
          <Play />
          {t("run")}
        </button>
      </form>
      <Progress job={job} />
      <Table
        rows={page?.rows ?? []}
        d={d}
        hideSearch
        tools={page && <Export d={d} table="strings" txt />}
      />
      <Paginator skip={skip} page={page} set={setSkip} />
    </div>
  );
}
const architectures = ["I386", "X86_64", "Arm", "Thumb", "Aarch64"];
const assemblyColumns = [
  "bookmark",
  "address",
  "offset",
  "bytes",
  "mnemonic",
  "operands",
  "comment",
];
const Assembly = memo(function Assembly({ d }: { d: Tab }) {
  const t = useT(),
    s = d.structure,
    { at } = usePosition(d),
    { page, job } = useJob(d, "asm"),
    [manual, set] = useState(""),
    [preferredSyntax, syntaxSet] = useState(""),
    [row, pick] = useState<Row>(),
    learn = prefs((s) => s.learn);
  const arch =
      manual ||
      String(
        page?.summary.arch ??
          (s && architectures.includes(s.arch) ? s.arch : ""),
      ),
    syntax = preferredSyntax || String(page?.summary.syntax ?? "Intel");
  const boundaries = useMemo(
    () => new Set(page?.rows.map((r) => String(r.offset))),
    [page],
  );
  const rows = useMemo(() => {
    if (!page) return [];
    const comments = new Map<string, string>();
    for (const note of d.notes ?? []) {
      if (!comments.has(note.offset)) comments.set(note.offset, note.body);
    }
    return page.rows.map((r) => {
      const note = comments.get(String(r.offset));
      return {
        ...r,
        comment: note ?? "",
        bookmark: note !== undefined ? "◆" : "",
      };
    });
  }, [page, d.notes]);
  function decode(start: bigint, style = syntax, cpu = arch) {
    try {
      const sections = s?.sections.filter(
        (r) =>
          r.offset != null &&
          BigInt(String(r.offset)) <= start &&
          BigInt(String(r.offset)) + BigInt(String(r.size)) > start,
      );
      const candidate = sections?.length === 1 ? sections[0] : null;
      // Raw PE alignment slack does not have a reliable virtual address.
      const length = candidate ? BigInt(String(candidate.size)) : 0n;
      const virtual = candidate ? BigInt(String(candidate.virtualSize)) : 0n;
      const span =
        s?.format.startsWith("PE") && virtual < length ? virtual : length;
      const virtualEnd = candidate
        ? BigInt(String(candidate.offset)) + span
        : 0n;
      const mapped = start < virtualEnd ? candidate : null;
      let end = mapped ? virtualEnd : BigInt(d.size);
      for (const section of s?.sections ?? []) {
        if (section.offset == null) continue;
        const off = BigInt(String(section.offset));
        if (off > start && off < end) end = off;
      }
      const address = mapped
        ? String(
            BigInt(String(mapped.address)) +
              start -
              BigInt(String(mapped.offset)),
          )
        : undefined;
      pick(undefined);
      void run(d.id, "asm", {
        arch: cpu,
        syntax: style,
        start: String(start),
        address,
        end: String(end),
        learn,
        big: s?.endian === "Big",
      });
    } catch (e) {
      error(e);
    }
  }
  return (
    <div className="pane">
      <div className="tools bar">
        <select
          aria-label={t("Architecture")}
          value={manual || arch}
          onChange={(e) => {
            set(e.target.value);
            if (page)
              decode(
                BigInt(String(page.summary.start)),
                syntax,
                e.target.value,
              );
          }}
        >
          {!arch && <option value="">{t("unknown")}</option>}
          {architectures.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        {["I386", "X86_64"].includes(arch) && (
          <select
            aria-label={t("syntax")}
            value={syntax}
            onChange={(e) => {
              syntaxSet(e.target.value);
              if (page)
                decode(BigInt(String(page.summary.start)), e.target.value);
            }}
          >
            <option>Intel</option>
            <option>AT&amp;T</option>
          </select>
        )}
        <button
          className="primary"
          disabled={!arch || !Number(d.size)}
          title={"0x" + hex(at)}
          onClick={() => decode(at)}
        >
          <Play />
          {t("decode")}
        </button>
        {page?.summary.next && (
          <button onClick={() => decode(BigInt(String(page.summary.next)))}>
            {t("next")}
            <ArrowRight />
          </button>
        )}
        <button
          className="icon"
          title={t("newMark")}
          disabled={!Number(d.size)}
          onClick={() => ui.setState({ dialog: "note" })}
        >
          <Bookmark />
        </button>
      </div>
      <small className="warn">
        {t("linear")} {page && !page.summary.mapped && " · " + t("rawAddress")}
      </small>
      <Progress job={job} />
      {page && rows.length > 0 && !boundaries.has(String(at)) && (
        <small className="warn">{t("unknownRange")}</small>
      )}
      <Table
        rows={rows}
        d={d}
        columns={assemblyColumns}
        onRow={pick}
        tools={page && <Export d={d} table="asm" />}
      />
      {row && learn && page && String(row.offset) === String(at) && (
        <Lessons row={row} arch={arch} syntax={syntax} />
      )}
    </div>
  );
});
export function Editors({ d, view }: { d: Tab; view: string }) {
  const split = layout((s) => s.split),
    ratio = layout((s) => s.ratio),
    vertical = split === "vertical";
  if (split === "none")
    return view === "hex" ? <Hex d={d} /> : <Assembly d={d} />;
  return (
    <div className={"split " + split}>
      <div className="pane" style={{ flexBasis: ratio + "%", flexGrow: 0 }}>
        <Hex d={d} />
      </div>
      <div
        className="divider"
        onPointerDown={(e) => {
          const rect = e.currentTarget.parentElement!.getBoundingClientRect();
          drag(e, (x, y) =>
            layout.setState({
              ratio: Math.min(
                82,
                Math.max(
                  18,
                  ratio + 100 * (vertical ? x / rect.width : y / rect.height),
                ),
              ),
            }),
          );
        }}
      />
      <Assembly d={d} />
    </div>
  );
}
