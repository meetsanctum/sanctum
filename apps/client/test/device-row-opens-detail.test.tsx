// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { tilesOf } from "../src/device-tiles";
import { useOpenDevice, type OpenDevice } from "../src/open-device";
import { DevicesSection } from "../src/settings-devices";
import { kettle } from "./device-detail-fixtures";
import { light, places, zigbee } from "./settings-devices-fixtures";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// A device's row in Settings → Devices opens its detail, the overlay its
// tiles open, on its Settings; its Update stays apart.

const lamp: DeviceInfo = light("lamp", "Desk Lamp", {
  firmware: {
    version: "1.0",
    updatable: true,
    sleeps: false,
    state: "available",
    progress: null,
    remainingSeconds: null,
    problem: null,
    checkedAt: null,
    startedAt: null,
    endedAt: null,
  },
});

describe("a device's row in Settings → Devices", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path) => {
      switch (path) {
        case "/api/devices":
          return [lamp];
        case "/api/places":
          return places;
        case "/api/history/devices":
          return [];
        case "/api/devices/pairing":
          return { until: null, found: [], drivers: [], joined: [] };
        default:
          throw new Error(`Unexpected request: ${path}`);
      }
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  async function show(onOpenDevice?: (deviceId: string) => void) {
    await act(async () => {
      root.render(
        <DevicesSection
          apps={[zigbee]}
          live={createLiveFeed()}
          group="lights"
          onOpenDevice={onOpenDevice}
        />,
      );
    });
  }

  const row = () =>
    [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.startsWith(lamp.name),
    );

  it("opens the device's detail", async () => {
    const opened = vi.fn<(deviceId: string) => void>();
    await show(opened);
    await act(async () => row()!.click());
    expect(opened).toHaveBeenCalledWith("lamp");
  });

  it("keeps its Update a button of its own, outside the row's, and has no menu", async () => {
    await show(vi.fn());
    const update = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Update",
    )!;
    expect(update).toBeDefined();
    expect(row()!.contains(update)).toBe(false);
    expect(
      container.querySelector(`button[aria-label="${lamp.name}: more"]`),
    ).toBeNull();
  });

  it("is no button where nothing opens a detail", async () => {
    await show();
    expect(container.textContent).toContain(lamp.name);
    expect(row()).toBeUndefined();
  });
});

describe("opening a device's Settings by its id", () => {
  beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
  afterEach(() => vi.unstubAllGlobals());

  function store() {
    let opened: OpenDevice | undefined;
    function Probe() {
      opened = useOpenDevice();
      return null;
    }
    const root = createRoot(document.createElement("div"));
    act(() => root.render(<Probe />));
    return opened!;
  }

  it("opens the tile its room's page shows, on its Settings", () => {
    const opened = store();
    const devices = [light("desk", "Desk"), lamp];
    opened.openSettings(
      { tiles: tilesOf("en", devices, places), devices },
      "lamp",
    );
    expect(opened.read()).toEqual({
      key: "lamp/light",
      open: true,
      openFirstPage: true,
      openPage: "settings",
    });
  });

  it("opens nothing for a device it has no tile of", () => {
    const opened = store();
    opened.openSettings(
      { tiles: tilesOf("en", [lamp], places), devices: [lamp] },
      "gone",
    );
    expect(opened.read().open).toBe(false);
  });

  it("opens the main light when an auxiliary relay is listed first", () => {
    const device: DeviceInfo = {
      ...lamp,
      capabilities: [
        { ...kettle.capabilities[0]!, id: "relay" },
        ...lamp.capabilities,
      ],
    };
    const opened = store();
    opened.openSettings(
      { tiles: tilesOf("en", [device], places), devices: [device] },
      device.id,
    );
    expect(opened.read()).toEqual({
      key: "lamp/light",
      open: true,
      openFirstPage: true,
      openPage: "settings",
    });
  });
});
