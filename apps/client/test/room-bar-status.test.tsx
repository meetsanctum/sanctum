// @vitest-environment jsdom
import type { DeviceInfo, ThermostatState } from "@meetsanctum/app-sdk";
import { createLiveFeed, type Tile } from "@meetsanctum/ui-sdk";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { RoomPage } from "../src/place-pages";
import { RoomStatusDetail } from "../src/room-status-detail";
import { useSectionEntities } from "../src/room-sections";
import { useDevices } from "../src/use-devices";
import { thermostat } from "./device-tiles-fixtures";
import {
  contactSensor,
  motionSensor,
  places,
  roomStatusSaid,
  sensor,
} from "./place-pages-fixtures";

vi.mock("../src/core-fetch", () => ({ coreJson: vi.fn() }));

// A room's line at the end of its page's top bar: the temperature last, the
// rest as symbols before it, one button that opens the line as a list.

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;
let devices: DeviceInfo[];
const openThermostat = vi.fn<(tile: Tile) => void>();

const heating: ThermostatState = {
  mode: "heat",
  temperature: 17.5,
  heatTarget: 21,
  coolTarget: null,
  action: "heating",
};

function Harness() {
  const shown = useDevices(live);
  const entities = useSectionEntities(live, [], shown.fail);
  const [listed, setListed] = useState<string | null>(null);
  return (
    <>
      <RoomPage
        roomId="office"
        devices={shown}
        apps={[]}
        entities={entities}
        openDevice={() => {}}
        openThermostat={openThermostat}
        openStatus={setListed}
        back={() => {}}
      />
      {listed && (
        <RoomStatusDetail
          container={container}
          roomId={listed}
          open
          onClose={() => setListed(null)}
          onCovering={() => {}}
          devices={shown}
        />
      )}
    </>
  );
}

async function show() {
  await act(async () => root.render(<Harness />));
  await act(async () => live.refresh());
}

const status = () => container.querySelector("[data-slot=room-status]");
const dialog = () => document.querySelector('[role="dialog"]');
const listed = () =>
  [...(dialog()?.querySelectorAll("li") ?? [])].map((each) => each.textContent);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  live = createLiveFeed();
  devices = [];
  openThermostat.mockReset();
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/devices") return devices;
    if (path === "/api/places") return places;
    if (path.startsWith("/api/entities")) return [];
    throw new Error(`Unexpected ${path}`);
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

describe("a room's line in its page's top bar", () => {
  it("keeps a thermostat's temperature its own button, last, after the symbols' button", async () => {
    devices = [
      sensor("climate", "office", 19.5, 66),
      thermostat("radiator", "Office Radiator", "office", heating),
      motionSensor("hall", "office", { motion: true, minutesAgo: 1 }),
    ];
    await show();

    expect(roomStatusSaid(container)).toEqual([
      "Office: Motion Now, Humidity 66%",
      "Office Radiator, 19.5°, Heating to 21°",
    ]);
    // No row under the name: the page's header is its title alone.
    expect(container.querySelector("[data-slot=readings]")).toBeNull();

    const [symbols, temperature] = [
      ...status()!.querySelectorAll<HTMLButtonElement>(":scope > button"),
    ];
    await act(async () => temperature!.click());
    expect(openThermostat).toHaveBeenCalledWith(
      expect.objectContaining({ deviceId: "radiator" }),
    );
    expect(dialog()).toBeNull();

    // The symbols open the line as a list, temperature first, in the words
    // a wider line says, named for a screen reader as there.
    await act(async () => symbols!.click());
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Office");
    expect(listed()).toEqual([
      "Temperature 19.5°",
      "Motion Now",
      "Humidity 66%",
    ]);
  });

  it("counts open doors and windows past one, and lists them as the line says them", async () => {
    devices = [
      contactSensor("front", "Front door", "office", true),
      contactSensor("back", "Back door", "office", true),
    ];
    await show();

    expect(roomStatusSaid(container)).toEqual([
      "Office: Contact Sensors 2 open",
    ]);
    // The symbol and how many, nothing else.
    const symbols = status()!.querySelector("button")!;
    expect(symbols.textContent).toBe("2");

    await act(async () => symbols.click());
    expect(listed()).toEqual(["Contact Sensors 2 open"]);
  });

  it("closes the list once the line has nothing left to say", async () => {
    devices = [contactSensor("front", "Front door", "office", true)];
    await show();
    await act(async () => status()!.querySelector("button")!.click());
    expect(listed()).toEqual(["Contact Sensors 1 open"]);

    devices = [contactSensor("front", "Front door", "office", false)];
    await act(async () => live.refresh());

    expect(status()).toBeNull();
    expect(dialog()).toBeNull();

    devices = [contactSensor("front", "Front door", "office", true)];
    await act(async () => live.refresh());

    expect(status()).not.toBeNull();
    expect(dialog()).toBeNull();
    await act(async () => status()!.querySelector("button")!.click());
    expect(listed()).toEqual(["Contact Sensors 1 open"]);
  });
});
