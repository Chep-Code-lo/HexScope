import { readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { aggregate, stats } from "./summarize-memory.mjs";

const root = resolve(process.argv[2]);
const folders = (await readdir(root))
  .filter((name) => /^\d+-\d+x\d+$/.test(name))
  .sort();
const measurements = [];
for (const folder of folders) {
  const meta = JSON.parse(
    await readFile(resolve(root, folder, "run.json"), "utf8"),
  );
  const csv = await readFile(resolve(root, folder, "processes.csv"), "utf8");
  const w = meta.window;
  if (
    !meta.launched ||
    meta.mode !== "Idle" ||
    meta.stopReason !== "duration" ||
    !w ||
    w.appliedAtMs >= 10000 ||
    w.width !== w.finalWidth ||
    w.height !== w.finalHeight ||
    w.dpi !== w.finalDpi ||
    w.clientWidth !== w.finalClientWidth ||
    w.clientHeight !== w.finalClientHeight ||
    w.requested !== w.clientWidth + "x" + w.clientHeight
  )
    throw Error("Unverified dimensions or timing");
  const { tree } = aggregate(meta, csv);
  const selected = tree.filter(
    (s) => s.rootAgeMs >= 10000 && s.rootAgeMs < 20000,
  );
  const gpu = new Map();
  for (const line of csv.trim().split(/\r?\n/).slice(1)) {
    const [index, , , , , , role, bytes] = line.split(",");
    if (role === "gpu") gpu.set(+index, (gpu.get(+index) ?? 0) + Number(bytes));
  }
  const total = stats(selected.map((s) => s.privateBytes));
  const gpuPrivate = stats(selected.map((s) => gpu.get(s.sample)));
  if (!total.n || total.n !== gpuPrivate.n) throw Error("Missing GPU samples");
  measurements.push({
    order: measurements.length + 1,
    sha256: meta.executableSha256,
    runtime: meta.webviewVersions,
    window: w,
    total,
    gpuPrivate,
    otherPrivate: stats(
      selected.map((s) => s.privateBytes - gpu.get(s.sample)),
    ),
  });
}
if (
  new Set(measurements.map((m) => m.sha256)).size !== 1 ||
  new Set(measurements.map((m) => String(m.runtime))).size !== 1 ||
  new Set(measurements.map((m) => m.window.dpi)).size !== 1
)
  throw Error("Inconsistent build, runtime or DPI");
await writeFile(
  resolve(root, "comparison.json"),
  JSON.stringify(measurements, null, 2) + "\n",
);
for (const {
  order,
  window: w,
  total,
  gpuPrivate,
  otherPrivate,
} of measurements) {
  console.info(
    order,
    w.requested,
    w.width,
    w.height,
    w.dpi,
    total.n,
    ...[total, gpuPrivate, otherPrivate].map((metric) =>
      (metric.median / 1048576).toFixed(2),
    ),
  );
}
