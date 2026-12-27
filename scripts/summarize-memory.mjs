// Rebuild derived, path-free data without reopening or querying a process.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function stats(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) return { n };
  return {
    n,
    min: sorted[0],
    median: (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2,
    max: sorted.at(-1),
    p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : null,
  };
}

const measures = [
  "privateBytes",
  "workingSetBytes",
  "peakWorkingSetBytes",
  "cpuTimeMs",
  "threads",
  "handles",
];
const groupStats = (rows, keys) =>
  Object.fromEntries(
    keys.map((key) => [key, stats(rows.map((row) => row[key]))]),
  );

export function aggregate(run, csv) {
  if (
    run.schema !== 1 ||
    !Number.isSafeInteger(run.logicalProcessors) ||
    run.logicalProcessors < 1
  )
    throw Error("Incompatible metadata");
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  if (
    header !==
    "sample,utc,elapsedMs,mode,pid,ppid,role,privateBytes,workingSetBytes,peakWorkingSetBytes,cpuTimeMs,threads,handles,startUtc"
  )
    throw Error("Unrecognized profiler header");
  const samples = new Map();
  const histories = new Map();
  // CSV contains ASCII data from a fixed schema. Never include a path or command line.
  for (const line of lines) {
    const [sample, utc, elapsedMs, mode, pid, ppid, role, ...values] =
      line.split(",");
    const startUtc = values.pop();
    if (
      !/^\d+$/.test(sample) ||
      !/^\d+$/.test(elapsedMs) ||
      !/^\d+$/.test(pid) ||
      !/^\d+$/.test(ppid) ||
      !/^[a-z-]+$/.test(role) ||
      !Number.isFinite(Date.parse(startUtc)) ||
      !Number.isFinite(Date.parse(utc)) ||
      mode !== run.mode ||
      values.length !== measures.length ||
      values.some((v) => !Number.isFinite(Number(v)))
    )
      throw Error("Invalid profiler sample");
    const id = pid + "/" + startUtc;
    const row = {
      id,
      sample: Number(sample),
      utc,
      elapsedMs: Number(elapsedMs),
      mode,
      pid: Number(pid),
      ppid: Number(ppid),
      role,
      startUtc,
      ...Object.fromEntries(measures.map((key, i) => [key, Number(values[i])])),
    };
    if (!samples.has(row.sample)) samples.set(row.sample, []);
    samples.get(row.sample).push(row);
    if (!histories.has(id)) histories.set(id, []);
    histories.get(id).push(row);
  }
  const tree = [];
  const checkpoints = {};
  let previous = new Map();
  const metrics = [
    "processes",
    "privateBytes",
    "workingSetBytes",
    "threads",
    "handles",
    "cpuNormalizedPercent",
  ];
  for (const rows of samples.values()) {
    const root = rows.find((r) => r.pid === run.rootPid);
    if (!root || root.role !== "rust") throw Error("Missing HexScope root");
    if (
      root.sample !== tree.length ||
      new Set(rows.map((r) => r.pid)).size !== rows.length ||
      rows.some((r) => r.utc !== root.utc || r.elapsedMs !== root.elapsedMs)
    )
      throw Error("Inconsistent process snapshot");
    const interval = tree.length
      ? root.elapsedMs - tree.at(-1).elapsedMs
      : null;
    if (interval !== null && interval <= 0)
      throw Error("Non-monotonic sample clock");
    const total = {
      sample: root.sample,
      utc: root.utc,
      elapsedMs: root.elapsedMs,
      rootAgeMs: Date.parse(root.utc) - Date.parse(root.startUtc),
      mode: root.mode,
      processes: rows.length,
      privateBytes: 0,
      workingSetBytes: 0,
      summedLifetimePeakWorkingSetBytes: 0,
      threads: 0,
      handles: 0,
      cpuTimeMs: 0,
      intervalMs: interval,
      cpuDeltaMs: interval === null ? null : 0,
      cpuNormalizedPercent: null,
      processSetChanged: false,
    };
    for (const row of rows) {
      const old = previous.get(row.id);
      const cpu = old && interval ? row.cpuTimeMs - old.cpuTimeMs : null;
      row.cpuNormalizedPercent =
        cpu === null ? null : (100 * cpu) / (interval * run.logicalProcessors);
      if (interval && !old) total.processSetChanged = true;
      if (cpu !== null) {
        if (cpu < 0) throw Error("Decreasing process CPU time");
        total.cpuDeltaMs += cpu;
      }
      for (const key of [
        "privateBytes",
        "workingSetBytes",
        "threads",
        "handles",
        "cpuTimeMs",
      ])
        total[key] += row[key];
      total.summedLifetimePeakWorkingSetBytes += row.peakWorkingSetBytes;
    }
    if (interval) {
      total.processSetChanged ||= previous.size !== rows.length;
      total.cpuNormalizedPercent =
        (100 * total.cpuDeltaMs) / (interval * run.logicalProcessors);
    }
    previous = new Map(rows.map((r) => [r.id, r]));
    tree.push(total);
  }
  if (tree.length !== run.samples || !tree.length)
    throw Error("Incomplete profiler output");
  const axis = run.launched ? "rootAgeMs" : "elapsedMs";
  for (const s of [1, 5, 10, 30, 60, 120, 300]) {
    const target = 1000 * s;
    if (target > tree.at(-1)[axis] + run.intervalMs / 2) continue;
    const near = tree.reduce((a, b) =>
      Math.abs(b[axis] - target) < Math.abs(a[axis] - target) ? b : a,
    );
    if (Math.abs(near[axis] - target) <= run.intervalMs)
      checkpoints[s] = { ...near, offsetMs: near[axis] - target };
  }
  function windowStats(rows) {
    const usable = rows.filter((r) => r.intervalMs && !r.processSetChanged);
    const duration = usable.reduce((sum, r) => sum + r.intervalMs, 0);
    return {
      ...groupStats(rows, metrics),
      stableIntervals: usable.length,
      stableIntervalMs: duration,
      weightedCpuNormalizedPercent: duration
        ? (100 * usable.reduce((sum, r) => sum + r.cpuDeltaMs, 0)) /
          (duration * run.logicalProcessors)
        : null,
    };
  }
  const processes = [...histories.values()].map((rows) => {
    const { pid, ppid, role, startUtc } = rows[0];
    const keys = [...measures, "cpuNormalizedPercent"];
    return {
      pid,
      ppid,
      role,
      startUtc,
      firstSample: rows[0].sample,
      lastSample: rows.at(-1).sample,
      ...groupStats(rows, keys),
      ...(run.mode === "Idle"
        ? {
            settled: groupStats(
              rows.filter((row) => tree[row.sample][axis] >= 30000),
              keys,
            ),
          }
        : {}),
    };
  });
  const summary = {
    ...run,
    firstUtc: tree[0].utc,
    lastUtc: tree.at(-1).utc,
    checkpointAxis: axis,
    checkpoints,
    tree: windowStats(tree),
    gapMs: stats(tree.map((r) => r.intervalMs)),
    ...(run.mode === "Idle"
      ? {
          settledFromSeconds: 30,
          settled: windowStats(tree.filter((r) => r[axis] >= 30000)),
        }
      : {}),
    processes,
  };
  return { summary, tree };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const directory = resolve(process.argv[2]);
  const run = JSON.parse(
    await readFile(resolve(directory, "run.json"), "utf8"),
  );
  const csv = await readFile(resolve(directory, "processes.csv"), "utf8");
  const { summary, tree } = aggregate(run, csv);
  const columns = Object.keys(tree[0]);
  await writeFile(
    resolve(directory, "tree.csv"),
    [
      columns.join(","),
      ...tree.map((row) => columns.map((k) => row[k]).join(",")),
    ].join("\n") + "\n",
  );
  await writeFile(
    resolve(directory, "summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
  );
  console.info(
    JSON.stringify({
      samples: tree.length,
      mode: run.mode,
      stopReason: run.stopReason,
      tree: summary.tree,
    }),
  );
}
