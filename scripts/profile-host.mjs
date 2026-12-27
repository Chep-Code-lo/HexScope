// Test-only driver for a debug Tauri app on an isolated WebView2 profile.
import { chromium } from "@playwright/test";
import { build, createServer, preview } from "vite";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";
import {
  mkdir,
  mkdtemp,
  rmdir,
  unlink,
  writeFile,
  readFile,
} from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";

export async function drive(
  {
    label,
    root = process.cwd(),
    exe,
    port = 1420,
    plugin,
    profileMemory = false,
    seconds = 1300,
    largeFiles = 1,
  },
  work,
) {
  if (!/^[\w-]+$/.test(label)) throw Error("Invalid label");
  const out = resolve(".local/phase2", label);
  await mkdir(out, { recursive: true });
  const data = await mkdtemp(resolve(out, "fixture-"));
  const fixtures = [];
  const bundled = process.argv.includes("--bundled");
  const config = {
    root,
    configFile: resolve(root, "vite.config.ts"),
    cacheDir: resolve(out, "vite"),
    logLevel: "warn",
    plugins: plugin ? [plugin] : [],
  };
  const local = { port, host: "localhost", strictPort: true };
  let server;
  if (bundled) {
    // Build only under ignored test output. Make the exact module instances
    // used by this entry available to the local driver, even after bundling.
    const expose = {
      name: "test-entry",
      enforce: "pre",
      transform(src, id) {
        if (id.endsWith("/src/main.tsx"))
          return (
            src +
            '\nimport * as storeForTests from "./stores/state"; import * as ipcForTests from "./lib/ipc"; Object.assign(window,{s:storeForTests,io:ipcForTests,cache});'
          );
      },
    };
    const dest = resolve(out, "web");
    await build({
      ...config,
      plugins: [...config.plugins, expose],
      build: { outDir: dest, emptyOutDir: false },
    });
    server = await preview({
      root,
      configFile: false,
      preview: local,
      build: { outDir: dest },
    });
  } else {
    server = await createServer({
      ...config,
      server: {
        ...local,
        watch: null,
        hmr: false,
        fs: { allow: [root, resolve("node_modules")] },
      },
    });
  }
  const cdpPort = port + 8300;
  const events = [],
    errors = [];
  let child, browser, monitor, monitorExit;
  try {
    const image = await readFile(exe);
    if (
      !image.includes(Buffer.from("HEXSCOPE_TEST_PROFILE")) ||
      !image.includes(Buffer.from("localhost:" + port))
    )
      throw Error("Expected a test-enabled debug binary for this Vite port");
    if (!bundled) await server.listen();
    for (let i = 0; i < 20; i++) {
      const file = resolve(data, "doc-" + i + ".bin");
      await writeFile(
        file,
        Buffer.alloc(i >= 20 - largeFiles ? 64 * 1024 ** 2 : 256 * 1024, i + 1),
        { flag: "wx" },
      );
      fixtures.push(file);
    }
    child = spawn(exe, ["--inspect", ...fixtures], {
      windowsHide: true,
      env: {
        ...process.env,
        HEXSCOPE_TEST_PROFILE: "1",
        HEXSCOPE_PROFILE_IPC: plugin ? "1" : "",
        WEBVIEW2_USER_DATA_FOLDER: resolve(out, "profile"),
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
          "--remote-debugging-port=" + cdpPort,
      },
    });
    if (profileMemory) {
      monitor = spawn(
        "powershell.exe",
        [
          "-NoProfile",
          "-File",
          resolve("scripts/profile-memory.ps1"),
          "-RootProcessId",
          String(child.pid),
          "-Mode",
          "Active",
          "-Output",
          resolve(out, "tree"),
          "-DurationSeconds",
          String(seconds),
          "-IntervalMs",
          "1000",
        ],
        { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] },
      );
      monitor.stderr.pipe(process.stderr);
      monitorExit = once(monitor, "exit");
    }
    createInterface({ input: child.stderr }).on("line", (line) => {
      if (line.startsWith("HSIPC ")) events.push(JSON.parse(line.slice(6)));
    });
    child.stdout.resume();
    for (let i = 0; i < 100 && !browser; i++) {
      if (child.exitCode !== null) throw Error("Test host exited early");
      await delay(250);
      try {
        browser = await chromium.connectOverCDP("http://127.0.0.1:" + cdpPort, {
          timeout: 800,
        });
      } catch {}
    }
    if (!browser) throw Error("No WebView2");
    const page = browser.contexts()[0].pages()[0];
    page.setDefaultTimeout(35000);
    page.on("pageerror", (e) => {
      errors.push(e.name);
      console.warn(e.name, e.message.slice(0, 150));
    });
    await page.waitForSelector(".shell");
    if (!page.url().startsWith("http://localhost:" + port + "/"))
      throw Error("Unexpected host");
    await page.evaluate(async () => {
      window.s ??= await import("/src/stores/state.ts");
      window.io ??= await import("/src/lib/ipc.ts");
      window.cache ??= (await import("/src/features/hex/cache.ts")).cache;
      window.paint = () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(r)),
        );
      window.closeTabs = async () => {
        for (const t of s.docs.getState().tabs) await s.close(t.id);
        await paint();
      };
    });
    await page.waitForFunction(
      () => s.docs.getState().tabs.length === 20 && !!s.current()?.structure,
    );
    await page.evaluate(async () => {
      window.keys = s.docs.getState().tabs.map((t) => t.key);
      s.prefs.setState({ ...s.defaults });
      s.layout.setState({ ...s.layout.getInitialState() });
      await document.fonts.ready;
      await closeTabs();
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const save = async (file, value) =>
      writeFile(resolve(out, file + ".json"), JSON.stringify(value));
    // Disconnect the debugger during retention controls. The host was spawned
    // independently, so closing a CDP client only ends that connection.
    const disconnectFor = async (milliseconds) => {
      await browser.close();
      await delay(milliseconds);
      if (child.exitCode !== null) throw Error("Host exited during control");
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + cdpPort);
      return browser.contexts()[0].pages()[0];
    };
    await work({ page, cdp, out, events, errors, save, child, disconnectFor });
    if (errors.length) throw Error("WebView errors: " + errors.join(","));
  } finally {
    await browser?.close();
    if (child && child.exitCode === null) {
      child.kill();
      await once(child, "exit").catch(() => {});
    }
    await server.close();
    if (monitorExit) {
      const [exit] = await monitorExit;
      if (exit) console.warn("Process sampler failed", exit);
    }
    for (const f of fixtures) await unlink(f);
    await rmdir(data);
  }
}
