import { drive } from "./profile-host.mjs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const port = Number(process.env.HEXSCOPE_PROFILE_PORT || 1420);
const root = resolve(process.env.HEXSCOPE_AUDIT_ROOT || ".");
const exe = resolve(
  process.env.HEXSCOPE_PROFILE_EXE || "target/debug/hexscope.exe",
);
const label = process.argv[2] || "lifecycle";
const duration = Number(process.argv[3] || 900);
if (!Number.isInteger(duration) || duration < 900)
  throw Error("Use at least 900 seconds for M07");
await drive(
  { root, exe, port, label, profileMemory: true, seconds: duration + 700 },
  async ({ page, cdp, save }) => {
    const samples = [];
    const start = performance.now();
    async function sample(stage) {
      const current = await page.evaluate(() => ({
        time: Date.now(),
        dom: document.querySelectorAll("*").length,
        cache: cache.count,
        tabs: s.docs.getState().tabs.length,
        jobs: Object.keys(s.jobs.getState().items).length,
        positions: Object.keys(s.selection.getState()).length,
        canvases: document.querySelectorAll("canvas").length,
        inspectors: document.querySelectorAll(".inspect").length,
        hex: document.querySelectorAll(".hexscroll").length,
        notes: s.docs
          .getState()
          .tabs.reduce((n, d) => n + (d.notes?.length || 0), 0),
      }));
      const { backingStorageSize, embedderHeapUsedSize } = await cdp.send(
        "Runtime.getHeapUsage",
      );
      const { metrics } = await cdp.send("Performance.getMetrics");
      const stats = Object.fromEntries(
        metrics
          .filter((m) =>
            [
              "Nodes",
              "JSEventListeners",
              "JSHeapUsedSize",
              "JSHeapTotalSize",
              "Documents",
              "LayoutDuration",
              "RecalcStyleDuration",
              "TaskDuration",
            ].includes(m.name),
          )
          .map((m) => [m.name, m.value]),
      );
      samples.push({
        stage,
        elapsed: performance.now() - start,
        ...current,
        ...stats,
        backingStorageSize,
        embedderHeapUsedSize,
      });
      await save("samples", samples);
      console.info(
        stage,
        Math.round((performance.now() - start) / 1000),
        current.dom,
        current.tabs,
        current.cache,
        (stats.JSHeapUsedSize / 1048576).toFixed(1),
      );
      if (!current.tabs)
        for (const key of [
          "cache",
          "jobs",
          "positions",
          "canvases",
          "inspectors",
          "hex",
        ])
          assert.equal(current[key], 0, stage + " " + key);
    }
    await sample("M03-home");
    await page.evaluate(async () => {
      await s.open(false, keys[0]);
      await paint();
    });
    await sample("M03-overview");
    await page.evaluate(() => s.go("hex"));
    await page.locator('.hexrow [data-at="0"]').first().waitFor();
    await sample("M03-hex");
    await page.evaluate(() => closeTabs());
    await delay(2500);
    await sample("M03-closed");
    for (const n of [5, 10, 20]) {
      await page.evaluate(async (n) => {
        for (const key of keys.slice(s.docs.getState().tabs.length, n))
          await s.open(false, key);
        const docs = s.docs.getState().tabs;
        if (docs.length !== n) throw Error("Missing document");
        for (let i = 0; i < 2 * n; i++) {
          s.activate(docs[i % n].id);
          await paint();
        }
      }, n);
      await sample("M04-" + n);
    }
    await page.evaluate(() => closeTabs());
    for (const [seconds, gap] of [
      [10, 10],
      [30, 20],
      [60, 30],
    ]) {
      await delay(gap * 1000);
      await sample("M04-closed-" + seconds);
    }
    await page.evaluate(async () => {
      await s.open(false, keys[1]);
      await s.open(false, keys[2]);
    });
    for (const view of [
      "home",
      "overview",
      "hex",
      "asm",
      "strings",
      "entropy",
      "map",
      "rules",
      "yara",
      "diff",
      "notes",
      "bookmarks",
      "reports",
      "modules",
      "settings",
      "about",
      "help",
      "files",
      "workspaces",
      "recent",
      "home",
    ]) {
      await page.evaluate(async (v) => {
        s.go(v);
        await paint();
      }, view);
      await delay(1100);
      await sample("M05-" + view);
    }
    await page.evaluate(() => closeTabs());
    await sample("M05-closed");
    // Spread real work over a sustained session. Idle periods let scheduled
    // maintenance run normally. Never force GC, trim a process or change flags.
    const active = performance.now();
    let cycles = 0;
    while (cycles < 600 || performance.now() - active < duration * 1000) {
      const sequence = cycles++;
      await page.evaluate(async (i) => {
        await s.open(false, keys[i % 18]);
        await paint();
        const id = s.current().id;
        if (i % 12 === 0) {
          await s.open(false, keys[18]);
          await paint();
          s.activate(id);
          await paint();
        }
        s.go("hex");
        s.select(id, BigInt((i * 1021) % 250000));
        await paint();
        for (
          let retry = 0;
          retry < 100 && !document.querySelector(".hexrow [data-at]");
          retry++
        )
          await paint();
        if (!document.querySelector(".hexrow [data-at]"))
          throw Error("No hex rows");
        await closeTabs();
      }, sequence);
      if (cycles % 25 === 0) await sample("M06-" + cycles);
      if (cycles >= 100 && cycles <= 600) {
        const slack =
          (duration * 1000 * (cycles - 100)) / 500 -
          (performance.now() - active);
        if (slack > 0) await delay(slack);
      }
    }
    await sample("M07-end");
    await delay(10000);
    await sample("M07-rest");
    await save("result", {
      cycles,
      activeSeconds: (performance.now() - active - 10000) / 1000,
      errors: 0,
    });
  },
);
