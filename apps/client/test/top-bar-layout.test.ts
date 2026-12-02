import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { build } from "vite";
import { expect, it } from "vitest";

// CI's Chrome, or a local Chrome/Chromium executable named by this variable.
const chrome =
  process.env.SANCTUM_LAYOUT_CHROME ??
  ["/usr/bin/google-chrome", "/usr/bin/chromium"].find(existsSync);

it.runIf(!!chrome)(
  "fits both app views and the page action on a phone",
  async () => {
    const scratch = mkdtempSync(join(tmpdir(), "sanctum-top-bar-"));
    try {
      await build({
        logLevel: "error",
        base: "./",
        build: {
          outDir: scratch,
          rolldownOptions: {
            input: fileURLToPath(
              new URL("./top-bar-layout-fixture.html", import.meta.url),
            ),
          },
        },
      });
      const page = join(scratch, "index.html");
      // The frame fixes the viewport even if Chrome enforces a minimum window width.
      writeFileSync(
        page,
        `<!doctype html><pre></pre>
        <iframe width="390" height="640" src="test/top-bar-layout-fixture.html"
          onload="document.querySelector('pre').textContent = this.contentDocument.querySelector('pre').textContent">
        </iframe>`,
      );
      const { stdout, stderr } = await promisify(execFile)(
        chrome!,
        [
          "--headless",
          "--no-sandbox",
          "--disable-gpu",
          "--allow-file-access-from-files",
          ...(process.platform === "darwin"
            ? ["--single-process", "--in-process-gpu"]
            : []),
          `--user-data-dir=${join(scratch, "profile")}`,
          "--dump-dom",
          pathToFileURL(page).href,
        ],
        { timeout: 15_000 },
      );
      const report = /<pre>(.+)<\/pre>/.exec(stdout)?.[1];
      expect(
        report,
        `The page reports its layout and button presses.\n${stdout.slice(-800)}\n${stderr.slice(-800)}`,
      ).toBeDefined();
      expect(JSON.parse(report!)).toEqual({
        viewport: 390,
        appNameTruncates: true,
        settingsLabelFits: true,
        switchReachable: true,
        editReachable: true,
        bothViewsSelectable: true,
        editPressed: true,
      });
    } finally {
      rmSync(scratch, { force: true, recursive: true });
    }
  },
  30_000,
);
