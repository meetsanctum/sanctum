// @vitest-environment jsdom
import type {
  AppInfo,
  DeviceInfo,
  FirmwareInfo,
  Places,
} from "@meetsanctum/app-sdk";
import type { Me } from "@meetsanctum/auth-protocol";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { firmwareStatus, updateButton, whyNot } from "../src/device-firmware";
import { DeviceSettings } from "../src/device-settings";
import { SettingsPage } from "../src/settings";
import { problemLines } from "./problem-lines";

// A device's line in English.
const status = (
  ...args: Parameters<typeof firmwareStatus> extends [unknown, ...infer Rest]
    ? Rest
    : never
) => firmwareStatus("en", ...args);

// Firmware updates and Check connection: what a device's line in Settings →
// Devices says, the dialog that asks before an update, and the checks in the
// Firmware and Connection card of a device's Settings.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const office = { id: "office", name: "Office", floorId: null };
const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  rooms: [office],
  zones: [],
};
const now = Date.parse("2026-10-30T12:00:00Z");

function firmware(extra: Partial<FirmwareInfo> = {}): FirmwareInfo {
  return {
    version: "1.126.9",
    updatable: true,
    sleeps: false,
    state: null,
    progress: null,
    remainingSeconds: null,
    problem: null,
    checkedAt: null,
    startedAt: null,
    endedAt: null,
    ...extra,
  };
}

function light(id: string, name: string, extra: Partial<DeviceInfo> = {}) {
  return {
    id,
    name,
    driverName: "Hue Essential White and Color Ambiance A60",
    type: "light",
    driver: "sanctum.zigbee",
    manufacturer: "Philips",
    model: "LCA016",
    roomId: "office",
    availability: "online",
    lastSeenAt: null,
    firmware: firmware(),
    probe: true,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    ownType: "light",
    leftAt: null,
    problem: null,
    capabilities: [
      {
        id: "light",
        kind: "light",
        features: { brightness: true, colorTemperature: null, color: false },
        state: { on: true },
        observed: { on: true },
        desired: null,
        sync: "synced",
        setBy: null,
        changedAt: null,
        readingError: false,
      },
    ],
    ...extra,
  } satisfies DeviceInfo;
}

// The office's Aqara mini switch: its firmware cannot be updated, and it
// sleeps between presses.
const button = {
  ...light("button", "Office button", {
    firmware: firmware({ version: null, updatable: false, sleeps: true }),
    probe: false,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    leftAt: null,
    problem: null,
  }),
  driverName: "Wireless mini switch",
  type: "button",
  capabilities: [
    {
      id: "button",
      kind: "button",
      features: { actions: ["single", "double", "hold"], holds: [] },
      state: null,
      observed: null,
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ],
} satisfies DeviceInfo;

describe("a device's line", () => {
  const available = light("office", "Office light", {
    firmware: firmware({ state: "available" }),
  });

  it("starts with an update's state", () => {
    expect(status(available, [available], undefined, now)).toEqual({
      text: "Update available",
      tone: "plain",
    });
    const updating = light("office", "Office light", {
      firmware: firmware({
        state: "updating",
        progress: 34.6,
        remainingSeconds: 3000,
      }),
    });
    expect(status(updating, [updating], undefined, now)).toEqual({
      text: "Updating · 34% · about 50 minutes left",
      tone: "plain",
      progress: 34.6,
    });
    expect(
      status(
        light("a", "A", { firmware: firmware({ state: "updating" }) }),
        [],
        undefined,
        now,
      ),
    ).toMatchObject({ text: "Updating · starting", progress: 0 });
    expect(
      status(
        light("a", "A", { firmware: firmware({ state: "waiting" }) }),
        [],
        undefined,
        now,
      ),
    ).toMatchObject({ text: "Updates when it wakes" });
    expect(
      status(
        light("a", "A", {
          firmware: firmware({
            state: "failed",
            problem: "It stopped answering.",
          }),
        }),
        [],
        undefined,
        now,
      ),
    ).toEqual({
      text: "The update didn't finish. It stopped answering.",
      tone: "problem",
    });
  });

  it("says an update waits for another device's to finish", () => {
    const updating = light("desk", "Desk lamp", {
      firmware: firmware({ state: "updating", progress: 10 }),
    });
    expect(
      status(available, [available, updating], undefined, now),
    ).toMatchObject({
      text: "Update available once Desk lamp has finished",
    });
    expect(updateButton("en", available, [available, updating])).toEqual({
      label: "Update",
      disabled: true,
    });
    expect(updateButton("en", available, [available])).toEqual({
      label: "Update",
      disabled: false,
    });
  });

  it("says a device was updated, for a day", () => {
    const updated = (endedAt: string) =>
      light("a", "A", {
        firmware: firmware({
          state: "current",
          startedAt: "2026-10-30T10:00:00Z",
          endedAt,
          checkedAt: endedAt,
        }),
      });
    expect(status(updated("2026-10-30T11:59:40Z"), [], undefined, now)).toEqual(
      { text: "Updated just now", tone: "done" },
    );
    expect(
      status(updated("2026-10-30T09:00:00Z"), [], undefined, now)?.text,
    ).toBe("Updated 3 hours ago");
    expect(
      status(updated("2026-10-29T09:00:00Z"), [], undefined, now),
    ).toBeNull();
  });

  it("says what a check from here found, until the next one", () => {
    const current = light("a", "A", {
      firmware: firmware({
        state: "current",
        checkedAt: "2026-10-30T11:59:59Z",
      }),
    });
    expect(status(current, [], { kind: "checking" }, now)).toMatchObject({
      text: "Checking for an update…",
      tone: "busy",
    });
    expect(status(current, [], { kind: "checked" }, now)).toEqual({
      text: "Up to date, checked just now",
      tone: "plain",
    });
    expect(status(current, [], undefined, now)).toBeNull();
    expect(
      status(current, [], { kind: "probed", answeredInMs: 180 }, now),
    ).toEqual({ text: "Connected, answered in 0.2 seconds", tone: "plain" });
    expect(
      status(current, [], { kind: "probed", answeredInMs: null }, now),
    ).toEqual({
      text: "No connection: it didn't answer. Check it's switched on and in range.",
      tone: "problem",
    });
  });

  it("answers a check where it was asked, even while it updates", () => {
    const updating = light("a", "A", {
      firmware: firmware({
        state: "updating",
        progress: 40,
        remainingSeconds: 1800,
      }),
    });
    expect(
      status(updating, [], { kind: "probed", answeredInMs: 200 }, now),
    ).toEqual({
      text: "Connected, answered in 0.2 seconds",
      tone: "plain",
      then: "Updating · 40% · about 30 minutes left",
      progress: 40,
    });
  });

  it("puts the words in order", () => {
    const left = (remainingSeconds: number) =>
      status(
        light("a", "A", {
          firmware: firmware({
            state: "updating",
            progress: 10,
            remainingSeconds,
          }),
        }),
        [],
        undefined,
        now,
      )?.text;
    expect(left(20)).toBe("Updating · 10% · less than a minute left");
    expect(left(60)).toBe("Updating · 10% · about 1 minute left");
    expect(left(80 * 60)).toBe("Updating · 10% · about 80 minutes left");
    expect(left(3 * 3600)).toBe("Updating · 10% · about 3 hours left");
    const answered = (answeredInMs: number) =>
      status(light("a", "A"), [], { kind: "probed", answeredInMs }, now)?.text;
    expect(answered(40)).toBe("Connected, answered in 0.1 seconds");
    expect(answered(1000)).toBe("Connected, answered in 1 second");
    expect(answered(2345)).toBe("Connected, answered in 2.3 seconds");
  });

  it("says why a check cannot run", () => {
    expect(whyNot("en", button, "update")).toBe(
      "No updates are offered for it",
    );
    expect(whyNot("en", button, "probe")).toBe("It sleeps between presses");
    // A sensor on a battery, before it has said how full it is.
    const sensor = {
      ...button,
      type: "sensor" as const,
      capabilities: [
        {
          id: "temperature",
          kind: "sensor" as const,
          features: { measures: "temperature" as const },
          state: { value: 21.5 },
          observed: { value: 21.5 },
          desired: null,
          sync: "synced" as const,
          setBy: null,
          changedAt: null,
          readingError: false,
        },
      ],
    };
    expect(whyNot("en", sensor, "probe")).toBe("It sleeps between readings");
    // A device with nothing Sanctum can use is neither: it can't be asked.
    const unknown = { ...button, type: "unknown" as const, capabilities: [] };
    expect(whyNot("en", unknown, "probe")).toBe("It can't be asked how it is");
    expect(whyNot("en", unknown, "update")).toBe(
      "No updates are offered for it",
    );
    expect(whyNot("en", available, "update")).toBeNull();
    expect(whyNot("en", available, "probe")).toBeNull();
  });
});

describe("Settings → Devices' firmware", () => {
  let root: Root;
  let container: HTMLDivElement;
  let devices: DeviceInfo[];
  let requests: { path: string; json?: unknown }[];
  let answers: Record<string, () => unknown>;
  const live = createLiveFeed();
  const zigbee: AppInfo = {
    id: "sanctum.zigbee",
    name: "Zigbee",
    version: "0.3.0",
    icon: { glyph: "radio-tower", color: "graphite" },
    pages: ["main"],
    permissions: ["devices.register"],
    requests: [],
    state: "running",
    settings: null,
    provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
  };
  const admin = {
    client: {
      id: "macbook",
      name: "Maya's MacBook",
      kind: "personal",
      platform: "macos",
      personId: "maya",
      createdAt: "2026-10-26T12:00:00Z",
      lastSeenAt: "2026-10-28T11:59:30Z",
      current: true,
    },
    person: {
      id: "maya",
      name: "Maya",
      avatar: null,
      colour: "#c5cdac",
    },
  } as Me;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    vi.setSystemTime(new Date(now));
    devices = [
      button,
      light("office", "Office light", {
        firmware: firmware({ state: "available" }),
      }),
    ];
    requests = [];
    answers = {};
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
      requests.push({ path, json: init.json });
      if (answers[path]) return answers[path]();
      // Settings shows the activity log's newest entries too.
      if (path.startsWith("/api/activity?"))
        return { entries: [], more: false };
      switch (path) {
        case "/api/devices":
          return devices;
        case "/api/places":
          return places;
        case "/api/places/home":
          return { name: "Home", timeZone: null, coordinates: null };
        case "/api/auth/clients":
        case "/api/people":
        case "/api/entities":
        case "/api/history/devices":
          return [];
        default:
          return {};
      }
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // A category's page of Settings → Devices.
  async function show(group = "lights") {
    await act(async () =>
      root.render(
        <SettingsPage
          page="device-group"
          params={{ id: group }}
          open={() => undefined}
          back={() => undefined}
          apps={[zigbee]}
          me={admin}
          core={{ state: "online", version: "1.2.3" } as never}
          live={live}
          devices={{ devices: [], places: undefined }}
          onUpdating={() => undefined}
        />,
      ),
    );
  }

  function buttonNamed(name: string) {
    const scope = document.querySelector("[role=dialog]") ?? document;
    return [...scope.querySelectorAll("button")].find(
      (candidate) => candidate.textContent === name,
    )!;
  }

  // A device's Settings, the last page of its detail, with the devices the
  // detail has, which take a change's answer and the live feed's messages.
  function SettingsOf(props: { id: string }) {
    const [shown, setShown] = useState(devices);
    useEffect(
      () =>
        live.subscribe({
          message(message) {
            if (message.type !== "device") return;
            const { id, device } = message;
            setShown((current) =>
              device
                ? current.map((each) => (each.id === id ? device : each))
                : current.filter((each) => each.id !== id),
            );
          },
        }),
      [],
    );
    const device = shown.find((each) => each.id === props.id);
    if (!device) return null;
    return (
      <DeviceSettings
        device={device}
        devices={shown}
        rooms={places.rooms}
        appName={zigbee.name}
        onChanged={(changed) =>
          setShown((current) =>
            current.map((each) => (each.id === changed.id ? changed : each)),
          )
        }
        onRemoved={(gone) =>
          setShown((current) => current.filter((each) => each.id !== gone))
        }
      />
    );
  }

  async function showSettings(id = "office") {
    await act(async () => root.render(<SettingsOf id={id} />));
  }

  // A row of the Settings page, by the name it starts with.
  const row = (name: string) =>
    [...container.querySelectorAll("button")].find((each) =>
      each.textContent?.startsWith(name),
    );

  async function press(name: string) {
    await act(async () => row(name)!.click());
  }

  // The Firmware and Connection card, its heading, rows and what failed.
  const firmwareCard = () =>
    [...container.querySelectorAll("section")].find(
      (each) =>
        each.querySelector("h3")?.textContent === "Firmware and Connection",
    )!;
  // The Firmware row's line: how a check or an update goes.
  const firmwareLine = () =>
    [...firmwareCard().querySelectorAll("span")].find(
      (each) => each.textContent === "Firmware",
    )?.nextElementSibling?.textContent ?? "";

  // The last request to a path: other parts of Settings ask too.
  const lastRequest = (path: string) =>
    requests.filter((each) => each.path === path).at(-1);

  const lineOf = (name: string) =>
    [...container.querySelectorAll("li")].find((item) =>
      item.textContent?.includes(name),
    )!.textContent;

  it("says an update is available, and asks before starting it", async () => {
    await show();
    // On the device's own line, not under the page's title.
    expect(document.querySelector("#settings-devices > span")).toBeNull();
    expect(lineOf("Office light")).toContain(
      "Update available · Office · Hue Essential",
    );

    await act(async () => buttonNamed("Update").click());
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.textContent).toContain("Update Office light?");
    expect(dialog.textContent).toContain("it can take an hour or more");
    expect(dialog.textContent).toContain("it keeps its current firmware");
    expect(requests.map((each) => each.path)).not.toContain(
      "/api/devices/firmware/update",
    );

    answers["/api/devices/firmware/update"] = () =>
      light("office", "Office light", {
        firmware: firmware({ state: "updating", progress: 0 }),
      });
    await act(async () => buttonNamed("Update").click());

    expect(lastRequest("/api/devices/firmware/update")).toEqual({
      path: "/api/devices/firmware/update",
      json: { id: "office" },
    });
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(lineOf("Office light")).toContain("Updating · starting · Office");
    expect(
      container.querySelector('[aria-label="Office light\'s update"]'),
    ).not.toBeNull();
  });

  it("keeps the update dialog open when the start is refused", async () => {
    answers["/api/devices/firmware/update"] = () => {
      throw new CoreError(409, "conflict");
    };
    await show();
    await act(async () => buttonNamed("Update").click());
    await act(async () => buttonNamed("Update").click());

    const dialog = document.querySelector("[role=dialog]");
    expect(problemLines(dialog?.querySelector("[role=alert]"))).toEqual([
      "Office light's update didn't start",
      "Check this device's firmware status before trying again.",
    ]);
    expect(buttonNamed("Update").disabled).toBe(false);
  });

  it("follows an update live until it ends, and announces how", async () => {
    await show();
    const updating = (progress: number) =>
      light("office", "Office light", {
        firmware: firmware({
          state: "updating",
          progress,
          remainingSeconds: 3000,
          startedAt: "2026-10-30T11:00:00Z",
        }),
      });
    await act(async () =>
      live.publish({ type: "device", id: "office", device: updating(34) }),
    );
    expect(lineOf("Office light")).toContain(
      "Updating · 34% · about 50 minutes left",
    );
    // Stopping is in its Settings, not where Update was.
    expect(buttonNamed("Stop update")).toBeUndefined();

    await act(async () =>
      live.publish({
        type: "device",
        id: "office",
        device: light("office", "Office light", {
          firmware: firmware({
            state: "current",
            startedAt: "2026-10-30T11:00:00Z",
            endedAt: "2026-10-30T11:59:50Z",
            checkedAt: "2026-10-30T11:59:50Z",
          }),
        }),
      }),
    );
    expect(lineOf("Office light")).toContain("Updated just now · Office");
    expect(container.querySelector("[role=status]")!.textContent).toBe(
      "Office light is updated.",
    );
  });

  it.each([
    ["updating", "Stop update"],
    ["waiting", "Cancel update"],
  ] as const)(
    "offers to end a %s update in a device's Settings, as %s",
    async (state, label) => {
      answers["/api/devices/firmware/stop"] = () =>
        light("office", "Office light", { firmware: firmware() });
      devices[1] = light("office", "Office light", {
        firmware: firmware({
          state,
          progress: state === "updating" ? 50 : null,
        }),
      });
      await showSettings();
      // While it runs, it is stopped rather than checked.
      expect(row("Check for update")).toBeUndefined();
      await press(label);

      expect(lastRequest("/api/devices/firmware/stop")).toEqual({
        path: "/api/devices/firmware/stop",
        json: { id: "office" },
      });
      expect(container.querySelector("[role=status]")!.textContent).toBe(
        "Office light's update is stopped.",
      );
    },
  );

  it.each(["updating", "waiting"] as const)(
    "puts how a %s update ended in place of an earlier check, in a device's Settings",
    async (state) => {
      answers["/api/devices/probe"] = () => ({ answeredInMs: 200 });
      devices[1] = light("office", "Office light", {
        firmware: firmware({
          state,
          progress: state === "updating" ? 50 : null,
        }),
      });
      await showSettings();
      await press("Check connection");
      expect(firmwareLine()).toContain(
        `Connected, answered in 0.2 seconds · ${state === "updating" ? "Updating · 50%" : "Updates when it wakes"}`,
      );

      await act(async () =>
        live.publish({
          type: "device",
          id: "office",
          device: light("office", "Office light", {
            firmware: firmware({
              state: "failed",
              problem: "It stopped answering.",
            }),
          }),
        }),
      );

      expect(firmwareLine()).toContain(
        "The update didn't finish. It stopped answering.",
      );
      expect(buttonNamed("Try again")).toBeDefined();
    },
  );

  it("clears an earlier check once an update starts from a device's Settings", async () => {
    answers["/api/devices/probe"] = () => ({ answeredInMs: 200 });
    answers["/api/devices/firmware/update"] = () =>
      light("office", "Office light", {
        firmware: firmware({ state: "updating", progress: 0 }),
      });
    await showSettings();
    await press("Check connection");
    expect(firmwareLine()).toContain("Connected");
    await act(async () => buttonNamed("Update").click());
    await act(async () => buttonNamed("Update").click());

    expect(firmwareLine()).toContain("Updating · starting");
    expect(firmwareLine()).not.toContain("Connected");
  });

  it("keeps newer live firmware when the start response arrives late", async () => {
    let finish!: (device: DeviceInfo) => void;
    answers["/api/devices/firmware/update"] = () =>
      new Promise<DeviceInfo>((resolve) => {
        finish = resolve;
      });
    await show();
    await act(async () => buttonNamed("Update").click());
    await act(async () => buttonNamed("Update").click());
    const started = light("office", "Office light", {
      firmware: firmware({ state: "updating", progress: 0 }),
    });
    await act(async () =>
      live.publish({ type: "device", id: "office", device: started }),
    );
    await act(async () =>
      live.publish({
        type: "device",
        id: "office",
        device: light("office", "Office light", {
          firmware: firmware({
            state: "failed",
            problem: "It stopped answering.",
          }),
        }),
      }),
    );
    await act(async () => finish(started));

    expect(lineOf("Office light")).toContain(
      "The update didn't finish. It stopped answering.",
    );
    expect(buttonNamed("Try again")).toBeDefined();
  });

  it("does not announce a failed update as up to date after checking from a device's Settings", async () => {
    devices[1] = light("office", "Office light");
    answers["/api/devices/firmware/check"] = () =>
      light("office", "Office light", {
        firmware: firmware({
          state: "failed",
          problem: "It stopped answering.",
        }),
      });
    await showSettings();
    await press("Check for update");

    expect(container.querySelector("[role=status]")!.textContent).toBe(
      "An update is available for Office light.",
    );
  });

  it("checks for an update and the connection from a device's Settings", async () => {
    devices[1] = light("office", "Office light");
    answers["/api/devices/firmware/check"] = () =>
      light("office", "Office light", {
        firmware: firmware({
          state: "current",
          checkedAt: "2026-10-30T12:00:00Z",
        }),
      });
    answers["/api/devices/probe"] = () => ({ answeredInMs: 210 });
    await showSettings();

    await press("Check for update");
    expect(lastRequest("/api/devices/firmware/check")).toEqual({
      path: "/api/devices/firmware/check",
      json: { id: "office" },
    });
    expect(firmwareLine()).toContain("Up to date, checked just now");

    await press("Check connection");
    expect(lastRequest("/api/devices/probe")).toEqual({
      path: "/api/devices/probe",
      json: { id: "office" },
    });
    expect(firmwareLine()).toContain("Connected, answered in 0.2 seconds");
  });

  it("says when a check fails, under the Firmware and Connection card", async () => {
    devices[1] = light("office", "Office light");
    answers["/api/devices/probe"] = () => ({ answeredInMs: null });
    answers["/api/devices/firmware/check"] = () => {
      throw new CoreError(500, "app_failed");
    };
    await showSettings();

    await press("Check connection");
    expect(firmwareLine()).toContain(
      "No connection: it didn't answer. Check it's switched on and in range.",
    );
    await press("Check for update");
    // What the press couldn't do is a notice under the card; the Firmware
    // row's line goes back to what it says of the device.
    expect(firmwareLine()).not.toContain("No connection");
    expect(
      problemLines(firmwareCard().querySelector("[data-slot=alert]")),
    ).toEqual([
      "Office light wasn't checked for an update",
      "Zigbee ran into a problem. Try again in a moment.",
    ]);
  });

  it("says when a connection check times out and announces a repeated timeout", async () => {
    answers["/api/devices/probe"] = () => {
      throw new CoreError(504, "timeout");
    };
    await showSettings();
    await press("Check connection");

    const card = firmwareCard();
    expect(problemLines(card.querySelector("[data-slot=alert]"))).toEqual([
      "Office light's connection wasn't checked",
      "Zigbee didn't answer in time. Try again in a moment.",
    ]);
    expect(card.querySelector('[role="alert"]')).toBeNull();
    const status = container.querySelector("[role=status]")!;
    const announcement =
      "Office light's connection wasn't checked. Zigbee didn't answer in time. Try again in a moment.";
    expect(status.textContent).toBe(announcement);

    let refuse!: (error: Error) => void;
    answers["/api/devices/probe"] = () =>
      new Promise((_, reject) => {
        refuse = reject;
      });
    await press("Check connection");
    expect(status.textContent).toBe("");
    await act(async () => refuse(new CoreError(504, "timeout")));
    expect(status.textContent).toBe(announcement);
  });

  it("dims the checks a device cannot have, with why, in its Settings", async () => {
    await showSettings("button");

    expect(row("Check for update")!.disabled).toBe(true);
    expect(row("Check for update")!.textContent).toContain(
      "No updates are offered for it",
    );
    expect(row("Check connection")!.disabled).toBe(true);
    expect(row("Check connection")!.textContent).toContain(
      "It sleeps between presses",
    );
    // With no version, there is no Firmware row.
    expect(firmwareLine()).toBe("");
    expect(
      [...firmwareCard().querySelectorAll("span")].some(
        (each) => each.textContent === "Firmware",
      ),
    ).toBe(false);
  });

  it("shows the firmware a device runs in its Settings", async () => {
    await showSettings();

    const firmwareRow = [...firmwareCard().querySelectorAll("span")]
      .find((each) => each.textContent === "Firmware")!
      .closest("div")!;
    expect(firmwareRow.textContent).toContain("1.126.9");
  });
});
