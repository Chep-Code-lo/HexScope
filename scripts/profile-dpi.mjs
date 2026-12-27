// Resize only the debug host we started. No system DPI or display setting changes.
import { drive } from "./profile-host.mjs";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

const exe = resolve("target/debug/hexscope.exe");
await drive(
  { exe, label: process.argv[2] || "dpi" },
  async ({ child, page, save, out }) => {
    const results = [];
    for (const [width, height] of [
      [1366, 768],
      [1536, 864],
      [1920, 1080],
      [1920, 1200],
      [2560, 1440],
    ]) {
      // Window sizes are client-area dimensions. Decorations use additional pixels.
      const native = JSON.parse(
        execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            `
      $ErrorActionPreference="Stop"
      Add-Type -Path scripts/BenchmarkWindow.cs
      $owner=Get-Process -Id ${child.pid}
      $rect=[HexScopeBenchmarkWindow]::Measure($owner,0,0,$false)
      $w=${width}+$rect[0]-$rect[5]
      $h=${height}+$rect[1]-$rect[6]
      if($w -le $rect[3] -and $h -le $rect[4]){
        [void][HexScopeBenchmarkWindow]::Measure($owner,$w,$h,$true)
        Start-Sleep -Milliseconds 400
      }
      ConvertTo-Json -Compress -InputObject ([HexScopeBenchmarkWindow]::Measure($owner,0,0,$false))
    `,
          ],
          { encoding: "utf8", windowsHide: true },
        ),
      );
      const record = { width, height, native, views: [] };
      results.push(record);
      if (native[5] !== width || native[6] !== height) {
        record.skipped = "Not enough display area including resize frame";
        continue;
      }
      const shot = async (name, selector) => {
        await page.locator(selector).first().waitFor();
        await page.evaluate(() => paint());
        const data = await page.evaluate(() => {
          const geometry = (selector) =>
            [...document.querySelectorAll(selector)].map((e) => {
              const { x, y, width, height } = e.getBoundingClientRect();
              return [x, y, width, height];
            });
          return {
            width: innerWidth,
            height: innerHeight,
            scale: devicePixelRatio,
            overflow: Math.max(
              0,
              document.documentElement.scrollWidth - innerWidth,
              document.documentElement.scrollHeight - innerHeight,
            ),
            panels: geometry(
              ".shell,header,.tabs,.pane,.rightwrap,.botwrap,footer,footer button,[role=dialog],[role=menu]",
            ),
            focus: document.activeElement?.tagName,
          };
        });
        record.views.push({ name, ...data });
        await save("matrix", results);
        assert.equal(data.width, width);
        assert.equal(data.height, height);
        assert.equal(data.scale, native[2] / 96);
        assert.equal(data.overflow, 0);
        for (const [x, y, w, h] of data.panels) {
          assert.ok(
            w > 0 &&
              h > 0 &&
              x >= -1 &&
              y >= -1 &&
              x + w <= width + 1 &&
              y + h <= height + 1,
            JSON.stringify({ name, x, y, w, h }),
          );
        }
        await page.screenshot({
          path: resolve(out, width + "-" + name + ".png"),
        });
      };
      await page.evaluate(async () => {
        s.layout.setState({ ...s.layout.getInitialState() });
        s.go("home");
        await paint();
      });
      await shot("home", ".actions");
      await page.evaluate(async () => {
        await s.open(false, keys[0]);
        s.go("hex");
        s.layout.setState({ bottom: 130, right: 284 });
      });
      await shot("hex", ".hexrow [data-at]");
      await page
        .locator('.hexrow [data-at="0"]')
        .first()
        .click({ button: "right" });
      await shot("menu", '[role="menu"]');
      await page.keyboard.press("Escape");
      await page.evaluate(() => s.layout.setState({ split: "horizontal" }));
      await shot("split", ".split .hexscroll");
      await page.evaluate(() => s.go("reports"));
      await shot("reports", ".pane h2");
      await page.keyboard.press("Control+,");
      await shot("settings", ".settings");
      await page.keyboard.press("Control+Shift+p");
      await shot("palette", '[role="dialog"] input');
      await page.keyboard.press("Escape");
      await page.locator('[role="dialog"]').waitFor({ state: "detached" });
      await page.evaluate(() => closeTabs());
    }
    await save("matrix", results);
    console.info(
      results.map((r) => [
        r.width,
        r.height,
        r.native[2],
        r.views.length,
        r.skipped,
      ]),
    );
    assert.ok(results.some((r) => r.views.length));
  },
);
