import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";

// Exercise the real grid, font fitting and scrolling in Chrome. CHROME_BIN
// selects another installation; GitHub's Linux runner provides google-chrome.
const chrome =
  process.env.CHROME_BIN ??
  [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ].find(existsSync);
let directory: string;

beforeAll(async () => {
  if (!chrome)
    throw new Error("Install Chrome or set CHROME_BIN for layout tests.");
  directory = await mkdtemp(join(tmpdir(), "sanctum-veil-layout-"));
  await build({
    root: fileURLToPath(new URL("..", import.meta.url)),
    base: "./",
    logLevel: "silent",
    build: {
      outDir: join(directory, "page"),
      rollupOptions: { input: "test/fixtures/veil-layout.html" },
    },
  });
}, 30_000);

afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true });
});

type Layout = {
  height: number;
  titleTop: number;
  titleMiddle: number;
  buttonBottomBefore: number;
  buttonTopAfter: number;
  buttonBottomAfter: number;
  scrollTop: number;
  overflow: number;
  actionReachable: boolean;
};

async function layout(width: number, height: number): Promise<Layout> {
  const profile = await mkdtemp(join(directory, "chrome-"));
  const { stdout } = await promisify(execFile)(
    chrome!,
    [
      "--headless",
      "--disable-gpu",
      "--no-first-run",
      "--allow-file-access-from-files",
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      "--virtual-time-budget=5000",
      "--dump-dom",
      pathToFileURL(join(directory, "page/test/fixtures/veil-layout.html"))
        .href,
    ],
    { timeout: 15_000, maxBuffer: 1024 * 1024 },
  );
  const result = /<pre id="layout-result">([^<]+)<\/pre>/.exec(stdout)?.[1];
  expect(
    result,
    "the browser renders the veil and reports its layout",
  ).toBeDefined();
  return JSON.parse(result!) as Layout;
}

it("centres the title with its explanation and reachable action below", async () => {
  const result = await layout(1024, 900);
  expect(Math.abs(result.titleMiddle - result.height / 2)).toBeLessThan(1);
  expect(result.overflow).toBe(0);
  expect(result.buttonBottomBefore).toBeLessThanOrEqual(result.height);
  expect(result.actionReachable).toBe(true);
});

it("scrolls to a reachable action when the explanation cannot fit on a short screen", async () => {
  const result = await layout(390, 180);
  expect(result.titleTop).toBeGreaterThanOrEqual(0);
  expect(result.overflow).toBeGreaterThan(0);
  expect(result.buttonBottomBefore).toBeGreaterThan(result.height);
  expect(result.scrollTop).toBeGreaterThan(0);
  expect(result.buttonTopAfter).toBeGreaterThanOrEqual(0);
  expect(result.buttonBottomAfter).toBeLessThanOrEqual(result.height);
  expect(result.actionReachable).toBe(true);
});
