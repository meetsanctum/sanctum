// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { showAsOf } from "../src/device-parts";
import { DeviceSettings } from "../src/device-settings";
import {
  ShowAsDialog,
  showAsGroups,
  showsAsInDialog,
} from "../src/show-as-dialog";
import { light, office } from "./settings-devices-fixtures";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

// Show as: what the household may show a device as, in the General card of
// its Settings and beside its room in Add devices.

const lamp = light("desk", "Light");
const sensor: DeviceInfo = {
  ...light("hall", "Hall contact sensor"),
  type: "contact",
  shownAs: null,
  ownType: "contact",
  capabilities: [],
};
const door: DeviceInfo = {
  ...sensor,
  name: "Hall door",
  type: "door",
  shownAs: "door",
};
const plugLight: DeviceInfo = {
  ...light("floor", "Floor lamp"),
  type: "light",
  shownAs: "light",
  ownType: "plug",
};

describe("what a device may be shown as", () => {
  it("is its own type first, then the types it lists, by their titles", () => {
    expect(showAsOf("en", sensor)).toMatchObject({
      current: "contact",
      options: [
        { id: "contact", title: "Contact sensor" },
        { id: "door", title: "Door" },
        { id: "window", title: "Window" },
      ],
    });
    // The same for one shown as a door, with the door in effect.
    expect(showAsOf("en", door)).toMatchObject({
      current: "door",
      options: [
        { id: "contact", title: "Contact sensor" },
        { id: "door", title: "Door" },
        { id: "window", title: "Window" },
      ],
    });
  });

  it("saves no choice for the device's own type", () => {
    const showAs = showAsOf("en", door)!;
    expect(showAs.choice("window")).toBe("window");
    expect(showAs.choice("door")).toBe("door");
    expect(showAs.choice("contact")).toBeNull();
    expect(showAs.choice("light")).toBeNull();
  });

  it("is a plug, a light or an appliance for a plug, and a switch, a light or an appliance for a switch, by its own type", () => {
    const plug = showAsOf("en", plugLight)!;
    expect(plug.current).toBe("light");
    expect(plug.options.slice(0, 3)).toEqual([
      { id: "plug", title: "Plug" },
      { id: "light", title: "Light" },
      { id: "air-purifier", title: "Air purifier" },
    ]);
    expect(plug.options).toHaveLength(15);
    expect(
      showAsOf("en", { ...plugLight, ownType: "switch" })!.options.slice(0, 2),
    ).toEqual([
      { id: "switch", title: "Switch" },
      { id: "light", title: "Light" },
    ]);
    expect(showAsOf("de", plugLight)?.options.slice(0, 2)).toEqual([
      { id: "plug", title: "Steckdose" },
      { id: "light", title: "Licht" },
    ]);
    expect(plug.choice("plug")).toBeNull();
    expect(plug.choice("fridge")).toBe("fridge");
  });

  it("lists a plug's choices in a dialog, the light, the appliances and what stays on, each by title with an Other last", () => {
    expect(showsAsInDialog(plugLight)).toBe(true);
    expect(showsAsInDialog(sensor)).toBe(false);
    const titles = (language: "en" | "de") => {
      const groups = showAsGroups(language, plugLight)!;
      return [
        groups.own.title,
        ...groups.groups.map(
          ({ group, options }) =>
            `${group}: ${options.map((each) => each.title).join(", ")}`,
        ),
      ];
    };
    expect(titles("en")).toEqual([
      "Plug",
      "light: Light",
      "appliances: Air purifier, Coffee machine, Dehumidifier, Dishwasher, Dryer, Fan, Heater, Washing machine, Appliance",
      "alwaysOn: Freezer, Fridge, Router, Always-on device",
    ]);
    expect(titles("de")).toEqual([
      "Steckdose",
      "light: Licht",
      "appliances: Geschirrspüler, Heizgerät, Kaffeemaschine, Luftentfeuchter, Luftreiniger, Trockner, Ventilator, Waschmaschine, Gerät",
      "alwaysOn: Gefrierschrank, Kühlschrank, Router, Ständig laufendes Gerät",
    ]);
  });

  it("is nothing for a device that can only be shown as what it is", () => {
    expect(showAsOf("en", lamp)).toBeNull();
  });
});

describe("Show as, where it is chosen", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  const enter = (element: Element) =>
    act(async () =>
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      ),
    );

  const items = (role: string) => [
    ...document.querySelectorAll<HTMLElement>(`[role=${role}]`),
  ];

  // A row of the device's Settings, by the name it starts with.
  const row = (name: string) =>
    [...document.querySelectorAll<HTMLButtonElement>("button")].find((each) =>
      each.textContent?.startsWith(name),
    );

  async function showSettings(device: DeviceInfo) {
    vi.mocked(coreJson).mockReset();
    vi.mocked(coreJson).mockImplementation(async (path, init = {}) =>
      path === "/api/devices/update"
        ? { ...device, ...(init.json as object) }
        : [],
    );
    const nothing = () => undefined;
    await act(async () =>
      root.render(
        <DeviceSettings
          device={device}
          devices={[device]}
          rooms={[office]}
          appName={null}
          onChanged={nothing}
          onRemoved={nothing}
        />,
      ),
    );
  }

  const saved = () =>
    vi
      .mocked(coreJson)
      .mock.calls.filter(([path]) => path === "/api/devices/update");

  it("is picked from a menu in a contact sensor's General card, with a mark on the one in effect", async () => {
    await showSettings(door);
    const trigger = row("Show as")!;
    expect(trigger.textContent).toContain("Door");
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");

    await enter(trigger);
    const options = items("menuitemradio");
    expect(options.map((each) => each.textContent)).toEqual([
      "Contact sensor",
      "Door",
      "Window",
    ]);
    expect(options.map((each) => each.getAttribute("aria-checked"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    await act(async () => options[2]!.click());
    expect(saved()).toEqual([
      [
        "/api/devices/update",
        { method: "POST", json: { id: door.id, shownAs: "window" } },
      ],
    ]);
  });

  it("is not in the Settings of a device that can only be shown as what it is", async () => {
    await showSettings(lamp);
    expect(row("Show as")).toBeUndefined();
    expect(row("Room")).toBeDefined();
  });

  it("opens a dialog from a plug's General card, where the choices are too many for a menu", async () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    await showSettings(plugLight);
    const trigger = row("Show as")!;
    expect(trigger.textContent).toContain("Light");
    expect(trigger.getAttribute("aria-haspopup")).toBeNull();
    await act(async () => trigger.click());
    expect(document.querySelector("[role=dialog]")?.textContent).toContain(
      "Show Floor lamp as",
    );
    expect(saved()).toEqual([]);
  });

  describe("the dialog", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.stubGlobal(
        "ResizeObserver",
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      );
    });
    afterEach(() => vi.useRealTimers());

    async function showDialog(
      device: DeviceInfo,
      roomName: string | null = "Living Room",
    ) {
      const onShowAs = vi
        .fn<(device: DeviceInfo, shownAs: unknown) => Promise<boolean>>()
        .mockResolvedValue(true);
      const onName = vi.fn<(device: DeviceInfo, name: string) => void>();
      const onClose = vi.fn<() => void>();
      const render = (current: DeviceInfo | undefined, room = roomName) =>
        act(async () =>
          root.render(
            <ShowAsDialog
              device={current}
              roomName={room}
              onShowAs={onShowAs}
              onName={onName}
              onClose={onClose}
            />,
          ),
        );
      await render(device);
      return { onShowAs, onName, onClose, render };
    }

    const radio = (label: string) =>
      document.querySelector<HTMLButtonElement>(
        `[role=radio][aria-label="${label}"]`,
      )!;
    const typeAnswer = (value: string) =>
      act(async () => {
        const field = document.querySelector(
          "[role=dialog] input[data-slot=input]",
        )!;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(field, value);
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
    const done = () =>
      [...document.querySelectorAll("button")].find(
        (each) => each.textContent === "Done",
      )!;

    it("marks the choice in effect, under its group's heading", async () => {
      await showDialog(plugLight);
      expect(document.body.textContent).toContain("Show Floor lamp as");
      expect(radio("Light").getAttribute("aria-checked")).toBe("true");
      expect(radio("Plug").getAttribute("aria-checked")).toBe("false");
      const fridge = radio("Fridge").closest("[role=group]")!;
      expect(
        document.getElementById(fridge.getAttribute("aria-labelledby")!)
          ?.textContent,
      ).toBe("Always on");
      expect(radio("Other, an appliance")).toBeTruthy();
      expect(radio("Other, always on")).toBeTruthy();
    });

    it("saves where a pick settles, and at once on closing", async () => {
      const { onShowAs, onClose } = await showDialog(plugLight);
      await act(async () => radio("Fan").click());
      await act(async () => vi.advanceTimersByTime(300));
      await act(async () => radio("Heater").click());
      await act(async () => vi.advanceTimersByTime(100));
      expect(onShowAs).not.toHaveBeenCalled();
      await act(async () => vi.advanceTimersByTime(300));
      expect(onShowAs).toHaveBeenCalledExactlyOnceWith(plugLight, "heater");
      await act(async () => radio("Plug").click());
      await act(async () => done().click());
      expect(onShowAs).toHaveBeenLastCalledWith(plugLight, null);
      expect(onShowAs).toHaveBeenCalledTimes(2);
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("restores the latest saved choice after failure and lets the same choice be retried", async () => {
      const { onShowAs, render } = await showDialog(plugLight);
      await act(async () => radio("Heater").click());
      await act(async () => vi.advanceTimersByTime(400));
      const heater: DeviceInfo = {
        ...plugLight,
        type: "heater",
        shownAs: "heater",
      };
      await render(heater);

      onShowAs.mockResolvedValueOnce(false);
      await act(async () => radio("Fan").click());
      await act(async () => vi.advanceTimersByTime(400));
      expect(radio("Heater").getAttribute("aria-checked")).toBe("true");
      expect(radio("Fan").getAttribute("aria-checked")).toBe("false");
      await act(async () => radio("Fan").click());
      await act(async () => vi.advanceTimersByTime(400));
      expect(onShowAs).toHaveBeenLastCalledWith(heater, "fan");
      expect(onShowAs).toHaveBeenCalledTimes(3);
    });

    it("keeps a newer pick when an earlier save fails", async () => {
      const { onShowAs } = await showDialog(plugLight);
      let fail!: (saved: boolean) => void;
      onShowAs.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            fail = resolve;
          }),
      );
      await act(async () => radio("Fan").click());
      await act(async () => vi.advanceTimersByTime(400));
      await act(async () => radio("Heater").click());
      await act(async () => fail(false));
      expect(radio("Heater").getAttribute("aria-checked")).toBe("true");
      await act(async () => vi.advanceTimersByTime(400));
      expect(onShowAs).toHaveBeenLastCalledWith(plugLight, "heater");
    });

    it.each([null, "Living Room", "R".repeat(60)])(
      "keeps the complete name within its limit in room %s",
      async (room) => {
        const { onName } = await showDialog(plugLight, room);
        await act(async () => radio("Other, an appliance").click());
        const field = document.querySelector<HTMLInputElement>(
          "[role=dialog] input[data-slot=input]",
        )!;
        const limit = Math.min(80, 120 - (room ? room.length + 1 : 0));
        expect(field.maxLength).toBe(limit);
        await typeAnswer("A".repeat(80));
        expect(field.value).toHaveLength(limit);
        await act(async () => done().click());
        expect(onName).toHaveBeenCalledExactlyOnceWith(
          plugLight,
          `${room ? `${room} ` : ""}${"A".repeat(limit)}`,
        );
      },
    );

    it("saves a pick still waiting when the dialog goes", async () => {
      const { onShowAs } = await showDialog(plugLight);
      await act(async () => radio("Fan").click());
      expect(onShowAs).not.toHaveBeenCalled();
      await act(async () => root.render(<></>));
      expect(onShowAs).toHaveBeenCalledExactlyOnceWith(plugLight, "fan");
    });

    it("cuts the name to fit if the room's name grows before closing", async () => {
      const { onName, onClose, render } = await showDialog(plugLight);
      await act(async () => radio("Other, an appliance").click());
      await typeAnswer("A".repeat(80));
      await render(plugLight, "R".repeat(60));
      await act(async () => done().click());
      expect(onName).toHaveBeenCalledExactlyOnceWith(
        plugLight,
        `${"R".repeat(60)} ${"A".repeat(59)}`,
      );
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("asks what an Other is, and names the device after its room", async () => {
      const { onShowAs, onName } = await showDialog(plugLight);
      await act(async () => radio("Other, an appliance").click());
      const label = [...document.querySelectorAll("label")].find(
        (each) => each.textContent === "What is it?",
      )!;
      const field = document.getElementById(label.htmlFor) as HTMLInputElement;
      expect(field.type).toBe("text");
      await act(async () => {
        const set = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!;
        set.call(field, "Aquarium");
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      expect(document.body.textContent).toContain("Named Living Room Aquarium");
      await act(async () => done().click());
      expect(onShowAs).toHaveBeenCalledExactlyOnceWith(
        plugLight,
        "other-appliance",
      );
      expect(onName).toHaveBeenCalledExactlyOnceWith(
        plugLight,
        "Living Room Aquarium",
      );
    });
  });
});
