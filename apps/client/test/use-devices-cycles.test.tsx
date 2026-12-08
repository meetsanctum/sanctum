// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { capability, device, devices, places } from "./use-devices-harness";

it("advances a running machine's duration without live messages", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-12-08T14:42:00Z"));
    const machine: DeviceInfo = {
      ...device(true),
      type: "washing-machine",
      shownAs: "washing-machine",
      ownType: "plug",
      cycle: { state: "running", since: "2026-12-08T14:00:00Z" },
      capabilities: [
        capability(true),
        {
          id: "meter",
          kind: "power",
          features: { energy: false },
          state: { power: 1900 },
          observed: { power: 1900 },
          desired: null,
          sync: "synced",
          setBy: null,
          changedAt: null,
          readingError: false,
        },
      ],
    };
    await act(async () => {
      devices.apply({ type: "places", places });
      devices.apply({ type: "device", id: machine.id, device: machine });
    });
    expect(devices.tiles).toHaveLength(1);
    expect(devices.tiles[0]!.status).toBe("Running · 42 min");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(devices.tiles[0]!.status).toBe("Running · 43 min");
  } finally {
    vi.useRealTimers();
  }
});
