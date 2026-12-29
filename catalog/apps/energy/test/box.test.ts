import { emptyHome, startBox } from "@meetsanctum/app-testkit/box";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));

it("runs as a box's bundle", async () => {
  const box = await startBox({
    packageDir,
    entry: "src/index.ts",
    // Energy works out dates with Intl, which a box doesn't have.
    intl: true,
    calls: emptyHome(),
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    expect(box.migrations()).toBe(2);
    expect(
      await box.core.call({
        kind: "action",
        action: "energy.overview",
        input: {},
      }),
    ).toMatchObject({ ok: true, value: { revision: 0, entries: [] } });
    // Energy follows no events, so one reaches no handler.
    expect(
      await box.core.call({
        kind: "event",
        event: { name: "settings.changed", settings: {} } as never,
      }),
    ).toEqual({ ok: true });

    expect(await box.finish()).toEqual({ code: 0, reason: "Stopped" });
    expect(box.core.violations).toEqual([]);
    expect(box.core.refused).toEqual([]);
  } finally {
    await box.close();
  }
}, 30_000);
