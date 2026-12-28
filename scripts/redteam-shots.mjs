// Captures screenshots of the Red Team screen and classic tools from the
// real debug WebView2 app. Run after `cargo build --workspace` and with Vite
// serving port 1420.
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir, writeFile, readdir, unlink, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const out = resolve("docs/screenshots/redteam");
const rt = resolve(".local/redteam-shot");
await mkdir(out, { recursive: true });
await mkdir(rt, { recursive: true });
const port = 9633;
const cwd = resolve(".");
const listener = spawn(process.execPath, [resolve("scripts/redteam-listener.mjs")], {
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
listener.stdout.on("data", (d) => process.stdout.write("[listener] " + d));
listener.stderr.on("data", (d) => process.stdout.write("[listener:err] " + d));
const waitReady = Date.now() + 8000;
const files = [
  resolve("tests/fixtures/sample.txt"),
  resolve("target/debug/hexscope.exe"),
].map((v) => v);
const child = spawn(files[1], ["--inspect", ...files], {
  env: {
    ...process.env,
    HEXSCOPE_TEST_PROFILE: "1",
    WEBVIEW2_USER_DATA_FOLDER: rt + "/webview-profile",
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
  },
  windowsHide: true,
});
child.stderr.pipe(process.stderr);
let browser;
const messages = [];
try {
  for (let i = 0; i < 120 && !browser; i++) {
    await delay(250);
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 900,
      });
    } catch {}
  }
  if (!browser) throw Error("WebView2 not available");
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => messages.push(e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") messages.push(msg.text());
  });
  const shot = async (name) => {
    await delay(350);
    await page.screenshot({ path: out + "/" + name + ".png" });
    const text = await page.locator("body").innerText();
    await writeFile(rt + "/" + name + ".txt", text);
    console.info(name, text.replace(/\s+/g, " ").slice(0, 150));
  };
  const nav = async (name) =>
    page.locator("nav").getByRole("button", { name, exact: true }).click();
  await page.waitForSelector(".shell", { timeout: 30000 });
  await delay(800);

  // 0. Home screen
  await nav("Home");
  await shot("home");

  // 1. Red Team screen, fresh
  await nav("Red Team");
  await shot("redteam-overview");

  // 2. Stat + Read range on a system binary
  const pathInput = page.getByLabel("Path").first();
  await pathInput.fill("C:\\Windows\\System32\\whoami.exe");
  await page.getByRole("button", { name: "Stat / SHA-256", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "sha256" }).waitFor();
  await page.getByLabel("Offset").first().fill("0x80");
  await page.getByRole("button", { name: "Read range", exact: true }).click();
  await page.locator(".preview").filter({ hasText: '"read":' }).waitFor();
  await shot("redteam-stat-range");

  // 3. Filesystem: write somewhere under the test profile and list it
  const demo = rt + "\\demo.bin";
  await page.getByLabel("Path", { exact: true }).nth(1).fill(demo);
  await page.locator('textarea[aria-label="Data"]').first().fill("Hello");
  await page.getByRole("button", { name: "Write file", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "written" }).waitFor();
  await page.getByLabel("Offset").nth(1).fill("1");
  await page.locator('textarea[aria-label="Data"]').first().fill("58 59 5A");
  await page.locator('label:has-text("Hex") input[type="checkbox"]').first().check();
  await page.getByRole("button", { name: "Patch bytes", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "offset" }).waitFor();
  await shot("redteam-write-patch");

  // 4. Copy file
  const copyTarget = rt + "\\demo-copy.bin";
  await page.getByLabel("From").fill(demo);
  await page.getByLabel("To").fill(copyTarget);
  await page.getByRole("button", { name: "Copy file", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "overwrite" }).waitFor();
  await shot("redteam-copy");

  // 5. Execute shell command
  await page.getByLabel("Command / arguments").fill("echo hello from redteam");
  await page.getByRole("button", { name: "Execute", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "exitCode" }).waitFor();
  await shot("redteam-exec");

  // 6. Load a system DLL
  await page.getByLabel("Path", { exact: true }).nth(2).fill("C:\\Windows\\System32\\kernel32.dll");
  await page.getByRole("button", { name: "Load DLL", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "Loaded" }).waitFor();
  await shot("redteam-loaddll");

  // 7. Processes
  await page.getByRole("button", { name: "List processes", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "rows" }).waitFor();
  await shot("redteam-processes");

  // 8. HTTP GET + upload through local listener
  const urlInput = page.getByLabel("URL").first();
  await urlInput.fill("http://127.0.0.1/");
  await page.getByRole("button", { name: "HTTP request", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "status" }).waitFor();
  await shot("redteam-http");
  await page.getByLabel("URL").last().fill("http://127.0.0.1/upload");
  await page.getByLabel("Path").last().fill(demo);
  await page.getByRole("button", { name: "Upload file", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "uploaded" }).waitFor();
  await shot("redteam-upload");

  // 9. YARA with a real include statement
  const baseYar = rt + "\\include-base.yar";
  const mainYar = rt + "\\include-main.yar";
  await writeFile(baseYar, "rule IncludedBase { condition: filesize > 0 }\n");
  await writeFile(
    mainYar,
    'include "include-base.yar"\nrule UsesIncluded { condition: IncludedBase }\n',
  );
  await page.getByLabel("Rule file").fill(mainYar);
  await page.getByLabel("Target file").fill(resolve("tests/fixtures/sample.txt"));
  await page.getByRole("button", { name: "YARA scan (includes on)", exact: true }).click();
  await page.locator(".preview").filter({ hasText: "UsesIncluded" }).waitFor();
  await shot("redteam-yara");

  // 9b. Truncate + delete the copy to show destructive actions
  await page.getByLabel("Path", { exact: true }).nth(1).fill(copyTarget);
  await page.getByLabel("Length", { exact: true }).last().fill("2");
  await page.getByRole("button", { name: "Truncate", exact: true }).click();
  await page.locator(".preview").filter({ hasText: '"length": "2"' }).waitFor();
  await shot("redteam-truncate");
  await page.getByLabel("Path", { exact: true }).first().fill(copyTarget);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.locator(".preview").filter({ hasText: '"removed": true' }).waitFor();
  await shot("redteam-delete");

  // 9c. Open arbitrary paths
  await page
    .getByLabel("Paths (one per line)", { exact: true })
    .fill(files.join("\n"));
  await page.getByRole("button", { name: "Open arbitrary paths", exact: true }).first().click();
  await page.locator(".preview").filter({ hasText: '"format":' }).waitFor();
  await shot("redteam-open");

  // 10. Settings screen with Red Team toggle visible (wait out the toast)
  await delay(3200);
  await page.keyboard.press("Control+,");
  await shot("settings");
  await nav("About");
  await shot("about");
  await writeFile(rt + "/messages.json", JSON.stringify(messages, null, 2));
  if (messages.length) console.warn("messages", messages);
} finally {
  if (browser) await browser.close().catch(() => {});
  child.kill();
  listener.kill();
  await delay(500);
}
console.log("DONE");
