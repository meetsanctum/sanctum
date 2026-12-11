// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { DeviceSettings } from "../src/device-settings";
import { problemLines } from "./problem-lines";
import { light, places, zigbee } from "./settings-devices-fixtures";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// What a device's Settings, the last page of its detail, saves: its room,
// what it is shown as, whether its readings count for its room and whether
// its history is kept. One that could not be saved says so under its card
// and is announced, and a late answer never undoes what is newer.

// Shown as a contact sensor, so its Settings have Show as, with a part
// whose history can be kept.
const sensor: DeviceInfo = {
  ...light("contact", "Hall contact sensor"),
  type: "contact",
  ownType: "contact",
};
// Why a save didn't reach Sanctum, under its card and announced.
const unreachable =
  "Sanctum didn't answer. Check that it's on, then try again.";

describe("what a device's Settings saves", () => {
  let root: Root;
  let container: HTMLDivElement;
  const live = createLiveFeed();
  // Each waiting save of the device, to answer or to fail.
  let saves: {
    json: Record<string, unknown>;
    answer: (device: DeviceInfo) => void;
    fail: (error: Error) => void;
  }[];
  // Whether History refuses what it is asked.
  let isRefusing: boolean;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    saves = [];
    isRefusing = false;
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      switch (path) {
        case "/api/history/devices":
          return [{ device: sensor.id, kept: false }];
        case "/api/history/keep":
          if (isRefusing) throw new TypeError("Failed to fetch");
          return init.json;
        case "/api/devices/update":
          return new Promise<DeviceInfo>((answer, fail) =>
            saves.push({
              json: init.json as Record<string, unknown>,
              answer,
              fail,
            }),
          );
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

  // The page with the device as the detail has it: a change's answer and
  // the live feed's messages update it, as they do the shell's devices.
  function Page() {
    const [device, setDevice] = useState(sensor);
    useEffect(
      () =>
        live.subscribe({
          message(message) {
            if (message.type === "device" && message.device) {
              setDevice(message.device);
            }
          },
        }),
      [],
    );
    return (
      <DeviceSettings
        device={device}
        devices={[device]}
        rooms={places.rooms}
        appName={zigbee.name}
        onChanged={setDevice}
        onRemoved={() => undefined}
      />
    );
  }

  async function show() {
    await act(async () => root.render(<Page />));
  }

  const row = (name: string) =>
    [...container.querySelectorAll("button")].find((each) =>
      each.textContent?.startsWith(name),
    )!;

  // A value picked from a row's menu, as a room and what it is shown as are.
  async function choose(name: string, option: string) {
    await act(async () => {
      row(name).dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
    });
    await act(async () => {
      [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")]
        .find((item) => item.textContent === option)!
        .click();
    });
  }

  async function flip(name: string) {
    const label = [...container.querySelectorAll("label")].find(
      (each) => each.textContent === name,
    )!;
    await act(async () => document.getElementById(label.htmlFor)!.click());
  }

  // What the page shows, its cards and what failed under them.
  const page = () => container.textContent;
  const announced = () => container.querySelector("[role=status]")?.textContent;
  const office = places.rooms[0]!;

  it("says so under General when its room could not be saved, until the next try", async () => {
    await show();
    await choose("Room", office.name);
    expect(saves[0]!.json).toEqual({ id: sensor.id, roomId: office.id });
    await act(async () => saves[0]!.fail(new TypeError("Failed to fetch")));
    const general = row("Room").closest("section")!;
    expect(problemLines(general.querySelector("[data-slot=alert]"))).toEqual([
      "Hall contact sensor wasn't moved",
      unreachable,
    ]);
    expect(announced()).toContain(unreachable);

    await choose("Room", office.name);
    expect(page()).not.toContain(unreachable);
    await act(async () => saves[1]!.answer({ ...sensor, roomId: office.id }));
    expect(row("Room").textContent).toContain(office.name);
  });

  it("keeps a newer device received live when its room's save answers late", async () => {
    await show();
    await choose("Room", office.name);
    await act(async () => {
      live.publish({
        type: "device",
        id: sensor.id,
        device: { ...sensor, name: "Hall door", roomId: office.id },
      });
    });
    await act(async () => saves[0]!.answer({ ...sensor, roomId: office.id }));
    expect(row("Name").textContent).toContain("Hall door");
  });

  it("announces a repeated failure after retrying a room save", async () => {
    await show();
    await choose("Room", office.name);
    await act(async () => saves[0]!.fail(new TypeError("Failed to fetch")));
    expect(announced()).toContain(unreachable);

    await choose("Room", office.name);
    expect(announced()).toBe("");
    await act(async () => saves[1]!.fail(new TypeError("Failed to fetch")));
    expect(announced()).toContain(unreachable);
  });

  it("says nothing of an earlier room that fails after a later one was saved", async () => {
    await show();
    await choose("Room", office.name);
    await choose("Room", "No room");
    await act(async () => saves[1]!.answer({ ...sensor, roomId: null }));
    await act(async () => saves[0]!.fail(new TypeError("Failed to fetch")));
    expect(page()).not.toContain(unreachable);
  });

  it("still says a choice of another kind failed after a later save of the device", async () => {
    await show();
    await choose("Show as", "Door");
    await choose("Room", office.name);
    await act(async () => saves[1]!.answer({ ...sensor, roomId: office.id }));
    await act(async () => saves[0]!.fail(new TypeError("Failed to fetch")));
    // The room was saved; what it is shown as was not, and says so.
    expect(row("Room").textContent).toContain(office.name);
    expect(page()).toContain("Hall contact sensor wasn't shown as Door");
    expect(page()).toContain(unreachable);
  });

  it("says so under History when its history could not be kept", async () => {
    await show();
    isRefusing = true;
    await flip("Keep history");
    await act(async () => {});
    const history = [...container.querySelectorAll("section")].find(
      (each) => each.querySelector("h3")?.textContent === "History",
    )!;
    expect(problemLines(history.querySelector("[data-slot=alert]"))).toEqual([
      "Hall contact sensor's history still isn't kept",
      unreachable,
    ]);
    expect(announced()).toContain(unreachable);
  });
});
