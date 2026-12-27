import { chromium } from "@playwright/test";
import { execFileSync, spawn } from "node:child_process";
import {
  mkdir,
  writeFile,
  open,
  mkdtemp,
  unlink,
  rmdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const out = ".local/native";
await mkdir(out, { recursive: true });
const port = 9629;
const files = ["tests/fixtures/sample.txt", "target/debug/hexscope.exe"].map(
  (v) => resolve(v),
);
const dir = await mkdtemp(resolve(tmpdir(), "hexscope-"));
const large = resolve(dir, "tail.bin");
const f = await open(large, "wx");
await f.write(Buffer.from([0xa5]), 0, 1, 5 * 1024 ** 3);
await f.close();
const child = spawn(
  files[1],
  ["--inspect", large, resolve("tests/fixtures/learning.yar"), ...files],
  {
    env: {
      ...process.env,
      HEXSCOPE_TEST_PROFILE: "1",
      WEBVIEW2_USER_DATA_FOLDER: resolve(out, "webview-profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
    },
    windowsHide: true,
  },
);
child.stderr.pipe(process.stderr);
let browser;
try {
  for (let i = 0; i < 80 && !browser; i++) {
    await delay(250);
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 900,
      });
    } catch {}
  }
  if (!browser) throw Error("WebView2 not available");
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(10000);
  const messages = [];
  page.on("response", (r) => {
    if (r.status() >= 400) messages.push(r.status() + " " + r.url());
  });
  page.on("pageerror", (e) => messages.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") messages.push(msg.text());
  });
  const memory = {};
  const shot = async (name) => {
    await delay(380);
    await page.screenshot({ path: out + "/" + name + ".png" });
    const text = await page.locator("body").innerText();
    await writeFile(out + "/" + name + ".txt", text);
    console.info(name, text.slice(-160));
    if (process.env.HEXSCOPE_MEASURE_TREE === "1") {
      memory[name] = JSON.parse(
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
      await writeFile(out + "/memory.json", JSON.stringify(memory, null, 2));
    }
  };
  const nav = async (name) =>
    page.locator("nav").getByRole("button", { name, exact: true }).click();
  await page.waitForSelector(".shell", { timeout: 20000 });
  const timings = {};
  async function scrollProbe(selector) {
    return page
      .locator(selector)
      .first()
      .evaluate(async (el) => {
        const samples = [];
        let prev = performance.now();
        for (let i = 0; i < 90; i++) {
          el.scrollTop += 24;
          await new Promise(requestAnimationFrame);
          const now = performance.now();
          samples.push(now - prev);
          prev = now;
        }
        return {
          frames: samples.length,
          meanMs: samples.reduce((a, b) => a + b) / samples.length,
          p95: samples.sort((a, b) => a - b)[85],
          scrollTop: el.scrollTop,
        };
      });
  }
  await shot("start");
  await page.getByText("hexscope.exe", { exact: true }).first().waitFor();
  await nav("Home");
  await shot("home");
  await nav("Overview");
  await shot("overview");
  await nav("Hex Viewer");
  await page.locator('.hexrow [data-at="0"]').first().waitFor();
  await shot("hex");
  timings.hex = await scrollProbe(".hexscroll");
  await page.locator(".hexscroll").focus();
  await page.keyboard.press("Control+g");
  await page.getByPlaceholder("0x00 / DEC").fill("0x40");
  await page.getByPlaceholder("0x00 / DEC").press("Enter");
  await shot("goto");
  await nav("Headers");
  await page.getByRole("button", { name: "Tree", exact: true }).click();
  await page.locator(".pane input[data-search]").fill("e_magic");
  await page.getByText("e_magic", { exact: true }).first().click();
  await page
    .locator(".inspect")
    .getByText("0x00000000", { exact: true })
    .waitFor();
  await shot("headers");
  await nav("Sections");
  await shot("sections");
  await page.getByText(".text", { exact: true }).first().click();
  await nav("Disassembler");
  await page.getByText("Decode here", { exact: true }).click();
  await page.locator(".cell.mnemonic").first().waitFor();
  await shot("asm");
  timings.asm = await scrollProbe(".gridscroll");
  await page.getByTitle("Split view · horizontal").click();
  await shot("split");
  timings.split = await scrollProbe(".hexscroll");
  await page.getByTitle("Split view · horizontal").click();
  await nav("Binary Map");
  await shot("map");
  await nav("Rule Manager");
  await page.getByText("Import rules · learning.yar", { exact: true }).click();
  await page.getByText("default / LocalText", { exact: true }).waitFor();
  await shot("rules");
  await page
    .locator(".tabstrip")
    .getByText("sample.txt", { exact: true })
    .click();
  await page.getByText("Calculate hashes").click();
  await page.getByText("SHA-256", { exact: true }).waitFor();
  await shot("hash");
  await nav("YARA Scanner");
  await page.getByText("Scan file", { exact: true }).click();
  await page
    .locator(".cell.name")
    .getByText("LocalText", { exact: true })
    .or(page.locator(".cell.name").filter({ hasText: "LocalText" }))
    .first()
    .waitFor();
  await shot("yara");
  await nav("Strings");
  await page.getByText("Run", { exact: true }).click();
  await shot("strings");
  await nav("Entropy");
  await page.getByText("Run", { exact: true }).click();
  await page.locator("canvas").waitFor();
  await shot("entropy");
  await nav("Binary Diff");
  await page
    .locator(".pane .bar select")
    .first()
    .selectOption({ label: "learning.yar" });
  await page
    .getByRole("button", { name: "Compare Files", exact: true })
    .click();
  await page.locator(".compare + .fields").waitFor();
  await page
    .locator(".pane .tools.bar")
    .getByRole("button", { name: "Next", exact: true })
    .click();
  await shot("diff");
  await page
    .locator(".tabstrip")
    .getByText("tail.bin", { exact: true })
    .click();
  await nav("Hex Viewer");
  await page.locator(".hexscroll").focus();
  const start = performance.now();
  await page.keyboard.press("End");
  await page
    .locator(".hexrow .cursor")
    .getByText("A5", { exact: true })
    .or(page.locator("span.cursor").filter({ hasText: "A5" }))
    .first()
    .waitFor();
  timings.jumpTo5GiBMs = performance.now() - start;
  await shot("tail");
  await page.locator(".hexscroll").focus();
  await page.keyboard.press("Control+w");
  await page
    .locator(".tabstrip")
    .getByText("sample.txt", { exact: true })
    .click();
  await nav("Hex Viewer");
  await page.locator(".hexscroll").focus();
  await page.keyboard.press("Control+f");
  const find = page.locator("form input[data-search]");
  await find.fill("53 63 6F 70 65");
  await find.press("Enter");
  await page
    .locator(".inspect")
    .getByText("0x00000003", { exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByTitle("Add bookmark", { exact: true }).click();
  await page.locator("textarea").fill("Offline note");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await nav("Bookmarks");
  await page.getByText("Offline note", { exact: true }).first().waitFor();
  await nav("Workspaces");
  const spaceName = "Test workspace " + Date.now();
  await page.getByPlaceholder("Name", { exact: true }).fill(spaceName);
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page
    .locator(".tabstrip")
    .getByText("sample.txt", { exact: true })
    .waitFor({ state: "detached" });
  await nav("Workspaces");
  await page
    .locator(".pad .tools")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await page
    .locator(".tabstrip")
    .getByText("sample.txt", { exact: true })
    .waitFor();
  await nav("Bookmarks");
  await page.getByText("Offline note", { exact: true }).first().waitFor();
  await page
    .locator(".inspect")
    .getByText("0x00000003", { exact: true })
    .waitFor();
  // Exercise the real IPC client on a separately authorized handle so the
  // frontend page cache cannot satisfy the measured read calls.
  timings.ipc64KiB = await page.evaluate(async () => {
    const { call } = await import("/src/lib/ipc.ts");
    const handles = await call("initial");
    try {
      const pe = handles.find((h) => h.name === "hexscope.exe");
      if (!pe) throw Error("PE fixture not open");
      const samples = [];
      for (let n = 0; n < 31; n++) {
        const start = performance.now();
        const data = await call("read", {
          id: pe.id,
          offset: String(n * 65536),
          length: 65536,
        });
        const elapsed = performance.now() - start;
        if (!(data instanceof ArrayBuffer) || data.byteLength !== 65536)
          throw Error("Invalid binary response");
        if (n > 0) samples.push(elapsed);
      }
      samples.sort((a, b) => a - b);
      return {
        count: samples.length,
        median: (samples[14] + samples[15]) / 2,
        p95: samples[28],
      };
    } finally {
      for (const h of handles) await call("release", { id: h.id });
    }
  });
  await writeFile(out + "/timings.json", JSON.stringify(timings, null, 2));
  await page.keyboard.press("Control+,");
  await shot("settings");
  await nav("About");
  await page.getByText("Third-party licenses", { exact: true }).click();
  await page.locator('details input[type="search"]').fill("Cargo yara-x ");
  await page.waitForFunction(() =>
    document.querySelector("details textarea")?.value.includes("Cargo yara-x "),
  );
  await shot("about");
  await writeFile(out + "/messages.json", JSON.stringify(messages));
  if (messages.length) throw Error(messages.join("\n"));
} finally {
  if (browser) {
    await browser.close();
  }
  child.kill();
  await delay(400);
  await unlink(large);
  await rmdir(dir);
}
