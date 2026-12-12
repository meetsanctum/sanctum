// @vitest-environment jsdom
import type { DeviceInfo, ThermostatState } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { CategoryPage, RoomPage } from "../src/place-pages";
import { useSectionEntities } from "../src/room-sections";
import { useDevices } from "../src/use-devices";
import {
  device,
  plug,
  reading,
  thermostat,
  thermostatCapability,
} from "./device-tiles-fixtures";
import { places, sensor } from "./place-pages-fixtures";

// Opens a room's line as a list from its page's top bar.
const openStatus = vi.fn();

vi.mock("../src/core-fetch", () => ({ coreJson: vi.fn() }));

// Thermostats on the shell's pages: a room's line opens with its
// thermostat's flame and target while it heats, which opens its detail,
// and Environment counts them on a card of their own beside the sensors'
// readings.

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;
let devices: DeviceInfo[];
const openDevice = vi.fn();
const openThermostat = vi.fn();

const heating: ThermostatState = {
  mode: "heat",
  temperature: 17.5,
  heatTarget: 21,
  coolTarget: null,
  action: "heating",
};

function Harness(props: { page: "room" | "category"; id: string }) {
  const shown = useDevices(live);
  const entities = useSectionEntities(live, [], shown.fail);
  return props.page === "room" ? (
    <RoomPage
      openStatus={openStatus}
      roomId={props.id}
      devices={shown}
      apps={[]}
      entities={entities}
      openDevice={openDevice}
      openThermostat={openThermostat}
      back={() => {}}
    />
  ) : (
    <CategoryPage
      live={live}
      id={props.id}
      devices={shown}
      openDevice={openDevice}
      openRoom={() => {}}
      back={() => {}}
    />
  );
}

async function show(page: "room" | "category", id: string) {
  await act(async () => root.render(<Harness page={page} id={id} />));
  await act(async () => live.refresh());
}

// The room's line at the end of its page's top bar.
const line = () => container.querySelector("[data-slot=room-status]");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  live = createLiveFeed();
  devices = [];
  openDevice.mockReset();
  openThermostat.mockReset();
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/devices") return devices;
    if (path === "/api/places") return places;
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

describe("a room's line", () => {
  it("opens with the sensors' temperature, in Ember with a flame while its thermostat heats, which it opens", async () => {
    devices = [
      sensor("climate", "office", 19.5, 50),
      device("radiator", "Office Radiator", "office", [
        plug("relay", false),
        thermostatCapability(heating),
      ]),
    ];
    await show("room", "office");

    const opener = line()!.querySelector("button")!;
    expect(opener.getAttribute("aria-label")).toBe(
      "Office Radiator, 19.5°, Heating to 21°",
    );
    // The room's temperature, not the thermostat's 17.5°; the target is
    // only said.
    expect(line()!.textContent).toBe("19.5°");
    expect(opener.querySelector("svg")?.classList).toContain("lucide-flame");
    await act(async () => opener.click());
    expect(openThermostat).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceId: "radiator",
        kind: "thermostat",
        capabilityId: "thermostat",
      }),
    );
    expect(openDevice).not.toHaveBeenCalled();
  });

  it("keeps a thermostat that isn't heating as the temperature's button, with a thermometer", async () => {
    for (const [state, doing] of [
      [{ ...heating, mode: "off" as const, action: "idle" as const }, "Off"],
      [{ ...heating, action: "idle" as const }, "Set to 21°"],
      [{ ...heating, action: null }, "Set to 21°"],
    ] as const) {
      devices = [
        sensor("climate", "office", 19.5, 50),
        thermostat("radiator", "Office Radiator", "office", state),
      ];
      await show("room", "office");
      const opener = line()!.querySelector("button")!;
      expect(opener.getAttribute("aria-label")).toBe(
        `Office Radiator, 19.5°, ${doing}`,
      );
      expect(opener.querySelector("svg")?.classList).toContain(
        "lucide-thermometer",
      );
    }
  });

  it("leaves out a thermostat that doesn't answer", async () => {
    devices = [
      sensor("climate", "office", 19.5, 50),
      thermostat("radiator", "Office Radiator", "office", heating, "offline"),
    ];
    await show("room", "office");
    expect(line()!.querySelector("button")).toBeNull();
  });
});

describe("Environment", () => {
  it("shows one thermostat tile for a device that also measures, beside a separate sensor", async () => {
    devices = [
      device("radiator", "Office Radiator", "office", [
        thermostatCapability(heating),
        reading("temperature", 17.5),
        reading("humidity", 45),
      ]),
      sensor("climate", "office", 19.5, 50),
    ];
    await show("category", "environment");

    const room = container.querySelector(
      'section[aria-labelledby="room-office"]',
    )!;
    const tiles = [...room.querySelectorAll<HTMLButtonElement>("button")];
    expect(tiles).toHaveLength(2);
    const radiator = tiles.filter((tile) =>
      tile.getAttribute("aria-label")?.startsWith("Office Radiator,"),
    );
    expect(radiator).toHaveLength(1);
    expect(radiator[0]!.getAttribute("aria-label")).toContain("Heating to 21°");
    expect(
      tiles.filter((tile) =>
        tile.getAttribute("aria-label")?.startsWith("climate sensor,"),
      ),
    ).toHaveLength(1);

    await act(async () => radiator[0]!.click());
    expect(openDevice).toHaveBeenCalledWith(
      expect.objectContaining({
        deviceId: "radiator",
        kind: "thermostat",
        capabilityId: "thermostat",
      }),
    );
  });

  it("counts its thermostats on a card of their own, its temperature the sensors' alone", async () => {
    devices = [
      sensor("climate", "office", 19.5, 50),
      thermostat("radiator", "Office Radiator", "office", heating),
      thermostat("valve", "Hall Valve", "hall", {
        ...heating,
        mode: "off",
        temperature: 30,
      }),
    ];
    await show("category", "environment");

    const cards = [...container.querySelectorAll("ul[role=list] > li")].map(
      (each) => each.textContent,
    );
    // Each with what a screen reader hears before what it shows; the
    // valve's 30° stays out of the temperature.
    expect(cards).toEqual([
      "Temperature, 19.5°19.5°",
      "Humidity, 50%50%",
      "Thermostats, 1 heating · 1 off",
    ]);
  });
});
