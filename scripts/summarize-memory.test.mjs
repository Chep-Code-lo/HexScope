import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregate, stats } from "./summarize-memory.mjs";
import { joinSnapshots, summarizeLifecycle } from "./join-lifecycle.mjs";

test("joins event time in UTC, preserves repeated views and flags missing or shared ticks", () => {
  const tree = [
    { time: 1000, sample: 0, privateBytes: 100 },
    { time: 2000, sample: 1, privateBytes: 200 },
  ];
  const events = [
    { stage: "M05-home", time: 1020 },
    {
      stage: "M05-hex",
      time: 1200,
      backingStorageSize: 0,
      embedderHeapUsedSize: 8172,
    },
    { stage: "M05-home", time: 1750 },
    { stage: "M05-closed", time: 3090 },
  ];
  const rows = joinSnapshots(events, tree, 1000);
  assert.equal(rows[0].sharedTick, true);
  assert.equal(rows[1].deltaMs, -200);
  assert.equal(rows[0].backingStorageSize, null);
  assert.equal(rows[1].backingStorageSize, 0);
  assert.equal(rows[1].embedderHeapUsedSize, 8172);
  assert.equal(rows[2].deltaMs, 250);
  assert.equal(rows[2].visit, 2);
  assert.equal(rows[2].privateBytes, 200);
  assert.equal(rows[3].privateBytes, null);
  assert.equal(rows[3].sharedTick, false);
  assert.throws(() => joinSnapshots(events.reverse(), tree, 1000), /marker/);
});

const header =
  "sample,utc,elapsedMs,mode,pid,ppid,role,privateBytes,workingSetBytes,peakWorkingSetBytes,cpuTimeMs,threads,handles,startUtc";
const stamp = (ms) =>
  new Date(Date.UTC(2026, 11, 27, 0, 0, 0, ms)).toISOString();
function row(sample, elapsed, id, cpu, start = 0) {
  return [
    sample,
    stamp(elapsed),
    elapsed,
    "Idle",
    id,
    id === 100 ? 9 : 100,
    id === 100 ? "rust" : "renderer",
    5,
    8,
    17,
    cpu,
    3,
    12,
    stamp(start),
  ].join(",");
}
const run = {
  schema: 1,
  rootPid: 100,
  launched: true,
  intervalMs: 1000,
  mode: "Idle",
  samples: 4,
  logicalProcessors: 8,
};

test("partitions a lifecycle by UTC and aggregates all renderer PIDs in each tick", () => {
  const csv = [header];
  for (let i = 0; i < 4; i++)
    for (const pid of [100, 101, 102])
      csv.push(row(i, 1000 * i, pid, i * 20).replace(",Idle,", ",Active,"));
  const events = ["M05-closed", "M06-25", "M07-end", "M07-rest"].map(
    (stage, i) => ({
      stage,
      time: Date.parse(stamp([0, 1000, 2800, 3000][i])),
      tabs: 0,
      jobs: 0,
    }),
  );
  const { summary, markers } = summarizeLifecycle(
    { ...run, mode: "Active", launched: false },
    csv.join("\n"),
    events,
    { cycles: 25, errors: 0, activeSeconds: 2.8 },
  );
  assert.equal(summary.longRun.samples, 3);
  assert.equal(summary.longRun.privateBytes.median, 15);
  assert.equal(summary.longRun.rendererPrivate.median, 10);
  assert.equal(summary.longRun.cpuWeighted, 0.75);
  assert.equal(summary.postClose.jobs.max, 0);
  assert.deepEqual(summary.postClose.backingStorageSize, { n: 0 });
  assert.deepEqual(
    summary.thirds.map((w) => w.postClose.jobs.n),
    [0, 1, 0],
  );
  assert.deepEqual(
    summary.thirds.map((w) => w.samples),
    [1, 1, 1],
  );
  assert.equal(markers[3].sharedTick, true);
});

test("median and nearest rank P95 only when there are at least 20 finite observations", () => {
  assert.deepEqual(stats([4, 1, null, 9, 2]), {
    n: 4,
    min: 1,
    median: 3,
    max: 9,
    p95: null,
  });
  assert.equal(stats(Array.from({ length: 20 }, (_, i) => 20 - i)).p95, 19);
});

test("preserves PID identity across restarts, ignores missing deltas and weights stable time", () => {
  const csv = [
    header,
    row(0, 0, 100, 1),
    row(0, 0, 101, 4),
    row(1, 1000, 100, 21),
    row(1, 1000, 101, 64),
    row(2, 2000, 100, 41),
    row(2, 2000, 101, 1, 1500),
    row(3, 4000, 100, 61),
    row(3, 4000, 101, 61, 1500),
  ].join("\r\n");
  const { tree, summary } = aggregate(run, csv);
  assert.equal(summary.processes.length, 3);
  assert.equal(tree[0].cpuNormalizedPercent, null);
  assert.equal(tree[1].cpuNormalizedPercent, 1);
  assert.equal(tree[2].processSetChanged, true);
  assert.equal(tree[2].cpuDeltaMs, 20);
  assert.equal(summary.tree.stableIntervalMs, 3000);
  assert.equal(summary.tree.weightedCpuNormalizedPercent, 2 / 3);
  assert.equal(summary.tree.privateBytes.max, 10);
  assert.equal(summary.tree.workingSetBytes.max, 16);
  assert.equal(summary.checkpoints["1"].offsetMs, 0);
  assert.equal(summary.checkpoints["5"], undefined);
  assert.equal(summary.settled.weightedCpuNormalizedPercent, null);
});

test("rejects invalid or incomplete samples", () => {
  assert.throws(
    () =>
      aggregate(run, [header, row(0, 0, 100, 1), row(0, 0, 100, 1)].join("\n")),
    /Inconsistent/,
  );
  assert.throws(
    () => aggregate(run, [header, row(0, 0, 101, 1)].join("\n")),
    /Missing HexScope/,
  );
  assert.throws(
    () => aggregate(run, [header, row(0, 0, 100, 1)].join("\n")),
    /Incomplete/,
  );
  assert.throws(
    () =>
      aggregate(
        run,
        [header, row(0, 0, 100, 2), row(1, 100, 100, 1)].join("\n"),
      ),
    /Decreasing/,
  );
});
