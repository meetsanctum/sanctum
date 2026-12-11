// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { activityWords } from "../src/activity/entries";
import { coreJson } from "../src/core-fetch";
import { deviceDetail } from "../src/device-line";
import { DeviceSettings } from "../src/device-settings";
import { entry } from "./activity-fixtures";
import { light, office, places } from "./settings-devices-fixtures";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// Include in room summaries, a switch on the Readings card of a device's
// Settings: only for a device that reads a temperature or a humidity, with
// what it does under it, saved as the device's own choice. One left out
// says so on its line, and the activity log says when it was left out or
// included.

const reading = (measures: "temperature" | "humidity" | "illuminance") =>
  ({
    id: measures,
    kind: "sensor",
    features: { measures },
    state: { value: 31 },
    changedAt: null,
    readingError: false,
  }) as DeviceInfo["capabilities"][number];

// A sensor on the heating's flow pipe, in the Office.
const flow = (extra: Partial<DeviceInfo> = {}): DeviceInfo => ({
  ...light("flow", "Heating Flow", { type: "sensor", ...extra }),
  roomId: office.id,
  capabilities: [reading("temperature")],
  ...extra,
});

// The device's Settings, taking a save's answer as its detail does, with
// its line in Settings → Devices beside it.
function Shown(props: { device: DeviceInfo }) {
  const [device, setDevice] = useState(props.device);
  return (
    <>
      <p data-line="">{deviceDetail("en", device, places.rooms)}</p>
      <DeviceSettings
        device={device}
        devices={[device]}
        rooms={places.rooms}
        appName={null}
        onChanged={setDevice}
        onRemoved={() => undefined}
      />
    </>
  );
}

describe("Include in room summaries", () => {
  let root: Root;
  let container: HTMLDivElement;
  let saved: Record<string, unknown>[];

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    saved = [];
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      switch (path) {
        case "/api/history/devices":
          return [];
        case "/api/devices/update": {
          const json = init.json as Record<string, unknown>;
          saved.push(json);
          return flow(json.inRoomSummaries === false ? json : {});
        }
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

  async function show(device: DeviceInfo) {
    await act(async () => root.render(<Shown device={device} />));
  }

  const toggle = () => {
    const label = [...container.querySelectorAll("label")].find(
      (each) => each.textContent === "Include in room summaries",
    );
    return label ? document.getElementById(label.htmlFor) : null;
  };
  const said = () =>
    document.getElementById(toggle()!.getAttribute("aria-describedby")!)!
      .textContent;
  const line = () => container.querySelector("[data-line]")!.textContent;

  it("leaves a sensor out and includes it again, saying whether it counts", async () => {
    await show(flow());
    expect(toggle()?.getAttribute("role")).toBe("switch");
    expect(toggle()?.getAttribute("aria-checked")).toBe("true");
    expect(said()).toBe("Counts for Office and Environment");

    await act(async () => toggle()!.click());
    expect(saved).toEqual([{ id: "flow", inRoomSummaries: false }]);
    expect(line()).toContain("Not counting for Office");
    expect(toggle()?.getAttribute("aria-checked")).toBe("false");
    expect(said()).toBe("Left out of Office and Environment");

    await act(async () => toggle()!.click());
    expect(saved).toEqual([
      { id: "flow", inRoomSummaries: false },
      { id: "flow", inRoomSummaries: true },
    ]);
    expect(line()).not.toContain("Not counting for Office");
    expect(toggle()?.getAttribute("aria-checked")).toBe("true");
    expect(said()).toBe("Counts for Office and Environment");
  });

  it("is only on a device that reads a temperature or a humidity", async () => {
    await show(
      flow({
        id: "lux",
        name: "Hall Lux",
        capabilities: [reading("illuminance")],
      }),
    );
    expect(container.textContent).toContain("General");
    expect(toggle()).toBeNull();
    expect(container.textContent).not.toContain("Readings");
  });
});

describe("Include in room summaries in the activity log", () => {
  it("says whether the device was left out or included, in both languages", () => {
    const title = (language: "en" | "de", inRoomSummaries: boolean) =>
      activityWords(
        language,
        homeClock({ language }),
        entry({
          action: "device.update",
          who: { kind: "device" },
          detail: { inRoomSummaries },
        }),
        "device",
      ).title;
    expect(title("en", false)).toBe("Left out of room summaries");
    expect(title("en", true)).toBe("Included in room summaries");
    expect(title("de", false)).toBe("Aus Raumübersichten genommen");
    expect(title("de", true)).toBe("In Raumübersichten einbezogen");
  });
});
