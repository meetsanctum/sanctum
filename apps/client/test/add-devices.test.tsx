// @vitest-environment jsdom
import type { AppInfo, PairingInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { AddDevices } from "../src/add-devices";
import { coreJson } from "../src/core-fetch";
import {
  core,
  example,
  live,
  named,
  page,
  plug,
  root,
  show,
  way,
} from "./add-devices-support";
import { office, zigbee } from "./settings-devices-fixtures";

// The first page's words with no way to add devices: its heading and line.
const emptyWords = () =>
  [...page().querySelectorAll("[role=status] h3, [role=status] p")].map(
    (each) => each.textContent,
  );
const openAppsButton = () =>
  [...page().querySelectorAll("button")].find(
    (button) => button.textContent === "Open Apps",
  );

describe("Add devices, choosing what to add", () => {
  it("asks what you are adding, with what was found and each radio", async () => {
    await show();

    expect(page().querySelector("h3")!.textContent).toBe(
      "What are you adding?",
    );
    expect(
      [...page().querySelectorAll("li")].map((card) => card.textContent),
    ).toEqual([
      "Devices foundAlready on your Wi‑Fi2 foundStart",
      "ZigbeeLights, sensors and remotesStart",
    ]);
    // Nothing joins until a radio is chosen.
    expect(core.requests).toEqual([]);
  });

  it("offers what was found while a driver finds devices, though nothing is found yet", async () => {
    core.adding = { ...core.adding, finders: ["sanctum.example"], found: [] };
    await show();

    expect(page().querySelector("li")!.textContent).toBe(
      "Devices foundAlready on your Wi‑FiNone foundStart",
    );
    await way("Devices found");
    expect(page().textContent).toContain(
      "Nothing found yet. Check your device is switched on and connected to your Wi‑Fi.",
    );
    expect(document.querySelector("[data-slot=overlay-footer]")).toBeNull();
  });

  it.each([
    { version: "1.0.0", word: "Restarting" },
    { version: "2.0.0", word: "Updating" },
  ])(
    "shows Devices found as $word while its drivers come back",
    async ({ version, word }) => {
      const finder: AppInfo = {
        ...example,
        name: "ESPHome",
        id: "sanctum.esphome",
        adds: { finds: true },
        state: "waiting",
        version: "1.0.0",
        run: {
          since: "2026-10-29T12:00:00.000Z",
          update: {
            stage: "updating",
            from: "1.0.0",
            to: "1.0.0",
            queued: true,
          },
        },
      };
      const other: AppInfo = {
        ...finder,
        id: "sanctum.apple-home-devices",
        name: "Apple Home Devices",
        version,
        run: {
          since: "2026-10-29T12:00:00.000Z",
          update: {
            stage: "updating",
            from: "1.0.0",
            to: version,
            queued: true,
          },
        },
      };
      await act(async () =>
        root.render(
          <AddDevices
            open
            onOpenChange={() => undefined}
            devices={[]}
            rooms={[office]}
            apps={[finder, other]}
            adding={{ ...core.adding, drivers: [], found: [], finders: [] }}
            live={live}
            onChanged={() => {}}
          />,
        ),
      );
      expect(
        page().querySelector('button[aria-disabled="true"]')?.textContent,
      ).toBe(`Devices foundAlready on your Wi‑Fi${word}`);
    },
  );

  it("says what to plug in where the home never had a Zigbee adapter, and otherwise that nothing adds devices", async () => {
    // No app lets devices join: Zigbee waits for its adapter.
    core.adding = { ...core.adding, drivers: [], found: [] };
    const render = (
      notSetUp?: Parameters<typeof AddDevices>[0]["notSetUp"],
      waitingFor = "Waiting for Zigbee2MQTT",
    ) =>
      act(async () =>
        root.render(
          <AddDevices
            open
            onOpenChange={() => undefined}
            devices={[]}
            rooms={[office]}
            apps={[
              {
                ...zigbee,
                state: "waiting",
                run: {
                  since: "2026-10-29T12:00:00.000Z",
                  waitingFor,
                  ownWait: true,
                },
              },
            ]}
            adding={core.adding}
            notSetUp={notSetUp}
            live={live}
            onChanged={() => {}}
          />,
        ),
      );

    await render([
      {
        service: "zigbee2mqtt",
        problem: "No Zigbee coordinator is plugged in",
        apps: ["sanctum.zigbee"],
      },
    ]);
    // Its card stays in place, dimmed, saying what to plug in.
    const card = page().querySelector("button")!;
    expect(card.textContent).toBe(
      "ZigbeePlug in a Zigbee adapter to add Zigbee devices.Not set upStart",
    );
    expect(card.disabled).toBe(true);
    expect(emptyWords()).toEqual([]);

    await render();
    expect(emptyWords()).toEqual([
      "No app that adds devices is running",
      "Zigbee is waiting for Zigbee2MQTT. It shows here once it's running.",
    ]);
    expect(page().textContent).not.toContain("Plug in a Zigbee adapter");

    await render(undefined, "Its adapter is busy");
    expect(emptyWords()).toEqual([
      "No app that adds devices is running",
      "Zigbee is waiting: Its adapter is busy. It shows here once it's running.",
    ]);
  });

  it.each([
    ["off", "Zigbee is off. Turn it on in Apps.", true],
    ["paused", "Zigbee is paused. Start it again in Apps.", true],
    [
      "failed",
      "Zigbee stopped after 5 failures in 10 minutes. Start it again in Apps.",
      true,
    ],
    [
      "stopped",
      "Zigbee isn't running. It starts again when Sanctum restarts.",
      false,
    ],
    [
      "waiting",
      "Zigbee is waiting for its data to come back. It shows here once it's running.",
      false,
    ],
    [
      "restarting",
      "Zigbee is restarting. It shows here once it's running.",
      false,
    ],
  ] as const)(
    "says Zigbee is %s, without suggesting an adapter, when the core's reason stops it",
    async (state, line, opensApps) => {
      core.adding = { ...core.adding, drivers: [], found: [] };
      await act(async () =>
        root.render(
          <AddDevices
            open
            onOpenChange={() => undefined}
            devices={[]}
            rooms={[office]}
            apps={[
              {
                ...zigbee,
                state,
                permissions: state === "paused" ? [] : zigbee.permissions,
                run: {
                  since: "2026-10-29T12:00:00.000Z",
                  waitingFor: "Waiting for its data to come back",
                  waitingCode: "dataBack",
                },
              },
            ]}
            adding={core.adding}
            notSetUp={[
              {
                service: "zigbee2mqtt",
                problem: "No Zigbee coordinator is plugged in",
                apps: [zigbee.id],
              },
            ]}
            live={live}
            onChanged={() => {}}
            onOpenApps={() => undefined}
          />,
        ),
      );

      expect(emptyWords()).toEqual([
        "No app that adds devices is running",
        line,
      ]);
      expect(Boolean(openAppsButton())).toBe(opensApps);
      expect(page().textContent).not.toContain("Plug in a Zigbee adapter");
    },
  );

  it("names each app that adds devices and isn't running, then opens Apps once closed", async () => {
    core.adding = { ...core.adding, drivers: [], found: [] };
    const onOpenChange = vi.fn();
    const onOpenApps = vi.fn(() =>
      expect(onOpenChange).toHaveBeenCalledWith(false),
    );
    await act(async () =>
      root.render(
        <AddDevices
          open
          onOpenChange={onOpenChange}
          devices={[]}
          rooms={[office]}
          apps={[
            { ...zigbee, state: "off" },
            {
              ...zigbee,
              id: "sanctum.esphome",
              name: "ESPHome",
              state: "failed",
            },
            { ...example, permissions: [], requests: [], state: "off" },
            {
              ...zigbee,
              id: "sanctum.apple-home-devices",
              name: "Apple Home Devices",
              state: "starting",
            },
          ]}
          adding={core.adding}
          live={live}
          onChanged={() => {}}
          onOpenApps={onOpenApps}
        />,
      ),
    );

    expect(emptyWords()).toEqual([
      "No app that adds devices is running",
      "Zigbee is off. ESPHome stopped after 5 failures in 10 minutes. Apple Home Devices is starting. Start Zigbee and ESPHome again in Apps.",
    ]);
    await act(async () => openAppsButton()!.click());
    expect(onOpenApps).toHaveBeenCalledOnce();
  });

  it("says the home has no app that adds devices, and opens Apps to add one", async () => {
    core.adding = { ...core.adding, drivers: [], found: [] };
    const onOpenApps = vi.fn();
    await act(async () =>
      root.render(
        <AddDevices
          open
          onOpenChange={() => undefined}
          devices={[]}
          rooms={[office]}
          apps={[]}
          adding={core.adding}
          live={live}
          onChanged={() => {}}
          onOpenApps={onOpenApps}
        />,
      ),
    );

    expect(emptyWords()).toEqual([
      "No app in this home adds devices yet",
      "Add one in Apps, such as Zigbee or ESPHome.",
    ]);
    await act(async () => openAppsButton()!.click());
    expect(onOpenApps).toHaveBeenCalledOnce();
  });

  it("describes a restarting radio beside active discovery and keeps its focus", async () => {
    const since = "2026-10-29T12:00:00.000Z";
    const waiting: AppInfo = {
      ...zigbee,
      adds: { joins: true },
      state: "waiting",
      run: {
        since,
        update: {
          stage: "updating",
          from: zigbee.version,
          to: zigbee.version,
          queued: true,
        },
      },
    };
    const draw = async (radio: AppInfo, drivers: string[]) => {
      await act(async () =>
        root.render(
          <AddDevices
            open
            onOpenChange={() => undefined}
            devices={core.devices}
            rooms={[office]}
            apps={[radio, example]}
            adding={{ ...core.adding, drivers }}
            live={live}
            onChanged={() => {}}
          />,
        ),
      );
    };
    await draw(waiting, []);
    const radio = page().querySelector<HTMLButtonElement>(
      'button[aria-disabled="true"]',
    )!;
    expect(
      document.getElementById(radio.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("The dimmed choices are back once Zigbee is running.");
    expect(radio.textContent).toContain("Restarting");
    expect(radio.textContent).not.toContain("Start");
    radio.focus();
    await act(async () => radio.click());
    expect(core.requests).toEqual([]);

    await draw({ ...waiting, state: "running", run: { since } }, []);
    expect(document.activeElement).toBe(radio);
    expect(radio.getAttribute("aria-disabled")).toBe("true");

    await act(async () =>
      live.publish({
        type: "pairing",
        pairing: { ...core.adding, drivers: [zigbee.id] },
      }),
    );
    expect(document.activeElement).toBe(radio);
    expect(radio.hasAttribute("aria-disabled")).toBe(false);
  });

  it("drops a dimmed radio when pairing never lists it after the app starts", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const draw = (state: AppInfo["state"]) =>
      act(async () =>
        root.render(
          <AddDevices
            open
            onOpenChange={() => undefined}
            devices={core.devices}
            rooms={[office]}
            apps={[{ ...zigbee, adds: { joins: true }, state }, example]}
            adding={{ ...core.adding, drivers: [] }}
            live={live}
            onChanged={() => {}}
          />,
        ),
      );

    await draw("restarting");
    await act(async () => vi.advanceTimersByTime(1_000));
    expect(page().textContent).toContain("Zigbee");

    await draw("running");
    expect(page().textContent).toContain("Waiting for radios to be ready.");
    expect(page().textContent).toContain("Zigbee");

    await act(async () => vi.advanceTimersByTime(500));
    await draw("running");
    await act(async () => vi.advanceTimersByTime(500));
    expect(page().textContent).not.toContain("Zigbee");
    expect(page().textContent).not.toContain("Waiting for radios to be ready.");
  });

  it("offers a radio once its app starts letting devices join", async () => {
    core.adding = { ...core.adding, drivers: [] };
    await show();
    expect(page().textContent).not.toContain("Zigbee");

    await act(async () =>
      live.publish({
        type: "pairing",
        pairing: { ...core.adding, drivers: [zigbee.id] },
      }),
    );

    expect(page().textContent).toContain("ZigbeeLights, sensors and remotes");
  });

  it("offers only what was found when no app lets devices join", async () => {
    core.adding = { ...core.adding, drivers: [] };

    await show();

    expect(page().querySelectorAll("li")).toHaveLength(1);
    expect(page().querySelector("[role=alert]")).toBeNull();
  });

  it("starts each page at the top even when the previous page was scrolled", async () => {
    await show();
    const viewport = page().closest<HTMLElement>(
      "[data-slot=scroll-area-viewport]",
    )!;

    viewport.scrollTop = 100;
    await way("Devices found");
    expect(viewport.scrollTop).toBe(0);

    viewport.scrollTop = 200;
    await act(async () => named("Back to Add devices").click());
    expect(viewport.scrollTop).toBe(0);
  });

  it("follows found devices from its own pairing updates", async () => {
    await show(undefined, false);
    await act(async () =>
      live.publish({
        type: "pairing",
        pairing: { ...core.adding, found: [plug] },
      }),
    );
    await way("Devices found");

    expect(page().textContent).not.toContain("Kitchen sensor");
    expect(page().textContent).toContain("Living room plug");
  });

  it("keeps a live update that arrives before an older read of its own", async () => {
    let finish!: (info: PairingInfo) => void;
    const answered = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation((path, init) =>
      path === "/api/devices/pairing"
        ? new Promise((done) => (finish = done as never))
        : answered(path, init),
    );
    await show(undefined, false);

    await act(async () => live.refresh());
    await act(async () =>
      live.publish({
        type: "pairing",
        pairing: { ...core.adding, found: [plug] },
      }),
    );
    await act(async () => finish({ ...core.adding, found: [] }));
    await way("Devices found");

    expect(page().textContent).toContain("Living room plug");
  });
});
