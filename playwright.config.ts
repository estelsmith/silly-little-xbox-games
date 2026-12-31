import { defineConfig, devices } from "@playwright/test";

function readEnvPath(name: string, fallback: string): string {
  const value = process.env[name]?.trim();
  return value !== undefined && value.length > 0 ? value : fallback;
}

const parsedPort = Number.parseInt(process.env["PLAYWRIGHT_PORT"] ?? "", 10);
const PREVIEW_PORT = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 4180;
const BASE_URL = `http://127.0.0.1:${String(PREVIEW_PORT)}`;
const OUT_DIR = readEnvPath("PLAYWRIGHT_OUT_DIR", "dist-e2e");
const OUTPUT_DIR = readEnvPath("PLAYWRIGHT_OUTPUT_DIR", "test-results");
const REPORT_DIR = readEnvPath("PLAYWRIGHT_REPORT_DIR", "playwright-report");

const chromiumArgs = ["--autoplay-policy=no-user-gesture-required"];
if (process.env["PLAYWRIGHT_GPU"]?.trim().toLowerCase() === "metal") {
  chromiumArgs.push("--use-gl=angle", "--use-angle=metal");
}

export default defineConfig({
  testDir: "./e2e",
  outputDir: OUTPUT_DIR,
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: REPORT_DIR }]],
  use: {
    baseURL: BASE_URL,
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    trace: "retain-on-failure",
  },
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.015,
      threshold: 0.2,
    },
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 720 },
        deviceScaleFactor: 1,
        launchOptions: {
          args: chromiumArgs,
        },
      },
    },
  ],
  webServer: {
    command: `yarn preview --outDir ${JSON.stringify(OUT_DIR)} --host 127.0.0.1 --port ${String(PREVIEW_PORT)} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
