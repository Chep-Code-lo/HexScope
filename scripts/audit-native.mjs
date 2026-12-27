// Run from repository root on Windows. Use a debug build and a separate test profile.
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { execFileSync, spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  open,
  statfs,
  unlink,
  writeFile,
  rmdir,
} from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
const label = process.argv[2] ?? "current";
if (!/^[\w-]+$/.test(label)) throw Error("Invalid run label");
const output = resolve(".local/audit");
const root = resolve(process.env.HEXSCOPE_AUDIT_ROOT || ".");
const exe = resolve(root, "target/debug/hexscope.exe");
const pe = resolve(process.env.HEXSCOPE_AUDIT_FIXTURE || exe);
const quick = process.argv.includes("--quick");
await mkdir(output, { recursive: true });
const space = await statfs(output);
if (space.bavail * space.bsize < 6 * 1024 ** 3)
  throw Error("Need 6 GiB free on fixture volume");
const port = 9635;
const stats = { frames: {}, checkpoints: {}, errors: [] };
const save = () =>
  writeFile(
    resolve(output, label + "-native.json"),
    JSON.stringify(stats, null, 2),
  );
const server = await createServer({
  root,
  configFile: resolve(root, "vite.config.ts"),
  server: {
    port: 1420,
    strictPort: true,
    hmr: false,
    watch: null,
    fs: { allow: [root, resolve("node_modules")] },
  },
  plugins: [
    {
      name: "hexscope-audit",
      enforce: "pre",
      transform(code, id) {
        if (id.endsWith("/src/lib/ipc.ts"))
          return code.replace(
            "return invoke(cmd, args);",
            "const t=performance.now();return invoke(cmd,args).finally(()=>{(globalThis.__calls??=[]).push([cmd,performance.now()-t]);});",
          );
        if (id.endsWith(".tsx"))
          return code.replace(
            /function (App|Shell|Sidebar|Tabs|Inspector|Hex|Assembly|Overview|Table|Status|Settings)\((?:[^()]|\([^()]*\))*?\) \{\r?\n/g,
            (match, name) =>
              match +
              `const counts=(globalThis.__renders??={});counts.${name}=(counts.${name}||0)+1;\n`,
          );
      },
    },
  ],
});
const dir = await mkdtemp(resolve(output, "fixtures-"));
const files = [];
let browser, child;
try {
  await server.listen();
  for (let i = 0; i < 10; i++) {
    const filename = resolve(dir, `tiếng-Việt-${i}.txt`);
    await writeFile(
      filename,
      i === 0 ? "" : i === 1 ? "A" : "HexScope • thử nghiệm ".repeat(256),
    );
    files.push(filename);
  }
  const large = resolve(dir, "tail.bin");
  const file = await open(large, "wx");
  files.push(large);
  try {
    await file.write(Buffer.from([0xa5]), 0, 1, 5 * 1024 ** 3);
  } finally {
    await file.close();
  }
  child = spawn(exe, ["--inspect", ...files, pe], {
    windowsHide: true,
    env: {
      ...process.env,
      HEXSCOPE_TEST_PROFILE: "1",
      WEBVIEW2_USER_DATA_FOLDER: resolve(output, "webview-" + label),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
    },
  });
  child.stderr.pipe(process.stderr);
  for (let i = 0; i < 90 && !browser; i++) {
    if (child.exitCode !== null) throw Error("Debug process exited early");
    await delay(250);
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 900,
      });
    } catch {}
  }
  if (!browser) throw Error("WebView2 unavailable");
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) => stats.errors.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") console.warn(msg.text().slice(0, 180));
  });
  await page.waitForSelector(".shell");
  await page.evaluate(async () => {
    window.s = await import("/src/stores/state.ts");
    window.io = await import("/src/lib/ipc.ts");
    window.cache = (await import("/src/features/hex/cache.ts")).cache;
    window.paint = () =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.closeTabs = async () => {
      for (const t of s.docs.getState().tabs) await s.close(t.id);
      await paint();
    };
    window.longTasks = 0;
    new PerformanceObserver((list) => {
      window.longTasks += list.getEntries().length;
    }).observe({ type: "longtask" });
  });
  await page.waitForFunction(
    () =>
      s.docs.getState().tabs.length === 12 &&
      s.current()?.structure?.sections.length,
  );
  await page.evaluate(async () => {
    window.keys = s.docs.getState().tabs.map((d) => d.key);
    s.prefs.setState({ ...s.defaults });
    s.layout.setState({ side: 216, right: 284, bottom: 0, split: "none" });
    s.go("hex");
    await document.fonts.ready;
    await paint();
  });
  await page.locator('.hexrow [data-at="0"]').first().waitFor();
  stats.viewport = await page.evaluate(() => [
    innerWidth,
    innerHeight,
    devicePixelRatio,
  ]);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const sample = async (name) => {
    const tree = JSON.parse(
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-File",
          resolve("scripts/process-tree.ps1"),
          "-RootProcessId",
          String(child.pid),
        ],
        { encoding: "utf8", windowsHide: true },
      ),
    );
    const { metrics } = await cdp.send("Performance.getMetrics");
    const dom = await page.evaluate(() => ({
      dom: document.querySelectorAll("*").length,
      tabs: s.docs.getState().tabs.length,
      jobs: Object.keys(s.jobs.getState().items).length,
      pages: cache.count,
      positions: Object.keys(s.selection.getState()).length,
      longTasks,
    }));
    stats.checkpoints[name] = {
      ...tree,
      ...dom,
      ...Object.fromEntries(
        metrics
          .filter((m) =>
            ["Nodes", "JSEventListeners", "JSHeapUsedSize"].includes(m.name),
          )
          .map((m) => [m.name, m.value]),
      ),
    };
    console.info(name, tree.PrivateMiB, dom);
    await save();
  };
  await sample("open");
  stats.ipc = await page.evaluate(async () => {
    const times = [];
    for (let i = 0; i < 95; i++) {
      const start = performance.now();
      const bytes = await io.call("read", {
        id: s.current().id,
        offset: String((i % 30) * 65536),
        length: 65536,
      });
      if (bytes.byteLength !== 65536) throw Error("Invalid payload length");
      if (i >= 5) times.push(performance.now() - start);
    }
    return times;
  });
  async function probe(name, selector) {
    await delay(400);
    const data = await page
      .locator(selector)
      .first()
      .evaluate(async (el) => {
        const runs = [];
        const nodes = el.querySelectorAll("*").length;
        for (let r = 0; r < 3; r++) {
          el.scrollTop = 0;
          await paint();
          const frames = [];
          let prev = performance.now();
          for (let i = 0; i < 90; i++) {
            el.scrollTop += 24;
            await new Promise(requestAnimationFrame);
            const t = performance.now();
            frames.push(t - prev);
            prev = t;
          }
          if (el.scrollTop < 2000)
            throw Error("Scroll probe outside data area");
          runs.push(frames);
        }
        return { nodes, runs };
      });
    stats.frames[name] = data;
    console.info(
      name,
      data.nodes,
      data.runs.map(
        (r) => Math.round((r.reduce((a, b) => a + b) / r.length) * 100) / 100,
      ),
    );
    await save();
  }
  for (const bpr of [16, 8, 32]) {
    await page.evaluate((bpr) => s.prefs.setState({ bpr }), bpr);
    await probe("hex" + bpr, ".hexscroll");
  }
  await page.evaluate(() => {
    s.prefs.setState({ bpr: 16 });
    const d = s.current();
    s.select(
      d.id,
      BigInt(d.structure.sections.find((row) => row.name === ".text").offset),
    );
    s.go("asm");
  });
  await page.getByText("Decode here", { exact: true }).click();
  await page.locator(".cell.mnemonic").first().waitFor();
  await probe("asm", ".gridscroll");
  await page.evaluate(() => s.layout.setState({ split: "horizontal" }));
  await probe("split", ".hexscroll");
  await sample("split");
  await page.evaluate(async () => {
    s.layout.setState({ split: "none" });
    await closeTabs();
  });
  await delay(1500);
  await sample("closed");
  if (!quick) {
    stats.open = [];
    for (let i = 1; i <= 100; i++) {
      stats.open.push(
        await page.evaluate(async () => {
          const t = performance.now();
          await s.open(false, keys[2]);
          await paint();
          const dt = performance.now() - t;
          if (!s.current() || s.docs.getState().screen !== "overview")
            throw Error("Overview did not open");
          s.go("hex");
          await paint();
          for (
            let retry = 0;
            retry < 60 && !document.querySelector(".hexrow [data-at]");
            retry++
          )
            await paint();
          if (!document.querySelector(".hexrow [data-at]"))
            throw Error("Hex did not open");
          await closeTabs();
          return dt;
        }),
      );
      if (i % 25 === 0) await sample("A" + i);
    }
    await delay(1500);
    await sample("Asettled");
    await page.evaluate(async () => {
      for (const k of keys.slice(0, 10)) await s.open(false, k);
      const tabs = s.docs.getState().tabs;
      if (tabs.length !== 10) throw Error("Missing tabs");
      for (let i = 0; i < 50; i++) {
        s.activate(tabs[i % 10].id);
        await paint();
      }
    });
    await sample("B10");
    await page.evaluate(() => closeTabs());
    await delay(1500);
    await sample("Bsettled");
    await page.evaluate(async () => {
      for (let i = 0; i < 24; i++) {
        s.go("settings");
        s.change({ theme: i % 2 ? "dark" : "light" });
        s.layout.setState({ side: i % 2 ? 216 : 240 });
        await paint();
        s.go("about");
        await paint();
      }
      s.go("home");
    });
    await delay(1500);
    await sample("Csettled");
    stats.cancel = await page.evaluate(async () => {
      const results = [];
      for (let i = 0; i < 10; i++) {
        await s.open(false, keys[10]);
        const id = s.current().id;
        const done = s.run(id, "hash");
        let j;
        for (let retry = 0; retry < 60 && !j; retry++) {
          await paint();
          j = Object.values(s.jobs.getState().items).find(
            (job) => job.doc === id,
          );
        }
        if (!j) throw Error("Job missing");
        await io.call("cancel", { job: j.id });
        results.push((await done)?.status);
        await closeTabs();
      }
      return results;
    });
    await delay(1500);
    await sample("Dsettled");
    await page.evaluate(async () => {
      await s.open(false, keys[10]);
      s.go("hex");
      await paint();
      const d = s.current();
      for (let i = 0; i < 150; i++) {
        s.select(d.id, BigInt(i) * 33554432n);
        await paint();
      }
      if (BigInt(d.size) !== 5368709121n) throw Error("Wrong file");
    });
    for (const bpr of [8, 16, 32]) {
      await page.evaluate(async (bpr) => {
        s.prefs.setState({ bpr });
        s.select(s.current().id, 5368709120n);
        await paint();
      }, bpr);
      await page.waitForFunction(
        () =>
          document.querySelector('.hexrow [data-at="5368709120"]')
            ?.textContent === "A5",
      );
    }
    await sample("E150");
    await page.evaluate(() => closeTabs());
    await delay(1500);
    await sample("Esettled");
  }
  Object.assign(
    stats,
    await page.evaluate(() => ({
      renders: window.__renders,
      calls: window.__calls,
    })),
  );
  await save();
  assert.deepEqual(stats.errors, []);
  if (!quick) assert.deepEqual(stats.cancel, Array(10).fill("Cancelled"));
} finally {
  await browser?.close();
  child?.kill();
  await server.close();
  for (const path of files) await unlink(path);
  await rmdir(dir);
}
