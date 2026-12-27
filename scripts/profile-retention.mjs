// Active WebView2 control. Compare the same autonomous UI loop with the CDP
// client attached or disconnected. No forced collection or cache clearing.
import { drive } from "./profile-host.mjs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const detached = process.argv.includes("--detached");
const label = process.argv[2];
const exe = resolve(
  process.env.HEXSCOPE_PROFILE_EXE || "target/debug/hexscope.exe",
);
const count = 200;
const windowMs = 112000;
await drive(
  {
    exe,
    label,
    profileMemory: true,
    seconds: 200,
    port: Number(process.env.HEXSCOPE_PROFILE_PORT || 1420),
  },
  async ({ page, save, disconnectFor }) => {
    await page.evaluate((n) => {
      window.control = { markers: [], complete: false, error: false };
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const mark = (name) =>
        control.markers.push({
          name,
          time: Date.now(),
          dom: document.querySelectorAll("*").length,
          tabs: s.docs.getState().tabs.length,
          cache: cache.count,
          jobs: Object.keys(s.jobs.getState().items).length,
        });
      const loop = async () => {
        await wait(3000);
        mark("start");
        const start = performance.now();
        for (let i = 1; i <= n; i++) {
          await s.open(false, keys[(i - 1) % 18]);
          await paint();
          s.go("hex");
          await paint();
          for (
            let tries = 0;
            tries < 100 && !document.querySelector(".hexrow [data-at]");
            tries++
          )
            await paint();
          if (!document.querySelector(".hexrow [data-at]"))
            throw Error("Missing row");
          await closeTabs();
          if (i % 25 === 0) mark("cycle-" + i);
          await wait(Math.max(0, start + i * 425 - performance.now()));
        }
        mark("end");
        await wait(10000);
        mark("rest");
        control.complete = true;
      };
      loop().catch(() => {
        control.error = true;
      });
    }, count);
    const client = detached
      ? await disconnectFor(windowMs)
      : (await delay(windowMs), page);
    const data = await client.evaluate(() => window.control);
    await save("control", { detached, ...data });
    assert.ok(data.complete && !data.error);
    for (const m of data.markers) assert.equal(m.cache + m.tabs + m.jobs, 0);
    console.info(label, "completed", count);
  },
);
const rows = (
  await readFile(resolve(".local/phase2", label, "tree/processes.csv"), "utf8")
)
  .trim()
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(","))
  .filter((v) => v[6] === "renderer");
const { markers } = JSON.parse(
  await readFile(resolve(".local/phase2", label, "control.json"), "utf8"),
);
for (const m of markers) {
  const r = rows.reduce((a, b) =>
    Math.abs(Date.parse(a[1]) - m.time) < Math.abs(Date.parse(b[1]) - m.time)
      ? a
      : b,
  );
  assert.ok(Math.abs(Date.parse(r[1]) - m.time) < 1600);
  console.info(m.name, (Number(r[7]) / 1048576).toFixed(2), m.dom);
}
