// Only the isolated audit build can run. Production packages are inspected as data.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { basename, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

assert.equal(process.platform, "win32", "Windows and WebView2 required.");
const root = fileURLToPath(new URL("../", import.meta.url));
const profile = resolve(root, ".local/phase2");
const flags = process.argv.slice(2);
assert(
  flags.every((flag) => ["--static", "--final", "--production"].includes(flag)),
);
const production = flags.includes("--production");
assert(
  !production || (flags.includes("--static") && !flags.includes("--final")),
  "Use --production only with --static. Never launch against the production database.",
);
const build = production
  ? "production"
  : flags.includes("--final")
    ? "final"
    : "after";
const release = production
  ? join(root, "target/phase2-release")
  : join(profile, build + "-release");
const exe = join(release, "hexscope.exe");
const config = JSON.parse(
  await readFile(join(root, "src-tauri/tauri.conf.json"), "utf8"),
);
const version = config.version;
const setup = join(release, "bundle/nsis", `HexScope_${version}_x64-setup.exe`);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const notices = await readFile(join(root, "docs/licenses/third-party.txt"));

async function packageInfo(file, installer) {
  assert.equal((await realpath(file)).toLowerCase(), file.toLowerCase());
  const data = await readFile(file);
  const pe = data.readUInt32LE(60);
  assert.equal(data.toString("ascii", 0, 2), "MZ");
  assert.equal(data.readUInt32LE(pe), 0x4550);
  const machine = data.readUInt16LE(pe + 4);
  const info = JSON.parse(
    execFileSync(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "(Get-Item -LiteralPath $env:HEXSCOPE_VERIFIED_PACKAGE).VersionInfo | Select-Object ProductName,ProductVersion,FileVersion | ConvertTo-Json -Compress",
      ],
      {
        windowsHide: true,
        encoding: "utf8",
        env: { ...process.env, HEXSCOPE_VERIFIED_PACKAGE: file },
      },
    ),
  );
  assert.equal(info.ProductName, "HexScope");
  assert.equal(info.ProductVersion, version);
  assert.equal(info.FileVersion, version);
  const result = {
    file: basename(file),
    bytes: data.length,
    sha256: hash(data),
    machine,
    ...info,
  };
  if (installer) {
    assert(data.includes(Buffer.from("NullsoftInst")), "Missing NSIS marker");
    return result;
  }
  assert.equal(machine, 0x8664);
  const auditId = "app.hexscope.audit";
  assert.notEqual(config.identifier, auditId);
  assert(
    data.includes(Buffer.from(production ? config.identifier : auditId)),
    "The executable does not have the expected application identifier.",
  );
  assert(
    !data.includes(Buffer.from(production ? auditId : config.identifier)),
    "Unexpected application identifier.",
  );
  result.debugMarkers = [
    "HEXSCOPE_PROFILE_IPC",
    "HSIPC",
    "HEXSCOPE_TEST_PROFILE",
    "x-hexscope-profile",
  ].filter((text) =>
    ["utf8", "utf16le"].some((encoding) =>
      data.includes(Buffer.from(text, encoding)),
    ),
  );
  assert.deepEqual(result.debugMarkers, [], "Debug probe found in release.");
  const icon = await readFile(join(root, "src-tauri/icons/icon.ico"));
  assert.equal(icon.readUInt16LE(2), 1);
  result.iconSizes = [];
  for (let i = 0; i < icon.readUInt16LE(4); i++) {
    const entry = 6 + i * 16;
    const from = icon.readUInt32LE(entry + 12);
    const to = from + icon.readUInt32LE(entry + 8);
    assert(
      to > from && to <= icon.length && data.includes(icon.subarray(from, to)),
    );
    result.iconSizes.push(icon[entry] || 256);
  }
  assert(result.iconSizes.includes(32) && result.iconSizes.includes(256));
  return result;
}

const summary = {
  build,
  host: await packageInfo(exe, false),
  installer: await packageInfo(setup, true),
  noticesSha256: hash(notices),
  webviewInstallMode: config.bundle.windows.webviewInstallMode.type,
  runs: [],
};
assert.equal(summary.webviewInstallMode, "skip");
assert.match(config.app.security.csp, /font-src 'self';/);
assert.match(
  config.app.security.csp,
  /connect-src 'self' ipc: http:\/\/ipc\.localhost;/,
);
console.info(JSON.stringify(summary));
if (production || flags.includes("--static")) process.exit(0);

// Avoid competing for the same audit database or disturbing the idle benchmark.
const statusBytes = await readFile(join(profile, `idle-${build}.status`)).catch(
  (e) => {
    if (e.code !== "ENOENT" || build === "final") throw e;
  },
);
if (statusBytes) {
  const status = statusBytes
    .toString(statusBytes[0] === 0xff ? "utf16le" : "utf8")
    .trim();
  assert.equal(status, "idle 0", "Finish the isolated idle measurement first.");
}
const out = await mkdtemp(join(profile, "verify-release-"));
console.info("Results:", basename(out));
const store = () =>
  writeFile(join(out, "verification.json"), JSON.stringify(summary, null, 2));
await store();

async function freePort() {
  const server = createServer();
  await new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", ok);
  });
  const { port } = server.address();
  await new Promise((ok, fail) =>
    server.close((error) => (error ? fail(error) : ok())),
  );
  return port;
}

function local(url) {
  const { protocol, hostname, port } = new URL(url);
  return (
    ["data:", "ipc:", "tauri:", "asset:", "about:"].includes(protocol) ||
    (["http:", "https:"].includes(protocol) &&
      !port &&
      ["tauri.localhost", "ipc.localhost"].includes(hostname))
  );
}

const navButton = (page, name) =>
  page.locator("nav").getByRole("button", { name });
const settings = async (page) => {
  await navButton(page, /^(Settings|Cài đặt)$/).click();
  await page.locator(".settings").first().waitFor();
};
const choices = (page) => [
  page.locator('.settings select:has(option[value="vi"])'),
  page.locator('.settings select:has(option[value="dark"])'),
];
async function readSettings(page) {
  await settings(page);
  const [lang, theme] = choices(page);
  return { lang: await lang.inputValue(), theme: await theme.inputValue() };
}
async function apply(page, values) {
  await settings(page);
  const [language, appearance] = choices(page);
  await language.selectOption(values.lang);
  await appearance.selectOption(values.theme);
  await page.waitForFunction(
    ({ lang, theme }) =>
      document.documentElement.lang === lang &&
      document.documentElement.dataset.theme === theme,
    values,
  );
  await navButton(
    page,
    values.lang === "vi" ? /^Cài đặt$/ : /^Settings$/,
  ).waitFor();
}
async function verifyNotices(page) {
  await navButton(page, /^(About|Giới thiệu)$/).click();
  await page.locator("details summary").waitFor();
  const response = page.waitForResponse((r) =>
    /\/third-party-[^/]+\.txt$/.test(r.url()),
  );
  await page.locator("details summary").click();
  const loaded = await response;
  assert(loaded.ok() && local(loaded.url()));
  // CDP can transcode text/plain response bodies. Hash the exact bytes that
  // fetch exposes to the release WebView, then exercise the rendered text.
  const archive = await page.evaluate(async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw Error("Cannot read bundled notices");
    const data = await response.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", data);
    return {
      bytes: data.byteLength,
      sha256: Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join(""),
    };
  }, loaded.url());
  assert.equal(archive.bytes, notices.length);
  assert.equal(archive.sha256, summary.noticesSha256);
  const input = page.locator('details input[type="search"]');
  const terms = [
    "Cargo yara-x ",
    "Cargo capstone ",
    "Cargo tauri ",
    "npm react ",
    "npm @fontsource-variable/inter ",
    "npm @fontsource-variable/jetbrains-mono ",
  ];
  for (const term of terms) {
    await input.fill(term);
    await page.waitForFunction(
      (needle) =>
        document.querySelector("details textarea")?.value.includes(needle),
      term,
    );
  }
  assert(await page.locator("details textarea").evaluate((el) => el.readOnly));
  return { ...archive, terms };
}
async function resources(page) {
  return page.evaluate(async () => {
    const families = ["Inter Variable", "JetBrains Mono Variable"];
    const fonts = [];
    for (const family of families) {
      const faces = await document.fonts.load(
        `13px "${family}"`,
        "HexScope Tiếng Việt 012345",
      );
      fonts.push({
        family,
        count: faces.length,
        loaded: faces.every((v) => v.status === "loaded"),
      });
    }
    await document.fonts.ready;
    const entries = performance.getEntriesByType("resource").map((v) => v.name);
    const images = Array.from(document.images);
    await Promise.all(images.map((image) => image.decode()));
    return {
      fonts,
      entries,
      logo: images.some((img) => img.naturalWidth > 0 && img.naturalHeight > 0),
      title: document.title,
      language: document.documentElement.lang,
      theme: document.documentElement.dataset.theme,
      background: getComputedStyle(document.documentElement)
        .getPropertyValue("--bg")
        .trim(),
      scheme: getComputedStyle(document.documentElement).colorScheme,
    };
  });
}

let original,
  changed,
  needsRestore = false;
async function run(index) {
  assert.equal(hash(await readFile(exe)), summary.host.sha256);
  const port = await freePort();
  const child = spawn(exe, [], {
    windowsHide: true,
    stdio: "ignore",
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      WEBVIEW2_USER_DATA_FOLDER: join(out, "profile-" + index),
    },
  });
  const exit = new Promise((ok, fail) => {
    child.once("exit", (code, signal) => ok({ code, signal }));
    child.once("error", fail);
  });
  const results = { index, errors: [], external: [] };
  summary.runs.push(results);
  let browser;
  try {
    for (let i = 0; i < 60 && !browser; i++) {
      if (child.exitCode !== null) throw Error("Isolated host exited early.");
      await delay(200);
      try {
        browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, {
          timeout: 800,
        });
      } catch {
        // The debug endpoint becomes available during WebView2 startup.
      }
    }
    assert(browser, "Cannot connect to the audit WebView2.");
    const context = browser.contexts()[0];
    const page =
      context.pages()[0] ??
      (await context.waitForEvent("page", { timeout: 10000 }));
    page.setDefaultTimeout(15000);
    const observe = (url) => {
      if (!local(url)) results.external.push(new URL(url).origin);
    };
    context.on("request", (request) => observe(request.url()));
    page.on("websocket", (socket) => observe(socket.url()));
    page.on("pageerror", (error) => results.errors.push(error.name));
    page.on("response", (response) => {
      if (response.status() >= 400)
        results.errors.push("HTTP " + response.status());
    });
    await page.locator(".shell").waitFor();
    assert.equal(new URL(page.url()).hostname, "tauri.localhost");
    assert(local(page.url()));
    if (index === 3) {
      // Observe the complete entry load, including requests before the shell mounts.
      await context.route(
        (url) => !local(url.href),
        (route) => route.abort(),
      );
      // WebView2's custom scheme does not always expose navigation responses
      // through CDP. Read the exact same main resource via the renderer as well.
      const initialCsp = await page.evaluate(async () => {
        const response = await fetch(location.href, { cache: "no-store" });
        if (!response.ok) throw Error("Bundled index is unavailable");
        return response.headers.get("content-security-policy");
      });
      await page.reload({ waitUntil: "load" });
      const csp =
        initialCsp ??
        (await page.evaluate(
          () =>
            document.querySelector(
              'meta[http-equiv="Content-Security-Policy" i]',
            )?.content,
        ));
      results.csp = csp;
      assert.match(csp, /default-src 'self'/);
      assert.match(csp, /font-src 'self'/);
      assert.match(csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost;/);
      assert.doesNotMatch(csp, /(?:https?:\/\/(?!ipc\.localhost)|\*\.)/);
      await page.locator(".shell").waitFor();
    }
    results.webview = browser.version();
    results.origin = new URL(page.url()).origin;
    const expected = index === 2 ? changed : index === 3 ? original : null;
    if (index === "restore") await apply(page, original);
    if (expected) {
      await page.waitForFunction(
        ({ lang, theme }) =>
          document.documentElement.lang === lang &&
          document.documentElement.dataset.theme === theme,
        expected,
      );
    }
    await navButton(page, /^(Home|Trang chủ)$/).click();
    await page.locator(".actions").waitFor();
    assert.equal(await page.locator("header .ver").innerText(), "v" + version);
    const assets = await resources(page);
    for (const url of assets.entries) observe(url);
    const paths = assets.entries
      .filter(
        (url) => local(url) && new URL(url).hostname === "tauri.localhost",
      )
      .map((url) => new URL(url).pathname);
    assert.equal(assets.title, "HexScope");
    assert(
      assets.logo &&
        assets.fonts.every((font) => font.count > 0 && font.loaded),
    );
    assert(paths.some((path) => path.endsWith(".js")));
    assert(paths.some((path) => path.endsWith(".css")));
    for (const family of ["inter", "jetbrains-mono"]) {
      for (const charset of ["latin", "vietnamese"]) {
        assert(
          paths.some(
            (path) =>
              path.includes(`/${family}-${charset}-`) &&
              path.endsWith(".woff2"),
          ),
        );
      }
    }
    delete assets.entries;
    results.assets = { ...assets, paths };
    if (assets.theme !== "system") assert.equal(assets.scheme, assets.theme);
    await page.screenshot({ path: join(out, "home-" + index + ".png") });
    const actual = await readSettings(page);
    results.settings = actual;
    if (expected) assert.deepEqual(actual, expected);
    if (index === 1) {
      original = actual;
      changed = {
        lang: actual.lang === "vi" ? "en" : "vi",
        theme: actual.theme === "light" ? "dark" : "light",
      };
      results.licenses = await verifyNotices(page);
      await page.screenshot({ path: join(out, "licenses.png") });
      needsRestore = true;
      await apply(page, changed);
    } else if (index === 2) {
      await apply(page, original);
    }
    assert.deepEqual(results.external, []);
    assert.deepEqual(results.errors, []);
    assert.equal(await page.locator('.error, [role="alertdialog"]').count(), 0);
    const close = page
      .locator("header .win")
      .getByRole("button", { name: /^(Close|Đóng)$/ });
    await close.click({ noWaitAfter: true }).catch((e) => {
      if (!page.isClosed()) throw e;
    });
    results.exit = await Promise.race([
      exit,
      delay(12000, null, { ref: false }),
    ]);
    assert.deepEqual(results.exit, { code: 0, signal: null });
    if (index === 2 || index === "restore") needsRestore = false;
    console.info("Verified", index, actual);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await exit;
    }
    await store();
  }
}

try {
  for (const i of [1, 2, 3]) await run(i);
  summary.restored = true;
  await store();
} finally {
  if (needsRestore) await run("restore");
}
