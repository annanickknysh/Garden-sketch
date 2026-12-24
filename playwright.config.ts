import { defineConfig } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Chromium из кеша Playwright (полный билд), если он есть; иначе — браузер по умолчанию
let executablePath: string | undefined;
const cache = path.join(os.homedir(), ".cache", "ms-playwright");
try {
  for (const d of fs.readdirSync(cache)) {
    if (!d.startsWith("chromium-")) continue;
    const c = path.join(cache, d, "chrome-linux64", "chrome");
    if (fs.existsSync(c)) executablePath = c;
  }
} catch {
  /* кеша нет — пусть Playwright ищет сам */
}

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4319",
    viewport: { width: 1200, height: 900 },
    serviceWorkers: "block",
    launchOptions: executablePath ? { executablePath } : {},
  },
  webServer: {
    command: "npm --prefix app run preview -- --port 4319 --host 127.0.0.1",
    url: "http://127.0.0.1:4319",
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
