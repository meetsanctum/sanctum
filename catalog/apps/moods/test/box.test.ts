import { emptyHome, startBox } from "@meetsanctum/app-testkit/box";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const packageDir = fileURLToPath(new URL("..", import.meta.url));

const light = {
  id: "light-1",
  name: "Desk light",
  roomId: "office",
  driverName: "Desk light",
  type: "light",
  availability: "online",
  lastSeenAt: null,
  firmware: null,
  probe: false,
  capabilities: [
    {
      id: "light",
      kind: "light",
      features: { brightness: true },
      state: { on: true, brightness: 60 },
      observed: { on: true, brightness: 60 },
    },
  ],
};

it("runs as a box's bundle", async () => {
  const home = emptyHome();
  const box = await startBox({
    packageDir,
    entry: "src/index.ts",
    // Moods works out times with Intl, which a box doesn't have.
    intl: true,
    calls: {
      ...home,
      places: async () => ({
        ...(await home.places!()),
        rooms: [{ id: "office", name: "Office", floorId: null }],
      }),
      devices: async () => [light] as never,
    },
  });
  try {
    expect(await box.boot()).toEqual({ ok: true });
    expect(box.migrations()).toBe(11);

    // A new mood gets a random id and goes through a database transaction.
    const created = await box.core.call({
      kind: "action",
      action: "moods.createMood",
      input: {
        roomId: "office",
        name: "Reading",
        lights: [
          {
            device: "light-1",
            capability: "light",
            state: { on: true, brightness: 40 },
          },
        ],
      },
    });
    expect(created).toMatchObject({
      ok: true,
      value: { id: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-4/) },
    });
    expect(
      await box.core.call({
        kind: "event",
        event: { name: "permissions.changed" } as never,
      }),
    ).toEqual({ ok: true });

    expect(await box.finish()).toEqual({ code: 0, reason: "Stopped" });
    expect(box.core.violations).toEqual([]);
    expect(box.core.refused).toEqual([]);
  } finally {
    await box.close();
  }
}, 30_000);
