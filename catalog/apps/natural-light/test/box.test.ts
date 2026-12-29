import { emptyHome, startBox } from "@meetsanctum/app-testkit/box";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));

it("runs as a box's bundle", async () => {
  const box = await startBox({
    packageDir,
    entry: "src/index.ts",
    // Natural Light works out sun times with Intl, which a box doesn't have.
    intl: true,
    calls: {
      ...emptyHome(),
      location: async () => ({
        latitude: 47.3769,
        longitude: 8.5417,
        elevation: null,
        timeZone: "Europe/Zurich",
      }),
    },
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    expect(box.migrations()).toBe(7);
    expect(
      await box.core.call({
        kind: "action",
        action: "naturalLight.preview",
        input: {},
      }),
    ).toMatchObject({ ok: true, value: { timeZone: "Europe/Zurich" } });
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
