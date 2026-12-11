// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import type { Me } from "@meetsanctum/auth-protocol";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { pressShownMs } from "../src/device-line";
import {
  light,
  macbook,
  office,
  places,
  remote,
} from "./settings-devices-fixtures";
import {
  admin,
  button,
  container,
  flip,
  live,
  onRemove,
  press,
  requests,
  setDevices,
  settingSwitch,
  show,
  showSettings,
  type,
} from "./settings-devices-harness";

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

function pendingReply<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

// Settings → Devices' list, and what a device's Settings, which its row
// opens, renames, keeps and removes.

describe("Settings → Devices", () => {
  it("is for every client, shared ones too", async () => {
    await show(admin, null);
    expect(container.textContent).toContain("Devices");
    expect(container.textContent).toContain("Add devices");

    await show(
      {
        client: { ...macbook, kind: "shared", personId: null },
        person: null,
      } as unknown as Me,
      null,
    );
    expect(container.textContent).toContain("Add devices");
  });

  it("lists the devices and follows them live", async () => {
    await show(admin);
    expect(container.textContent).toContain("Light");
    expect(container.textContent).toContain(
      "No room · Hue Essential White and Color Ambiance A60",
    );

    await act(async () =>
      live.publish({
        type: "device",
        id: "desk",
        device: light("desk", "Office light", { roomId: "office" }),
      }),
    );
    expect(container.textContent).toContain("Office light");

    // The category's page stays once its last device goes, and says so.
    await act(async () =>
      live.publish({ type: "device", id: "desk", device: null }),
    );
    expect(container.querySelector("h1")?.textContent).toBe("Lights");
    expect(container.textContent).toContain("No lights any more");
    expect(container.textContent).toContain("Lights you add show here");
  });

  it("lists a device with a part of a kind this build does not know", async () => {
    // As a core newer than this build might serve it.
    const valve = { ...light("x", "x").capabilities[0]!, kind: "valve" };
    const withValve = (device: DeviceInfo, own = device.capabilities) =>
      ({ ...device, capabilities: [...own, valve] }) as unknown as DeviceInfo;
    setDevices([
      withValve(light("desk", "Light")),
      withValve(light("tap", "Garden tap"), []),
    ]);
    await show(admin);
    expect(container.textContent).toContain("Light");
    expect(container.textContent).toContain("Garden tap");

    await act(async () =>
      live.publish({
        type: "device",
        id: "drain",
        device: withValve(light("drain", "Drain"), []),
      }),
    );
    expect(container.textContent).toContain("Drain");
  });

  it("takes the device a rename answers with, with a part of a kind this build does not know", async () => {
    const valve = { ...light("x", "x").capabilities[0]!, kind: "valve" };
    // The detail has the device as the shell does, with the parts it knows.
    setDevices([{ ...light("tap", "Garden tap"), capabilities: [] }]);
    const original = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      const answer = await original(path, init);
      return path === "/api/devices/update"
        ? { ...(answer as DeviceInfo), capabilities: [valve] }
        : answer;
    });
    await showSettings("tap");
    await press("Name");
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    await type(dialog.querySelector("input")!, "Hose");
    await act(async () => button("Save").click());
    expect(container.textContent).toContain("Hose");
  });

  it.each([false, true])(
    "leaves History out of a device's Settings when it knows none of its parts (live: %s)",
    async (isLive) => {
      const known = light("tap", "Garden tap");
      const unknown = {
        ...known,
        capabilities: [{ ...known.capabilities[0]!, kind: "valve" }],
      } as unknown as DeviceInfo;
      // The shell has a device with the parts this build knows.
      setDevices([isLive ? known : { ...known, capabilities: [] }]);
      await showSettings("tap");
      if (isLive) {
        expect(settingSwitch("Keep history")).not.toBeNull();
        await act(async () =>
          live.publish({ type: "device", id: unknown.id, device: unknown }),
        );
      }
      expect(container.textContent).toContain("Garden tap");
      expect(settingSwitch("Keep history")).toBeNull();
    },
  );

  it("shows a remote's presses as they happen, for a few seconds", async () => {
    vi.useFakeTimers({
      toFake: [
        "Date",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
    });
    setDevices([light("desk", "Light"), remote]);
    await show(admin, "buttons");
    const press = (action: string) =>
      act(async () =>
        live.publish({
          type: "press",
          device: "remote",
          capability: "button",
          action,
          at: "2026-10-29T12:00:00.000Z",
          isCaptured: false,
        }),
      );
    expect(container.textContent).toContain("Office · Wireless mini switch");
    expect(container.textContent).not.toContain("just now");

    await press("single");
    expect(container.textContent).toContain(
      "Office · Wireless mini switch · Single press just now",
    );
    await act(async () => vi.advanceTimersByTime(pressShownMs - 1_000));
    await press("double");
    await act(async () => vi.advanceTimersByTime(pressShownMs - 1_000));
    expect(container.textContent).toContain("Double press just now");

    await act(async () => vi.advanceTimersByTime(1_000));
    expect(container.textContent).not.toContain("just now");
  });

  it("keeps what changed live while the list was being read", async () => {
    let answer!: (value: DeviceInfo[]) => void;
    const original = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) =>
      path === "/api/devices"
        ? new Promise((resolve) => (answer = resolve as typeof answer))
        : original(path, init),
    );
    await show(admin);

    await act(async () => {
      live.publish({
        type: "device",
        id: "desk",
        device: light("desk", "Office light", { roomId: "office" }),
      });
      live.publish({
        type: "places",
        places: { ...places, rooms: [{ ...office, name: "Study" }] },
      });
    });
    // The answer was read before both changes.
    await act(async () =>
      answer([light("desk", "Light"), light("lamp", "Light 2")]),
    );

    expect(container.textContent).toContain("Office light");
    expect(container.textContent).toContain("Study · Hue");
    expect(container.textContent).toContain("Light 2");
    expect(container.textContent).not.toMatch(/Light(?! 2)No room/);
  });

  it("opens a device's Settings from its row, which has no menu any more", async () => {
    await show(admin);
    expect(
      container.querySelector('button[aria-label="Light: more"]'),
    ).toBeNull();
    expect(container.textContent).not.toContain("Rename");
  });

  it("renames a device, and an empty name names it after its room", async () => {
    await showSettings();
    await press("Name");
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;

    await type(dialog.querySelector("input")!, "  ");
    await act(async () => button("Save").click());

    expect(requests).toContainEqual({
      path: "/api/devices/update",
      json: { id: "desk", name: null },
    });
  });

  it("stops keeping a device's history once asked, which deletes it, and keeps it again", async () => {
    await showSettings();
    expect(settingSwitch("Keep history")?.getAttribute("aria-checked")).toBe(
      "true",
    );
    await flip("Keep history");
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.textContent).toContain("Stop keeping Light's history?");
    expect(dialog.textContent).toContain(
      "Sanctum deletes what it has kept of it",
    );
    await act(async () => button("Delete history").click());
    expect(requests).toContainEqual({
      path: "/api/history/keep",
      json: { device: "desk", kept: false },
    });

    expect(settingSwitch("Keep history")?.getAttribute("aria-checked")).toBe(
      "false",
    );
    await flip("Keep history");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(requests.at(-1)).toEqual({
      path: "/api/history/keep",
      json: { device: "desk", kept: true },
    });
    expect(settingSwitch("Keep history")?.getAttribute("aria-checked")).toBe(
      "true",
    );
  });

  it("removes a device, and by force once its driver could not", async () => {
    await showSettings();
    onRemove(({ force }) => {
      if (!force) throw new CoreError(500, "app_failed");
    });
    await press("Remove device");
    const dialog = document.querySelector<HTMLElement>("[role=dialog]")!;
    expect(dialog.textContent).toContain(
      "It leaves the Zigbee network and Sanctum forgets it",
    );

    await act(async () => button("Remove").click());
    expect(dialog.textContent).toContain("Light did not answer");
    await act(async () => button("Remove anyway").click());

    expect(
      requests.filter((each) => each.path === "/api/devices/remove"),
    ).toEqual([
      { path: "/api/devices/remove", json: { id: "desk", force: false } },
      { path: "/api/devices/remove", json: { id: "desk", force: true } },
    ]);
    // The device is gone, which closes its detail.
    expect(container.textContent).toBe("Gone");
  });

  it.each([
    ["Name", "Save", "/api/devices/update", "Light wasn't renamed"],
    [
      "Keep history",
      "Delete history",
      "/api/history/keep",
      "Light's history wasn't deleted",
    ],
    ["Remove device", "Remove", "/api/devices/remove", "Light wasn't removed"],
  ])(
    "says what failed when submitting %s",
    async (choice, submit, path, title) => {
      await showSettings();
      if (choice === "Keep history") await flip(choice);
      else await press(choice);
      vi.mocked(coreJson).mockRejectedValueOnce(
        new CoreError(404, "not_found"),
      );

      await act(async () => button(submit).click());

      expect(coreJson).toHaveBeenLastCalledWith(path, expect.anything());
      const dialog = document.querySelector("[role=dialog]")!;
      const alert = dialog.querySelector("[role=alert]")!;
      expect(
        [
          ...alert.querySelectorAll(
            "[data-slot=alert-title], [data-slot=alert-description]",
          ),
        ].map((line) => line.textContent),
      ).toEqual([title, "It isn't there any more."]);
      expect(button(submit).disabled).toBe(false);
    },
  );

  it("does not offer force when an earlier removal fails late", async () => {
    await showSettings();
    await press("Remove device");
    const answer = pendingReply<never>();
    vi.mocked(coreJson).mockImplementationOnce(() => answer.promise);
    await act(async () => button("Remove").click());
    await act(async () => button("Cancel").click());
    await press("Remove device");
    await act(async () => answer.reject(new CoreError(500, "app_failed")));
    expect(button("Remove anyway")).toBeUndefined();
    expect(document.querySelector("[role=dialog]")!.textContent).toContain(
      "Remove Light?",
    );
    await act(async () => button("Remove").click());
    expect(requests).toContainEqual({
      path: "/api/devices/remove",
      json: { id: "desk", force: false },
    });
  });

  it("keeps the name being typed in Rename when the device changes live", async () => {
    await showSettings();
    await press("Name");
    const input = () =>
      document.querySelector<HTMLInputElement>("[role=dialog] input")!;
    await type(input(), "Desk lamp");
    await act(async () =>
      live.publish({
        type: "device",
        id: "desk",
        device: light("desk", "Light", { roomId: "office" }),
      }),
    );
    expect(input().value).toBe("Desk lamp");
  });
});
