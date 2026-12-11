// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { activityWords } from "../src/activity/entries";
import { coreJson } from "../src/core-fetch";
import type { OnHome } from "../src/dashboards";
import { DevicesSection } from "../src/settings-devices";
import { entry } from "./activity-fixtures";
import { unknownHome } from "./home-fixtures";
import { light, office, places, zigbee } from "./settings-devices-fixtures";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// Include in room summaries, in a device's menu in Settings → Devices: only
// for a device that reads a temperature or a humidity, with what it does
// under it, saved as the device's own choice. One left out says so on its
// line, and the activity log says when it was left out or included.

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

describe("Include in room summaries", () => {
  let root: Root;
  let container: HTMLDivElement;
  const live = createLiveFeed();
  let devices: DeviceInfo[];
  let saved: Record<string, unknown>[];
  const home: OnHome = {
    ...unknownHome,
    devices: [],
    add: async () => undefined,
    remove: async () => undefined,
  };

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    saved = [];
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      switch (path) {
        case "/api/devices":
          return devices;
        case "/api/places":
          return places;
        case "/api/history/devices":
          return [];
        case "/api/devices/pairing":
          return { until: null, found: [], drivers: [], joined: [] };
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

  async function show() {
    await act(async () => {
      root.render(
        <DevicesSection
          apps={[zigbee]}
          live={live}
          home={home}
          group="environment"
        />,
      );
    });
  }

  async function openMenu(name: string) {
    await act(async () => {
      document
        .querySelector(`button[aria-label="${name}: more"]`)!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
    });
  }

  const item = () =>
    [...document.querySelectorAll<HTMLElement>("[role=menuitemcheckbox]")].find(
      (each) => each.textContent?.startsWith("Include in room summaries"),
    );
  const line = () => container.querySelector("li")!.textContent;

  it("leaves a sensor out and includes it again, saying whether it counts", async () => {
    devices = [flow()];
    await show();
    await openMenu("Heating Flow");
    expect(item()?.getAttribute("aria-checked")).toBe("true");
    expect(item()?.textContent).toBe(
      "Include in room summariesCounts for Office and Environment",
    );

    await act(async () => item()!.click());
    expect(saved).toEqual([{ id: "flow", inRoomSummaries: false }]);
    expect(line()).toContain("Not counting for Office");

    await openMenu("Heating Flow");
    expect(item()?.getAttribute("aria-checked")).toBe("false");
    expect(item()?.textContent).toBe(
      "Include in room summariesLeft out of Office and Environment",
    );

    await act(async () => item()!.click());
    expect(saved).toEqual([
      { id: "flow", inRoomSummaries: false },
      { id: "flow", inRoomSummaries: true },
    ]);
    expect(line()).not.toContain("Not counting for Office");

    await openMenu("Heating Flow");
    expect(item()?.getAttribute("aria-checked")).toBe("true");
    expect(item()?.textContent).toBe(
      "Include in room summariesCounts for Office and Environment",
    );
  });

  it("is only on a device that reads a temperature or a humidity", async () => {
    devices = [
      flow({
        id: "lux",
        name: "Hall Lux",
        capabilities: [reading("illuminance")],
      }),
    ];
    await show();
    await openMenu("Hall Lux");
    expect(item()).toBeUndefined();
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
