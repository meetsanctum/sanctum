// @vitest-environment jsdom
import type { DeviceInfo, DeviceType } from "@meetsanctum/app-sdk";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { deviceDetailFixture } from "./device-detail-fixture";
import { plugOn } from "./place-pages-fixtures";

// The page of what must stay on, as a fridge: no round to press, but
// whether it is on and a Turn off… that asks first, saying what that does.

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

const view = deviceDetailFixture();
const { dialog, open, posted } = view;

const shownAs = (
  type: DeviceType,
  name: string,
  on: boolean,
  extra: Partial<DeviceInfo> = {},
): DeviceInfo => ({
  ...plugOn(on),
  name,
  type,
  shownAs: type,
  ownType: "plug",
  ...extra,
});

const buttonNamed = (name: string, scope: ParentNode = dialog()) =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === name,
  );
// The question, which opens over the device's page.
const question = () =>
  [...document.querySelectorAll<HTMLElement>("[role=dialog]")].find(
    (each) => each !== dialog(),
  );

it("has no round to press, and asks before turning it off", async () => {
  view.devices = [shownAs("fridge", "Kitchen Fridge", true)];
  await open("plug/power");
  expect(dialog().querySelector("button[aria-pressed]")).toBeNull();
  expect(dialog().textContent).toContain("On");

  await act(async () => buttonNamed("Turn off…")!.click());
  expect(posted()).toEqual([]);
  expect(question()!.textContent).toBe(
    "Turn off Kitchen Fridge?What's in it starts to warm up. It stays off until someone turns it on again.CancelTurn off",
  );
  // Focus starts on Cancel, so Return never turns it off.
  expect(document.activeElement?.textContent).toBe("Cancel");

  await act(async () => buttonNamed("Turn off", question())!.click());
  expect(question()).toBeUndefined();
  expect(posted()).toEqual([
    { device: "plug", capability: "power", command: { on: false } },
  ]);
});

it("leaves it on when the question is cancelled", async () => {
  view.devices = [shownAs("freezer", "Basement Freezer", true)];
  await open("plug/power");
  await act(async () => buttonNamed("Turn off…")!.click());
  await act(async () => buttonNamed("Cancel", question())!.click());
  expect(question()).toBeUndefined();
  expect(posted()).toEqual([]);
});

it("says what turning off a router or an Other does", async () => {
  view.devices = [shownAs("router", "Office Router", true)];
  await open("plug/power");
  await act(async () => buttonNamed("Turn off…")!.click());
  expect(question()!.querySelector("p")!.textContent).toBe(
    "Devices on its network lose their connection, and Sanctum may not reach it to turn it on again. It stays off until someone turns it on again.",
  );
});

it("turns it on again without asking", async () => {
  view.devices = [shownAs("other-stays-on", "Living Room NAS", false)];
  await open("plug/power");
  expect(dialog().textContent).toContain("Off");
  await act(async () => buttonNamed("Turn on")!.click());
  expect(question()).toBeUndefined();
  expect(posted()).toEqual([
    { device: "plug", capability: "power", command: { on: true } },
  ]);
});

it("has nothing to press while it is offline", async () => {
  view.devices = [
    shownAs("fridge", "Kitchen Fridge", true, { availability: "offline" }),
  ];
  await open("plug/power");
  expect(buttonNamed("Turn off…")!.disabled).toBe(true);
});

it("keeps a fan's round power button, which switches at once", async () => {
  view.devices = [shownAs("fan", "Bedroom Fan", true)];
  await open("plug/power");
  await act(async () =>
    dialog().querySelector<HTMLButtonElement>("button[aria-pressed]")!.click(),
  );
  expect(posted()).toEqual([
    { device: "plug", capability: "power", command: { on: false } },
  ]);
});
