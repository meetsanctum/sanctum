// @vitest-environment jsdom
import { act } from "react";
import { expect, it, vi } from "vitest";

import { useShowFailed } from "../../../packages/ui-sdk/src/show-failed";
import { useArtwork } from "../src/artwork";
import { homeDashboard } from "./home-shell-fixtures";
import { container, homeData, pushLive, refresh } from "./home-shell-harness";
import { mediaPlayer } from "./place-pages-fixtures";
import { light } from "./settings-devices-fixtures";

vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

vi.mock(
  import("../../../packages/ui-sdk/src/show-failed"),
  async (original) => {
    const actual = await original();
    // A spy keeps the hook's own type, which is generic in its element.
    const useShowFailed = vi.fn(
      actual.useShowFailed,
    ) as unknown as typeof actual.useShowFailed;
    return { ...actual, useShowFailed };
  },
);

it("redraws only the tile whose device changes on Home", async () => {
  const lamp = light("lamp", "Lamp", { roomId: "kitchen" });
  const ceiling = light("ceiling", "Ceiling", { roomId: "kitchen" });
  const stereo = mediaPlayer("stereo", "Stereo", "kitchen", {
    activity: "idle",
  });
  stereo.capabilities = [
    ...stereo.capabilities,
    { ...stereo.capabilities[0]!, id: "second" },
  ];
  homeData.devices = [lamp, ceiling, stereo];
  homeData.dashboards = [
    {
      ...homeDashboard,
      kind: "home",
      devices: [lamp.id, ceiling.id, stereo.id],
    },
  ];
  await refresh();

  const renders = vi.mocked(useShowFailed);
  // DeviceTile passes a failure callback when it renders.
  const tileRenders = () =>
    renders.mock.calls.filter(([, callback]) => callback);
  // The two lights, the kitchen's Lights tile and the grouped media tile.
  expect(tileRenders()).toHaveLength(4);
  expect(
    container.querySelector('main [aria-label="Lamp, Off"]'),
  ).not.toBeNull();
  expect(
    container.querySelector('main [aria-label="Ceiling, Off"]'),
  ).not.toBeNull();
  expect(container.querySelector('main [aria-label="Stereo"]')).not.toBeNull();
  renders.mockClear();

  await act(async () => {
    pushLive({
      type: "device",
      id: lamp.id,
      device: { ...lamp, name: "Desk Lamp" },
    });
  });
  expect(
    container.querySelector('main [aria-label="Desk Lamp, Off"]'),
  ).not.toBeNull();
  expect(tileRenders()).toHaveLength(1);
});

it("shows artwork in a Home tile and updates it when the player's picture changes", async () => {
  const first = "a".repeat(64);
  const second = "b".repeat(64);
  vi.mocked(useArtwork).mockImplementation((hash) =>
    hash === first || hash === second
      ? { url: `blob:${hash}`, field: null }
      : null,
  );
  const player = mediaPlayer("stereo", "Stereo", "kitchen", {
    on: true,
    activity: "playing",
    media: { title: "The Long Coast", artwork: first },
  });
  homeData.devices = [player];
  homeData.dashboards = [
    { ...homeDashboard, kind: "home", devices: [player.id] },
  ];
  await refresh();

  const image = () =>
    container.querySelector(
      'main button[aria-label="Stereo, The Long Coast"] .media-round img',
    );
  expect(image()?.getAttribute("src")).toBe(`blob:${first}`);

  const changed = mediaPlayer("stereo", "Stereo", "kitchen", {
    on: true,
    activity: "playing",
    media: { title: "The Long Coast", artwork: second },
  });
  await act(async () =>
    pushLive({ type: "device", id: player.id, device: changed }),
  );
  expect(image()?.getAttribute("src")).toBe(`blob:${second}`);
});
