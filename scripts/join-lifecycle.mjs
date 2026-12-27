import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { aggregate, stats } from "./summarize-memory.mjs";

const counters = [
  "tabs",
  "jobs",
  "positions",
  "cache",
  "notes",
  "canvases",
  "inspectors",
  "hex",
  "dom",
  "Nodes",
  "JSEventListeners",
  "Documents",
  "JSHeapUsedSize",
  "JSHeapTotalSize",
  "backingStorageSize",
  "embedderHeapUsedSize",
];
const metrics = [
  "privateBytes",
  "workingSetBytes",
  "rustPrivate",
  "rendererPrivate",
  "gpuPrivate",
  "browserPrivate",
  "otherPrivate",
  "processes",
  "threads",
  "handles",
  "cpuNormalizedPercent",
];
const describe = (rows, keys) =>
  Object.fromEntries(keys.map((k) => [k, stats(rows.map((r) => r[k]))]));

// The driver and the sampler start on independent clocks. Join by UTC only.
// Keep the distance and overlapping samples instead of interpolating brief views.
export function joinSnapshots(events, tree, tolerance) {
  if (
    !tree.length ||
    !events.length ||
    !Number.isFinite(tolerance) ||
    tolerance < 0
  )
    throw Error("No usable sample range");
  const occurrences = new Map();
  const usage = new Map();
  const matched = events.map((event, i) => {
    if (
      !/^M0[3-7]-[a-z0-9-]+$/.test(event.stage) ||
      !Number.isSafeInteger(event.time) ||
      (i && event.time < events[i - 1].time)
    )
      throw Error("Unexpected lifecycle marker");
    const hit = tree.reduce((a, b) =>
      Math.abs(b.time - event.time) < Math.abs(a.time - event.time) ? b : a,
    );
    const distance = hit.time - event.time;
    const found = Math.abs(distance) <= tolerance;
    const visit = (occurrences.get(event.stage) ?? 0) + 1;
    occurrences.set(event.stage, visit);
    if (found) usage.set(hit.sample, (usage.get(hit.sample) ?? 0) + 1);
    return {
      stage: event.stage,
      visit,
      time: event.time,
      utc: new Date(event.time).toISOString(),
      sample: found ? hit.sample : null,
      deltaMs: found ? distance : null,
      ...Object.fromEntries(
        counters.map((k) => [k, Number.isFinite(event[k]) ? event[k] : null]),
      ),
      ...Object.fromEntries(metrics.map((k) => [k, found ? hit[k] : null])),
    };
  });
  return matched.map((m) => ({ ...m, sharedTick: usage.get(m.sample) > 1 }));
}

function summarizeWindow(all, from, to, processors) {
  const rows = all.filter((r) => r.time >= from && r.time < to);
  const pairs = rows.filter(
    (r) =>
      r.intervalMs > 0 && !r.processSetChanged && r.time - r.intervalMs >= from,
  );
  const duration = pairs.reduce((n, r) => n + r.intervalMs, 0);
  return {
    from,
    to,
    samples: rows.length,
    ...describe(rows, metrics),
    cpuWeighted: duration
      ? (100 * pairs.reduce((n, r) => n + r.cpuDeltaMs, 0)) /
        (duration * processors)
      : null,
  };
}

export function summarizeLifecycle(meta, csv, events, result) {
  if (meta.mode !== "Active" || meta.launched || result.errors !== 0)
    throw Error("Expected an active, completed lifecycle run");
  const { tree } = aggregate(meta, csv);
  for (const r of tree) {
    r.time = Date.parse(r.utc);
    for (const role of ["rust", "renderer", "browser", "gpu", "other"])
      r[role + "Private"] = 0;
  }
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [index, , , , , , role, bytes] = line.split(",");
    const group = ["rust", "renderer", "browser", "gpu"].includes(role)
      ? role
      : "other";
    tree[+index][group + "Private"] += Number(bytes);
  }
  const markers = joinSnapshots(events, tree, meta.intervalMs);
  const start = markers.find((m) => m.stage === "M05-closed")?.time;
  const end = markers.find((m) => m.stage === "M07-end")?.time;
  if (
    !start ||
    !end ||
    start >= end ||
    !markers.some((m) => m.stage === "M07-rest")
  )
    throw Error("Missing lifecycle boundaries");
  const windows = [];
  for (let i = 0; i < 3; i++)
    windows.push(
      summarizeWindow(
        tree,
        start + ((end - start) * i) / 3,
        start + ((end - start) * (i + 1)) / 3,
        meta.logicalProcessors,
      ),
    );
  const checkpoints = markers.filter((m) => m.stage.startsWith("M06-"));
  if (!checkpoints.length) throw Error("No cycle samples");
  for (const window of windows) {
    window.postClose = describe(
      checkpoints.filter((m) => m.time >= window.from && m.time < window.to),
      counters,
    );
  }
  const summary = {
    cycles: result.cycles,
    activeSeconds: result.activeSeconds,
    errors: result.errors,
    markerCount: markers.length,
    unmatched: markers.filter((m) => m.sample === null).length,
    shared: markers.filter((m) => m.sharedTick).length,
    distanceMs: stats(
      markers.filter((m) => m.sample !== null).map((m) => Math.abs(m.deltaMs)),
    ),
    intervalMs: meta.intervalMs,
    webviewVersions: meta.webviewVersions,
    longRun: summarizeWindow(tree, start, end, meta.logicalProcessors),
    thirds: windows,
    postClose: describe(checkpoints, counters),
  };
  return { summary, markers };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const root = resolve(process.argv[2]);
  const load = async (name) =>
    JSON.parse(await readFile(resolve(root, name), "utf8"));
  const { summary, markers } = summarizeLifecycle(
    await load("tree/run.json"),
    await readFile(resolve(root, "tree/processes.csv"), "utf8"),
    await load("samples.json"),
    await load("result.json"),
  );
  const keys = Object.keys(markers[0]);
  await writeFile(
    resolve(root, "timeline.csv"),
    [
      keys.join(","),
      ...markers.map((m) => keys.map((k) => m[k]).join(",")),
    ].join("\n") + "\n",
  );
  await writeFile(
    resolve(root, "timeline.json"),
    JSON.stringify({ summary, markers }, null, 2) + "\n",
  );
  console.info(
    JSON.stringify({
      cycles: summary.cycles,
      samples: summary.longRun.samples,
      unmatched: summary.unmatched,
      shared: summary.shared,
      duration: summary.activeSeconds,
      distanceMs: summary.distanceMs,
    }),
  );
}
