import {
  defineApp,
  registerPermission,
  type MediaState,
} from "@meetsanctum/app-sdk";
import { expect, it, onTestFinished, vi } from "vitest";

import { base } from "./app-apart-support.js";
import { openLive } from "./devices-support.js";
import {
  claimed,
  deferredDelivery,
  get,
  post,
  testCore,
  type TestCore,
} from "./support.js";

// The notification bar as clients read it: GET /api/notification-bar and the
// same list over /api/live as it changes.

function registerPlayer(core: TestCore, driver: string) {
  const { id } = core.devices.register(driver, {
    key: "player",
    name: "Media player",
    type: "media-player",
    capabilities: [
      {
        id: "media",
        kind: "media",
        features: { playback: ["play", "pause"] },
      },
    ],
  });
  return {
    id,
    report: (media: MediaState) =>
      core.devices.report(driver, { key: "player", states: { media } }),
  };
}

async function readBar(core: TestCore, token: string) {
  const live = await openLive(core, token);
  onTestFinished(() => live.socket.terminate());
  return {
    latest: () =>
      live.messages.filter(({ type }) => type === "notificationBar").at(-1),
    snapshot: async () =>
      (await get(core, "/api/notification-bar", { token })).json(),
  };
}

it("sends what plays to a connected client and a new request alike", async () => {
  const core = await testCore();
  const { token } = await claimed(core);
  const driver = "sanctum.example";
  const { id, report } = registerPlayer(core, driver);
  const bar = await readBar(core, token);
  report({ activity: "playing", group: "session" });
  const item = {
    kind: "playing",
    id: `group:${driver}:session`,
    rooms: [],
    players: [{ device: id, capability: "media" }],
    playing: true,
  };
  await vi.waitFor(() =>
    expect(bar.latest()).toEqual({ type: "notificationBar", items: [item] }),
  );
  expect(await bar.snapshot()).toEqual({ items: [item] });

  report({ activity: "idle" });
  await vi.waitFor(() =>
    expect(bar.latest()).toEqual({ type: "notificationBar", items: [] }),
  );
  expect(await bar.snapshot()).toEqual({ items: [] });
});

it("reports startup progress as the core starts its apps", async () => {
  const staging = deferredDelivery();
  const starting = deferredDelivery();
  let entered = false;
  const app = defineApp({
    ...base,
    id: "sanctum.example",
    permissions: [],
    actions: [],
    start() {
      entered = true;
      return starting.promise;
    },
  });

  try {
    const core = await testCore({
      apps: [{ app, origin: "official" }],
      staged: staging.promise,
    });
    const { token } = await claimed(core);
    const bar = await readBar(core, token);
    const expectProgress = async (started: number) => {
      const items = [{ id: "starting", kind: "starting", started, total: 1 }];
      await vi.waitFor(() =>
        expect(bar.latest()).toEqual({ type: "notificationBar", items }),
      );
      expect(await bar.snapshot()).toEqual({ items });
    };

    staging.resolve();
    await vi.waitFor(() => expect(entered, core.logs.join("\n")).toBe(true));
    await expectProgress(0);
    starting.resolve();
    await expectProgress(1);
  } finally {
    staging.resolve();
    starting.resolve();
  }
});

it("clears playback as a driver is removed from the home", async () => {
  const driver = defineApp({
    ...base,
    id: "sanctum.example",
    permissions: [{ id: registerPermission, reason: "Finds media players." }],
    actions: [],
    driver: { command: async () => {} },
  });
  const core = await testCore({ apps: [{ app: driver, origin: "official" }] });
  const { token } = await claimed(core);
  const { id, report } = registerPlayer(core, driver.id);
  const bar = await readBar(core, token);

  report({ activity: "playing" });
  const playing = expect.objectContaining({
    kind: "playing",
    players: [{ device: id, capability: "media" }],
  });
  const withPlayback = { items: expect.arrayContaining([playing]) };
  await vi.waitFor(() => expect(bar.latest()).toMatchObject(withPlayback));
  expect(await bar.snapshot()).toEqual(withPlayback);

  const removed = await post(
    core,
    `/api/apps/${driver.id}/remove`,
    {},
    { token },
  );
  expect(removed.statusCode).toBe(200);
  await vi.waitFor(() =>
    expect(bar.latest()).toEqual({ type: "notificationBar", items: [] }),
  );
  expect(await bar.snapshot()).toEqual({ items: [] });
});

it("keeps the list from clients that haven't signed in", async () => {
  const core = await testCore();
  await claimed(core);
  const response = await core.server.inject({
    method: "GET",
    url: "/api/notification-bar",
  });
  expect(response.statusCode).toBe(401);
});
