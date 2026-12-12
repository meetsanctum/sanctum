// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { deviceDetailFixture } from "./device-detail-fixture";
import { unknownHome } from "./home-fixtures";
import { plugOn } from "./place-pages-fixtures";
import { problemLines } from "./problem-lines";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

const view = deviceDetailFixture();
const plug: DeviceInfo = { ...plugOn(true), type: "plug", ownType: "plug" };
const button = (name: string, scope: ParentNode = view.dialog()) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find((each) =>
    each.textContent?.startsWith(name),
  )!;
const nestedDialog = () =>
  [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].find(
    (each) => each !== view.dialog(),
  );

it.each(["room", "firmware"])(
  "keeps a device removed while its %s save is pending gone",
  async (kind) => {
    view.devices = [
      {
        ...plug,
        firmware: {
          version: "1.0",
          updatable: true,
          sleeps: false,
          state: null,
          progress: null,
          remainingSeconds: null,
          problem: null,
          checkedAt: null,
          startedAt: null,
          endedAt: null,
        },
      },
    ];
    await view.open("plug/power", { openPage: "settings" });
    const path =
      kind === "room" ? "/api/devices/update" : "/api/devices/firmware/check";
    let finish!: (device: DeviceInfo) => void;
    const original = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation((asked, init) =>
      asked === path
        ? new Promise<DeviceInfo>((resolve) => (finish = resolve))
        : original(asked, init),
    );
    if (kind === "room") {
      await act(async () => {
        button("Room").dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      });
      await act(async () => {
        [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")]
          .find((each) => each.textContent === "Hall")!
          .click();
      });
    } else {
      await act(async () => button("Check for update").click());
    }
    expect(finish).toBeTypeOf("function");
    await act(async () =>
      view.live.publish({ type: "device", id: plug.id, device: null }),
    );
    expect(view.dialog()).toBeNull();
    await act(async () => finish({ ...plug, roomId: "hall" }));
    expect(view.dialog()).toBeNull();
  },
);

it.each(["removed", "changed"])(
  "ignores a rename reply after the device is %s live",
  async (kind) => {
    view.devices = [plug];
    await view.open("plug/power", { openPage: "settings" });
    await act(async () => button("Name").click());
    const input = nestedDialog()!.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "Office Plug");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    let finish!: (device: DeviceInfo) => void;
    vi.mocked(coreJson).mockImplementationOnce(
      () => new Promise<DeviceInfo>((resolve) => (finish = resolve)),
    );
    await act(async () => button("Save", nestedDialog()).click());
    expect(coreJson).toHaveBeenCalledWith("/api/devices/update", {
      method: "POST",
      json: { id: plug.id, name: "Office Plug" },
    });
    await act(async () =>
      view.live.publish({
        type: "device",
        id: plug.id,
        device: kind === "removed" ? null : { ...plug, name: "Hall Plug" },
      }),
    );
    if (kind === "removed") expect(view.dialog()).toBeNull();
    await act(async () => finish({ ...plug, name: "Office Plug" }));
    if (kind === "removed") {
      expect(view.dialog()).toBeNull();
    } else {
      expect(nestedDialog()).toBeUndefined();
      expect(view.dialog().querySelector("h2")?.textContent).toBe("Hall Plug");
      expect(button("Name").textContent).toContain("Hall Plug");
    }
  },
);

it("finishes Repair after the device changes live while its request is pending", async () => {
  const broken: DeviceInfo = {
    ...plug,
    problem: {
      id: "pairingLost",
      words: "Its pairing was removed",
      repair: { help: "Pair it again.", asks: [] },
    },
  };
  view.devices = [broken];
  await view.open("plug/power", { openPage: "settings" });
  await act(async () => button("Repair").click());
  let finish!: (value: { repaired: DeviceInfo }) => void;
  vi.mocked(coreJson).mockImplementationOnce(
    () => new Promise((resolve) => (finish = resolve)),
  );
  await act(async () => button("Repair", nestedDialog()).click());
  expect(button("Repairing", nestedDialog()).disabled).toBe(true);
  const changed = {
    ...broken,
    name: "Office Plug",
    problem: {
      ...broken.problem!,
      repair: { help: "Pair it once more.", asks: [] },
    },
  };
  await act(async () =>
    view.live.publish({ type: "device", id: plug.id, device: changed }),
  );
  expect(nestedDialog()?.textContent).toContain("Pair it once more.");
  await act(async () => finish({ repaired: { ...broken, problem: null } }));
  expect(nestedDialog()).toBeUndefined();
  expect(view.dialog().querySelector("[role=status]")?.textContent).toBe(
    "Kettle is repaired.",
  );
  expect(view.dialog().querySelector("h2")?.textContent).toBe("Office Plug");
});

it("keeps Show as and its typed name open when a plug becomes always on", async () => {
  view.devices = [plug];
  await view.open("plug/power", { openPage: "settings" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const original = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    if (path !== "/api/devices/update") return original(path, init);
    const changes = init?.json as Partial<DeviceInfo>;
    view.devices = [
      { ...view.devices[0]!, ...changes, type: "other-stays-on" },
    ];
    return view.devices[0];
  });
  await act(async () => button("Show as").click());
  await act(async () =>
    nestedDialog()!
      .querySelector<HTMLButtonElement>('[aria-label="Other, always on"]')!
      .click(),
  );
  const input = nestedDialog()!.querySelector<HTMLInputElement>(
    "input[data-slot=input]",
  )!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, "Aquarium");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => vi.advanceTimersByTime(400));
  expect(nestedDialog()?.querySelector("input[data-slot=input]")).toBe(input);
  expect(input.value).toBe("Aquarium");
  await act(async () => button("Done", nestedDialog()).click());
  expect(coreJson).toHaveBeenCalledWith("/api/devices/update", {
    method: "POST",
    json: { id: plug.id, name: "Office Aquarium" },
  });
  expect(nestedDialog()).toBeUndefined();
  expect(view.dialog().querySelector("h2")?.textContent).toBe(
    "Office Aquarium",
  );
  expect(
    view
      .dialog()
      .querySelector("[role=tab][aria-label=Settings]")
      ?.getAttribute("aria-selected"),
  ).toBe("true");
});

it.each([false, true])(
  "shows and announces a failed Home change and clears it on retry (on: %s)",
  async (on) => {
    view.devices = [plug];
    const change = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const home = {
      ...unknownHome,
      devices: on ? [plug.id] : [],
      add: change,
      remove: change,
    };
    await view.open("plug/power", { home });
    const toggle = button(on ? "On Home" : "Add to Home");
    await act(async () => toggle.click());
    expect(change).toHaveBeenCalledExactlyOnceWith(plug.id);
    const alert = () => view.dialog().querySelector("[role=alert]");
    expect(problemLines(alert())).toEqual([
      on ? "Kettle wasn't taken off Home" : "Kettle wasn't added to Home",
      "Sanctum didn't answer. Check that it's on, then try again.",
    ]);
    expect(toggle.textContent).toBe(
      on ? "On Home, remove from Home" : "Add to Home",
    );
    change.mockResolvedValueOnce(undefined);
    await act(async () => toggle.click());
    expect(alert()).toBeNull();
    expect(change).toHaveBeenCalledTimes(2);
  },
);
