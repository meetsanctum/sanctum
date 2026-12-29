import { emptyHome, startBox } from "@meetsanctum/app-testkit/box";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const location = {
  latitude: 47.3769,
  longitude: 8.5417,
  elevation: null,
  timeZone: "Europe/Zurich",
};

it("runs as a box's bundle", async () => {
  let where: typeof location | null = null;
  const asked: string[] = [];
  const box = await startBox({
    packageDir,
    entry: "src/index.ts",
    // Weather works out days and times with Intl, which a box doesn't have.
    intl: true,
    calls: {
      ...emptyHome(),
      permissions: async () => ["places.location", "net:api.open-meteo.com"],
      location: async () => where,
      fetch: async ({ url }) => {
        asked.push(url);
        return { status: 500, headers: {}, body: "" };
      },
    },
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    expect(box.migrations()).toBe(2);
    // Weather declares no actions, so one is refused.
    expect(
      await box.core.call({ kind: "action", action: "weather.none" }),
    ).toMatchObject({ ok: false, code: "not_found" });

    where = location;
    expect(
      await box.core.call({
        kind: "event",
        event: { name: "location.changed", location } as never,
      }),
    ).toEqual({ ok: true });
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]).toMatch(
      /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=47\.3769&longitude=8\.5417&/,
    );

    expect(await box.finish()).toEqual({ code: 0, reason: "Stopped" });
    expect(box.core.violations).toEqual([]);
    expect(box.core.refused).toEqual([]);
  } finally {
    await box.close();
  }
}, 30_000);
