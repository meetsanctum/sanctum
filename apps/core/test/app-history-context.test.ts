import { expect, it, vi } from "vitest";

import { createAppContexts } from "../src/app-host/contexts.js";
import type { InstalledApp } from "../src/app-host/installed.js";
import { createReadSnapshot } from "../src/app-host/snapshot.js";

it("restores history reads on the startup context when its snapshot is released", async () => {
  const statistics = vi.fn().mockReturnValue({ kept: true, fields: {} });
  const options = {
    people: { list: () => [] },
    places: { list: () => ({}), location: () => null, clock: () => ({}) },
    devices: { list: () => [] },
    entities: { list: () => [] },
    deviceHistory: { statistics },
    log() {},
  } as unknown as Parameters<typeof createAppContexts>[0];
  const snapshot = createReadSnapshot(options);
  const contexts = createAppContexts(options);
  const entry = {
    app: { id: "sanctum.example" },
    manifest: {},
    granted: ["devices.read:sensor", "history.read:sensor"],
  } as unknown as InstalledApp;
  const ctx = contexts.contextFor(
    entry,
    { kind: "app", id: entry.app.id },
    { ended: false, query: async () => ({}), end() {} },
    { snapshot },
  );
  const query = {
    device: "pipes",
    capability: "temperature",
    period: "5m" as const,
    from: "2026-12-12T00:00:00Z",
    to: "2026-12-12T01:00:00Z",
  };
  await expect(ctx.history.statistics(query)).rejects.toMatchObject({
    code: "forbidden",
  });
  expect(statistics).not.toHaveBeenCalled();
  snapshot.release();
  await expect(ctx.history.statistics(query)).resolves.toEqual({
    kept: true,
    fields: {},
  });
  expect(statistics).toHaveBeenCalledExactlyOnceWith(
    { kinds: new Set(["sensor"]) },
    { ...query, from: new Date(query.from), to: new Date(query.to) },
  );
  entry.granted = ["devices.read:sensor"];
  await expect(ctx.history.statistics(query)).rejects.toThrow(
    "history.read:sensor",
  );
  expect(statistics).toHaveBeenCalledTimes(1);
});
