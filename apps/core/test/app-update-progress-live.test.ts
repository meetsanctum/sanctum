import { defineApp, toStaticManifest } from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";

import { createAppVersions } from "../src/app-host/versions.js";
import { base } from "./app-apart-support.js";
import { openLive } from "./devices-support.js";
import { claimed, deferredDelivery, get, testCore } from "./support.js";

it("reports the same update batch to a new request and a connected client", async () => {
  const first = "sanctum.example";
  const second = "sanctum.example.second";
  const start = deferredDelivery();
  const staging = deferredDelivery();
  const apps = [first, second].map((id) =>
    defineApp({
      ...base,
      id,
      version: "2.0.0",
      permissions: [],
      actions: [],
      start: () => start.promise,
    }),
  );
  const before = await testCore();
  const owner = await claimed(before);
  const versions = createAppVersions(before.db);
  for (const app of apps)
    versions.started({ ...toStaticManifest(app), version: "1.0.0" });
  await before.stop();

  const core = await testCore({
    dataDir: before.dataDir,
    apps: apps.map((app) => ({ app, origin: "official" })),
    staged: staging.promise,
  });
  let live: Awaited<ReturnType<typeof openLive>> | undefined;
  const messages = () =>
    live?.messages.filter(({ type }) => type === "apps.updating") ?? [];
  const snapshot = () => get(core, "/api/apps/updating", owner);
  try {
    live = await openLive(core, owner.token);
    staging.resolve();
    await vi.waitFor(() =>
      expect(messages().at(-1)?.progress, core.logs.join("\n")).toMatchObject({
        done: 0,
      }),
    );
    const progress = (await snapshot()).json().progress;
    expect(progress).toEqual(messages().at(-1)?.progress);
    expect(progress).toEqual({
      apps: expect.arrayContaining([first, second]),
      done: 0,
    });
    expect(progress.apps).toHaveLength(2);

    start.resolve();
    await vi.waitFor(() => expect(messages().at(-1)?.progress).toBeNull());
    expect((await snapshot()).json()).toEqual({ progress: null });
  } finally {
    staging.resolve();
    start.resolve();
    live?.socket.terminate();
  }
});
