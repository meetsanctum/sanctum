import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const site = join(import.meta.dirname, "..");
const app = join(site, "src/app");

describe("the site's build", () => {
  it("is built again when a brand file it shows changes", () => {
    // Turbo reuses a cached build unless an input changed, and files outside
    // the site's folder are inputs only where turbo.json names them.
    const imported = new Set<string>();
    for (const file of readdirSync(app, { recursive: true })) {
      if (!/\.tsx?$/.test(String(file))) continue;
      const source = readFileSync(join(app, String(file)), "utf8");
      for (const match of source.matchAll(/"@meetsanctum\/brand\/([^"]+)"/g))
        imported.add(match[1]!);
    }
    const turbo = JSON.parse(readFileSync(join(site, "turbo.json"), "utf8"));
    const inputs: string[] = turbo.tasks.build.inputs;
    expect(imported.size).toBeGreaterThan(0);
    for (const file of imported)
      expect(inputs).toContain(`$TURBO_ROOT$/assets/brand/${file}`);
  });
});
