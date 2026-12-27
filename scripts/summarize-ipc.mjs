// No subtraction of JS and Rust timestamps. The residual only compares durations.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import assert from "node:assert/strict";
function stats(values) {
  const a = values.filter(Number.isFinite).sort((a, b) => a - b),
    n = a.length;
  if (!n) return null;
  const rank = (q, min) => (n < min ? null : a[Math.ceil(q * n) - 1]);
  return {
    n,
    mean: a.reduce((s, v) => s + v, 0) / n,
    median: (a[(n - 1) >> 1] + a[n >> 1]) / 2,
    p90: rank(0.9, 10),
    p95: rank(0.95, 20),
    p99: rank(0.99, 100),
    max: a[n - 1],
  };
}
for (const label of process.argv.slice(2)) {
  if (!/^[\w-]+$/.test(label)) throw Error("Invalid label");
  const root = resolve(".local/phase2", label);
  const { records, events, commits, tasks, errors } = JSON.parse(
    await readFile(resolve(root, "traces.json"), "utf8"),
  );
  const rust = new Map(events.map((e) => [e.seq, e]));
  assert.equal(rust.size, events.length);
  const groups = {};
  for (const r of records) {
    if (["warm", "prepare", "end"].includes(r.group) || !Number.isFinite(r.end))
      continue;
    const event = rust.get(r.seq);
    if (event) assert.equal(event.cmd, r.cmd);
    const key = [
      r.group,
      r.cmd,
      r.write ? "write" : r.ui ? "ui" : "probe",
    ].join(".");
    const x = {
      elapsed: r.end - r.begin,
      bytes: r.bytes,
      schedule: r.begin - r.interaction,
      debounce: r.begin - r.scheduled,
      update: r.state - r.end,
      commit: r.commit - r.state,
      paint: r.visible - r.commit,
      user: r.visible - r.interaction,
      stale: r.stale,
      error: r.error,
      cancelled: r.cancelled || r.status === "Cancelled",
      paired: !!event,
      long: tasks.some(
        ([start, length]) => start < r.end && start + length > r.begin,
      ),
      render: commits
        .filter((c) => c.start < r.end && c.commit > r.begin)
        .reduce((a, c) => a + c.actual, 0),
    };
    if (event) {
      for (const [name, value] of Object.entries(event))
        if (name.endsWith("Us")) x[name.slice(0, -2)] = value / 1000;
      x.queries = event.sqlQueries;
      x.residual = x.elapsed - x.total;
    }
    (groups[key] ??= []).push(x);
  }
  const summary = {};
  for (const [k, arr] of Object.entries(groups)) {
    const flags = ["paired", "stale", "cancelled", "error", "long"];
    const data = {};
    for (const key of flags) data[key] = arr.filter((r) => r[key]).length;
    for (const key of Object.keys(arr[0]))
      if (!flags.includes(key)) {
        const metric = stats(arr.map((x) => x[key]));
        if (metric) data[key] = metric;
      }
    for (const [part, tag] of [
      [true, "duringTask"],
      [false, "apartFromTask"],
    ])
      data[tag] = stats(
        arr.filter((r) => r.long === part).map((r) => r.elapsed),
      );
    summary[k] = data;
  }
  const render = {};
  for (const g of new Set(commits.map((c) => c.group))) {
    const items = commits.filter((c) => c.group === g);
    render[g] = stats(items.map((c) => c.actual));
  }
  await writeFile(
    resolve(root, "summary.json"),
    JSON.stringify(
      { summary, render, errors, longTasks: stats(tasks.map((t) => t[1])) },
      null,
      2,
    ) + "\n",
  );
  console.table(
    Object.entries(summary)
      .filter(([k]) => /inspect|notes|boot|list_recent|poll|IPC01.read/.test(k))
      .map(([k, r]) => ({
        k,
        n: r.elapsed.n,
        paired: r.paired,
        p50: r.elapsed.median.toFixed(2),
        p95: r.elapsed.p95?.toFixed(2),
        native95: r.total?.p95?.toFixed(3),
        lock95: r.lockWait?.p95?.toFixed(3),
        long: r.long,
        err: r.error,
        stale: r.stale,
      })),
  );
  assert.deepEqual(errors, []);
}
