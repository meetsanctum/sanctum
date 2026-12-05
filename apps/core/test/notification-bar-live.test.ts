import type { MediaState } from "@meetsanctum/app-sdk";
import { expect, it, onTestFinished, vi } from "vitest";

import { openLive } from "./devices-support.js";
import { claimed, get, testCore } from "./support.js";

// The notification bar as clients read it: GET /api/notification-bar and the
// same list over /api/live as it changes.

it("sends what plays to a connected client and a new request alike", async () => {
  const core = await testCore();
  const { token } = await claimed(core);
  const driver = "sanctum.example";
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
  const report = (media: MediaState) =>
    core.devices.report(driver, { key: "player", states: { media } });
  const live = await openLive(core, token);
  onTestFinished(() => live.socket.close());
  const bar = () =>
    live.messages.filter(({ type }) => type === "notificationBar");

  report({ activity: "playing", group: "session" });
  const item = {
    kind: "playing",
    id: `group:${driver}:session`,
    rooms: [],
    players: [{ device: id, capability: "media" }],
    playing: true,
  };
  await vi.waitFor(() =>
    expect(bar().at(-1)).toEqual({ type: "notificationBar", items: [item] }),
  );
  expect((await get(core, "/api/notification-bar", { token })).json()).toEqual({
    items: [item],
  });

  report({ activity: "idle" });
  await vi.waitFor(() =>
    expect(bar().at(-1)).toEqual({ type: "notificationBar", items: [] }),
  );
  expect((await get(core, "/api/notification-bar", { token })).json()).toEqual({
    items: [],
  });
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
