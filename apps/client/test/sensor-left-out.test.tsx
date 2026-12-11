// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { deviceDetailFixture } from "./device-detail-fixture";
import { sensor } from "./place-pages-fixtures";

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

// A sensor left out of its room's summaries says so at the foot of its
// Readings, by its room, with the way to change it in Settings.

const pipe: DeviceInfo = {
  ...sensor("pipe", "office", 31, null),
  inRoomSummaries: false,
};
const openSettings = vi.fn<(device: DeviceInfo) => void>();
const { dialog, open } = deviceDetailFixture({
  devices: [pipe, sensor("desk", "office", 21.4, 47)],
  onOpenDeviceSettings: openSettings,
});

describe("a sensor left out of its room's summaries", () => {
  it("says it's not counting for its room, and opens its setting", async () => {
    await open("pipe/temperature");
    expect(dialog().textContent).toContain("Not counting for Office.");
    const change = [...dialog().querySelectorAll("button")].find(
      (each) => each.textContent === "Change in Settings",
    )!;
    await act(async () => change.click());
    expect(openSettings).toHaveBeenCalledWith(
      expect.objectContaining({ id: "pipe" }),
    );
  });

  it("says nothing of it for one that counts", async () => {
    await open("desk/temperature");
    expect(dialog().textContent).not.toContain("Not counting");
  });
});
