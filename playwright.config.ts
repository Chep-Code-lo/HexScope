import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:1420",
    reuseExistingServer: true,
  },
  use: {
    baseURL: "http://localhost:1420",
    browserName: "chromium",
    channel: process.platform === "win32" ? "msedge" : undefined,
  },
});
