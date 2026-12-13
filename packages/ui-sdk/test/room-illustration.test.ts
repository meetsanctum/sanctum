import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { roomArtworks } from "@meetsanctum/app-sdk";
import { build } from "vite";
import { expect, it } from "vitest";

// CHROME_BIN selects a Chromium browser on machines with a custom install.
const browser =
  process.env.CHROME_BIN ??
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].find(existsSync);

it.skipIf(!browser)(
  "draws every room artwork and updates its lighting in a browser",
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "sanctum-room-artwork-"));
    try {
      const built = await build({
        configFile: false,
        logLevel: "silent",
        define: { "process.env.NODE_ENV": JSON.stringify("production") },
        oxc: { jsx: { runtime: "automatic", development: false } },
        build: {
          write: false,
          lib: {
            entry: join(import.meta.dirname, "room-illustration-browser.tsx"),
            name: "RoomIllustrationTest",
            formats: ["iife"],
          },
        },
      });
      const output = Array.isArray(built) ? built[0]! : built;
      if (!("output" in output)) throw new Error("Expected a browser bundle");
      const script = output.output.find((file) => file.type === "chunk")!;
      const page = join(dir, "index.html");
      await writeFile(
        page,
        `<!doctype html><body><script>${script.code.replaceAll("</script", "<\\/script")}</script>`,
      );
      const { stdout } = await promisify(execFile)(
        browser!,
        [
          "--headless",
          "--disable-gpu",
          "--force-device-scale-factor=1",
          "--window-size=800,600",
          `--user-data-dir=${join(dir, "profile")}`,
          "--no-first-run",
          "--no-default-browser-check",
          "--dump-dom",
          `file://${page}`,
        ],
        { timeout: 30_000, maxBuffer: 2 * 1024 * 1024 },
      );
      expect(stdout.match(/<pre id="result">(.*?)<\/pre>/s)?.[1]).toBe(
        `passed ${roomArtworks.length} artworks`,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
  60_000,
);
