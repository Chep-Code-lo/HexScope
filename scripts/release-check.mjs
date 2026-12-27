import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const out = ".local/release";
await mkdir(out, { recursive: true });
const port = 9631;
const started = Date.now();
const child = spawn(
  resolve(process.env.HEXSCOPE_RELEASE_EXE ?? "target/release/hexscope.exe"),
  [],
  {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: "--remote-debugging-port=" + port,
      WEBVIEW2_USER_DATA_FOLDER: resolve(out, "profile"),
    },
  },
);
let browser;
try {
  for (let i = 0; i < 80 && !browser; i++) {
    if (child.exitCode !== null) throw Error("Release process exited early");
    await delay(250);
    try {
      browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
        timeout: 900,
      });
    } catch {}
  }
  if (!browser) throw Error("Release WebView2 did not start");
  const page = browser.contexts()[0].pages()[0];
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(String(r.status()) + " " + r.url());
  });
  await page.waitForSelector(".shell");
  await page.locator(".actions").waitFor();
  const firstPaint = await page.evaluate(() => {
    const paint = performance.getEntriesByName("first-contentful-paint")[0];
    return paint ? performance.timeOrigin + paint.startTime : null;
  });
  console.info(
    "Home observed (ms)",
    Date.now() - started,
    "FCP (ms)",
    firstPaint && Math.round(firstPaint - started),
  );
  assert.ok(!page.url().includes(":1420"), "Expected bundled assets");
  const nav = page.locator("nav");
  await nav.getByRole("button", { name: /^(Home|Trang chủ)$/ }).click();
  await page.locator(".actions").waitFor();
  await page.screenshot({ path: out + "/home.png" });
  await nav.getByRole("button", { name: /^(About|Giới thiệu)$/ }).click();
  await page.locator("details summary").click();
  const search = page.locator('details input[type="search"]');
  await search.fill("Cargo yara-x ");
  await page.waitForFunction(() =>
    document.querySelector("details textarea")?.value.includes("Cargo yara-x "),
  );
  await page.screenshot({ path: out + "/licenses.png" });
  await search.blur();
  await page.keyboard.press("Control+,");
  await page.locator(".settings").first().waitFor();
  await page.screenshot({ path: out + "/settings.png" });
  assert.deepEqual(errors, []);
  console.info(
    "Bundled WebView2 home, local licenses and settings passed.",
    page.url(),
  );
} finally {
  if (browser) await browser.close();
  child.kill();
}
