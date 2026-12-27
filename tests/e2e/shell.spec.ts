import { test, expect } from "@playwright/test";
for (const [width, height] of [
  [900, 600],
  [1093, 614],
  [1366, 768],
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
