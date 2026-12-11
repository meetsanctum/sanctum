import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { RoadmapList } from "../src/app/roadmap/roadmap-list";

it("wraps product chips onto multiple desktop rows without overflowing", () => {
  const products = Array.from({ length: 16 }, (_, i) => ({
    name: `Example product ${i + 1}`,
    color: "#9b7ede",
  }));
  const markup = renderToStaticMarkup(
    <div className="page">
      <main className="roadmap">
        <RoadmapList items={[]} products={products} show="all" product={null} />
      </main>
    </div>,
  );
  const css = ["globals.css", "navigation.css", "roadmap/roadmap.css"]
    .map((file) =>
      readFileSync(join(import.meta.dirname, "../src/app", file), "utf8"),
    )
    .join("\n");
  const directory = mkdtempSync(join(tmpdir(), "roadmap-layout-"));
  try {
    const file = join(directory, "index.html");
    writeFileSync(
      file,
      `<!doctype html><html><head><style>${css}</style></head><body>
        ${markup}
        <script>
          const chips = document.querySelector('.chips');
          const filter = document.querySelector('.roadmap-filters').getBoundingClientRect();
          const rects = [...chips.querySelectorAll('.chip')].map(chip => chip.getBoundingClientRect());
          const result = document.createElement('output');
          result.id = 'layout';
          result.textContent = JSON.stringify({
            viewport: innerWidth,
            count: rects.length,
            rows: new Set(rects.map(rect => rect.top)).size,
            visible: rects.every(rect => rect.width > 0 && rect.height > 0),
            fits: rects.every(rect => rect.left >= filter.left && rect.right <= filter.right + 1),
            scrollWidth: chips.scrollWidth,
            clientWidth: chips.clientWidth
          });
          document.body.append(result);
        </script>
      </body></html>`,
    );
    const chrome =
      process.env.CHROME_BIN ??
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : "google-chrome");
    const html = execFileSync(
      chrome,
      [
        "--headless",
        "--no-sandbox",
        "--disable-gpu",
        `--user-data-dir=${join(directory, "profile")}`,
        "--window-size=1100,900",
        "--dump-dom",
        pathToFileURL(file).href,
      ],
      { encoding: "utf8", timeout: 20_000, stdio: ["ignore", "pipe", "pipe"] },
    );
    const result = html.match(/<output id="layout">([^<]+)<\/output>/)?.[1];
    expect(result).toBeDefined();
    const layout = JSON.parse(result!);
    expect(layout.viewport).toBeGreaterThan(720);
    expect(layout.count).toBe(products.length + 1);
    expect(layout.visible).toBe(true);
    expect(layout.rows).toBeGreaterThan(1);
    expect(layout.fits).toBe(true);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}, 30_000);
