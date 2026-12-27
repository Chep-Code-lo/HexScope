// Summarize numeric observations only. Raw input lives in the ignored audit folder.
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve(".local/audit");
const [reference, candidate] = process.argv.slice(2);
if (
  ![reference, candidate].every(
    (name) => typeof name === "string" && /^[\w-]+$/.test(name),
  )
)
  throw Error("Usage: node scripts/audit-summary.mjs before after");

function summarize(samples) {
  if (!samples?.length) return null;
  assert.ok(samples.every((n) => Number.isFinite(n) && n >= 0));
  const sorted = [...samples].sort((a, b) => a - b),
    n = sorted.length;
  return {
    n,
    mean: samples.reduce((a, b) => a + b, 0) / n,
    median: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95: n >= 20 ? sorted[Math.ceil(n * 0.95) - 1] : null,
    min: sorted[0],
    max: sorted[n - 1],
  };
}

async function read(name) {
  const data = JSON.parse(
    await readFile(resolve(root, name + "-native.json"), "utf8"),
  );
  assert.deepEqual(data.errors, []);
  assert.ok(
    data.calls?.length,
    "A complete run with IPC instrumentation is required",
  );
  const commands = new Map();
  for (const [cmd, ms] of data.calls) {
    if (!commands.has(cmd)) commands.set(cmd, []);
    commands.get(cmd).push(ms);
  }
  const frames = Object.fromEntries(
    Object.entries(data.frames).map(([key, frame]) => {
      assert.equal(frame.runs.length, 3);
      for (const run of frame.runs) assert.equal(run.length, 90);
      return [
        key,
        {
          nodes: frame.nodes,
          ...summarize(frame.runs.flat()),
          runs: frame.runs.map(summarize),
        },
      ];
    }),
  );
  const { viewport, checkpoints, renders } = data;
  if (checkpoints.Esettled) {
    assert.deepEqual(data.cancel, Array(10).fill("Cancelled"));
    assert.equal(data.open.length, 100);
    for (const k of [
      "closed",
      "Asettled",
      "Bsettled",
      "Csettled",
      "Dsettled",
      "Esettled",
    ]) {
      for (const prop of ["tabs", "jobs", "pages", "positions"])
        assert.equal(checkpoints[k][prop], 0, k + " " + prop);
    }
  }
  return {
    name,
    viewport,
    frames,
    checkpoints,
    renders,
    open: summarize(data.open),
    ipc: summarize(data.ipc),
    requests: data.calls.length,
    calls: Object.fromEntries(
      [...commands].map(([key, samples]) => [key, summarize(samples)]),
    ),
  };
}

const before = await read(reference),
  after = await read(candidate);
assert.deepEqual(
  before.viewport,
  after.viewport,
  "Use the same viewport and device scale",
);
assert.deepEqual(
  Object.keys(before.checkpoints),
  Object.keys(after.checkpoints),
  "Different scenarios",
);
const rows = [];
function metric(name, a, b) {
  rows.push({
    metric: name,
    before: a.toFixed(2),
    after: b.toFixed(2),
    changePercent: a === 0 ? null : (((a - b) * 100) / a).toFixed(2),
  });
}
for (const key of Object.keys(before.frames)) {
  for (const stat of ["mean", "p95", "nodes"])
    metric(key + " " + stat, before.frames[key][stat], after.frames[key][stat]);
}
for (const k of ["median", "p95"]) {
  metric("64 KiB IPC " + k, before.ipc[k], after.ipc[k]);
  if (before.open && after.open)
    metric("Overview " + k, before.open[k], after.open[k]);
}
metric("requests", before.requests, after.requests);
console.table(rows);
await writeFile(
  resolve(root, reference + "-vs-" + candidate + ".json"),
  JSON.stringify({ before, after, rows }, null, 2) + "\n",
);
