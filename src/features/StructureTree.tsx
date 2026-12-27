import { useDeferredValue, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight, Copy, CornerDownRight } from "lucide-react";
import { useT } from "../lib/i18n";
import { copy, select, go, type Tab } from "../stores/state";
import type { Row } from "../lib/types";
import { hex } from "../lib/ipc";
import { rowRange } from "../lib/rowRange";
type Node = { name: string; row?: Row; count?: number };
export function StructureTree({
  d,
  rows,
  view,
  onRow,
}: {
  d: Tab;
  rows: Row[];
  view: string;
  onRow: (r: Row) => void;
}) {
  const t = useT(),
    [expanded, set] = useState<Set<string>>(new Set()),
    [query, filter] = useState(""),
    needle = useDeferredValue(query.toLowerCase()),
    [selected, pick] = useState<Row>(),
    parent = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const groups = new Map<string, Row[]>();
    for (const row of rows) {
      if (
        needle &&
        !Object.values(row).some((v) =>
          String(v).toLowerCase().includes(needle),
        )
      )
        continue;
      const key = String(
        row.group ||
          row.library ||
          (view === "resources" ? String(row.name).split(" / ")[0] : d.name),
      );
      const list = groups.get(key) ?? [];
      list.push(row);
      groups.set(key, list);
    }
    return groups;
  }, [rows, needle, d.name, view]);
  const nodes = useMemo(() => {
    const nodes: Node[] = [];
    for (const [key, list] of groups) {
      nodes.push({ name: key, count: list.length });
      if (expanded.has(key) || needle)
        for (const row of list)
          nodes.push({
            name: String(
              row.field ?? row.name ?? row.symbol ?? "#" + row.ordinal,
            ),
            row,
          });
    }
    return nodes;
  }, [groups, expanded, needle]);
  const vr = useVirtualizer({
    count: nodes.length,
    getScrollElement: () => parent.current,
    estimateSize: () => 30,
    overscan: 6,
  });
  function choose(n: Node) {
    const r = n.row;
    if (!r) {
      const next = new Set(expanded);
      if (!next.delete(n.name)) next.add(n.name);
      set(next);
      return;
    }
    pick(r);
    onRow(r);
    const range = rowRange(r, d.size);
    if (range) select(d.id, range.start, range.end);
  }
  function jump(row: Row) {
    const range = rowRange(row, d.size);
    if (!range) return;
    select(d.id, range.start, range.end);
    go("hex");
  }
  return (
    <div className="pane">
      <div className="tools bar">
        <input
          data-search
          aria-label={t("find")}
          placeholder={t("find")}
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {selected && (
          <button onClick={() => copy(JSON.stringify(selected))}>
            <Copy />
            {t("copyRow")}
          </button>
        )}
        {selected && rowRange(selected, d.size) && (
          <button onClick={() => jump(selected)}>
            <CornerDownRight />
            {t("hex")}
          </button>
        )}
      </div>
      <div className="scroll" ref={parent} role="tree">
        {!nodes.length && <div className="nothing">{t("noData")}</div>}
        <div style={{ position: "relative", height: vr.getTotalSize() }}>
          {vr.getVirtualItems().map((item) => {
            const n = nodes[item.index],
              r = n.row,
              open = !!needle || expanded.has(n.name);
            return (
              <button
                role="treeitem"
                aria-selected={r ? selected === r : undefined}
                aria-level={r ? 2 : 1}
                aria-expanded={r ? undefined : open}
                key={item.index}
                className={
                  "treeitem " +
                  (r ? "child " : "") +
                  (r && selected === r ? "on" : "")
                }
                style={{ top: item.start }}
                onClick={() => choose(n)}
                onDoubleClick={() => {
                  if (r) jump(r);
                }}
              >
                {!r && (open ? <ChevronDown /> : <ChevronRight />)}
                <span>{n.name}</span>
                {r?.offset != null && <small>0x{hex(String(r.offset))}</small>}
                <code>{r ? (r.value ?? r.target ?? r.size) : n.count}</code>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
