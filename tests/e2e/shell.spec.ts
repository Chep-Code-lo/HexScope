import { test, expect } from "@playwright/test";
for (const [width, height] of [
  [900, 600],
  [1093, 614],
  [1280, 720],
  [1366, 768],
  [1536, 864],
  [1920, 1080],
  [1920, 1200],
  [2560, 1440],
]) {
  test("offline shell " + width + "x" + height, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const failures: string[] = [];
    page.on("pageerror", (e) => failures.push(e.message));
    await page.goto("/");
    await expect(page.getByText("No recent files")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          "body,.desk,.home,.actions,.drop,footer,header",
        ),
      )
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.className),
    );
    expect(overflow).toEqual([]);
    await page.screenshot({
      path: ".local/browser/" + width + "-" + height + ".png",
    });
    await page.keyboard.press("Control+Shift+p");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+,");
    await page.getByLabel("Language").selectOption("vi");
    await page.getByLabel("Giao diện").selectOption("light");
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.screenshot({
      path: ".local/browser/settings-" + width + "-" + height + ".png",
      animations: "disabled",
    });
    expect(failures).toEqual([]);
  });
}
for (const scale of [1.25, 1.5]) {
  test.describe("Chromium device scale factor " + scale, () => {
    test.use({ deviceScaleFactor: scale, reducedMotion: "reduce" });
    for (const [width, height] of [
      [1280, 720],
      [1366, 768],
      [1536, 864],
      [1920, 1080],
      [1920, 1200],
      [2560, 1440],
    ]) {
      test(`desktop layout ${width}x${height}`, async ({ page }) => {
        await page.setViewportSize({
          width: Math.round(width / scale),
          height: Math.round(height / scale),
        });
        await page.goto("/");
        await expect(page.getByText("No recent files")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => devicePixelRatio)).toBeCloseTo(scale);
        const overflow = () =>
          page.evaluate(() =>
            Array.from(
              document.querySelectorAll(
                "body,.desk,.home,.actions,.drop,footer,header,.settings",
              ),
            )
              .filter((el) => el.scrollWidth > el.clientWidth + 1)
              .map((el) => el.className),
          );
        expect(await overflow()).toEqual([]);
        await page.keyboard.press("Control+Shift+p");
        const dialog = page.getByRole("dialog");
        await expect(dialog.getByRole("textbox")).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        await page.keyboard.press("Control+,");
        await page.getByLabel("Language").selectOption("vi");
        await expect(page.getByLabel("Giao diện")).toBeVisible();
        expect(await overflow()).toEqual([]);
      });
    }
  });
}
test("renderer without native authority shows a recoverable error", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("No recent files")).toBeVisible();
  await page.keyboard.press("Control+o");
  await expect(page.getByRole("dialog")).toContainText(
    "Desktop runtime required",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
test("system light uses legible primary text and traps palette shortcuts", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.getByText("No recent files")).toBeVisible();
  await page.keyboard.press("Control+,");
  await page.getByLabel("Theme").selectOption("system");
  await page
    .locator("nav")
    .getByRole("button", { name: "Home", exact: true })
    .click();
  const primary = page.locator(".actions .primary").first();
  await expect(primary).toHaveCSS("color", "rgb(255, 255, 255)");
  await page.keyboard.press("Control+Shift+p");
  const input = page.getByRole("dialog").getByRole("textbox");
  await input.fill("about");
  await input.press("Control+o");
  await expect(input).toHaveValue("about");
  await input.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
