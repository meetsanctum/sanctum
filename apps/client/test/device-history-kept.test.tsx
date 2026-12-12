// @vitest-environment jsdom
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { deviceDetailFixture } from "./device-detail-fixture";
import { plugOn } from "./place-pages-fixtures";

vi.mock("../src/core-fetch", async (original) => ({
  ...(await original<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));
vi.mock("../src/artwork", () => ({ useArtwork: vi.fn(() => null) }));

// A device's History, which its detail keeps mounted, follows the choice to
// keep its history: made on its Settings, or on another client, which the
// core says live.

const view = deviceDetailFixture();
const plug: DeviceInfo = { ...plugOn(true), type: "plug", ownType: "plug" };
const notKept = "doesn't keep this device's history";
let kept: boolean;

beforeEach(() => {
  kept = true;
  view.devices = [plug];
  const original = vi.mocked(coreJson).getMockImplementation()!;
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    if (path === "/api/history/devices") return [{ device: plug.id, kept }];
    if (path === "/api/history/keep") {
      kept = (init?.json as { kept: boolean }).kept;
      return init?.json;
    }
    const answer = await original(path, init);
    return path.startsWith("/api/history/")
      ? { ...(answer as object), kept }
      : answer;
  });
});

const select = (page: string) =>
  act(async () =>
    view
      .dialog()
      .querySelector<HTMLButtonElement>(`[role=tab][aria-label="${page}"]`)!
      .click(),
  );
const button = (name: string) =>
  [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === name,
  )!;
const keepSwitch = () => {
  const label = [...view.dialog().querySelectorAll("label")].find(
    (each) => each.textContent === "Keep history",
  )!;
  return document.getElementById(label.htmlFor)!;
};
const history = () =>
  view.dialog().querySelector('[role=tabpanel][aria-label="History"]') ??
  view.dialog();
const reads = () =>
  vi
    .mocked(coreJson)
    .mock.calls.filter(([path]) => path.startsWith("/api/history/states?"))
    .length;
const shows = (text: string) => history().textContent?.includes(text);

describe("a device's History", () => {
  it("shows at once that its history is no longer kept, and is again", async () => {
    await view.open("plug/power", { openPage: "settings" });
    await select("History");
    expect(shows("Last 24 hours")).toBe(true);
    expect(shows(notKept)).toBe(false);

    await select("Settings");
    await act(async () => keepSwitch().click());
    await act(async () => button("Delete history").click());
    const afterForgetting = reads();
    // The core's word on the choice made here reads nothing more.
    await act(async () =>
      view.live.publish({ type: "history.kept", device: plug.id, kept: false }),
    );
    expect(reads()).toBe(afterForgetting);
    await select("History");
    expect(shows(notKept)).toBe(true);
    expect(shows("Last 24 hours")).toBe(false);

    await select("Settings");
    expect(keepSwitch().getAttribute("aria-checked")).toBe("false");
    await act(async () => keepSwitch().click());
    expect(keepSwitch().getAttribute("aria-checked")).toBe("true");
    await select("History");
    expect(shows(notKept)).toBe(false);
    expect(shows("Last 24 hours")).toBe(true);
  });

  it("follows a choice made on another client", async () => {
    await view.open("plug/power", { openPage: "settings" });
    await select("History");
    const before = reads();

    kept = false;
    await act(async () =>
      view.live.publish({ type: "history.kept", device: plug.id, kept: false }),
    );
    expect(reads()).toBe(before + 1);
    expect(shows(notKept)).toBe(true);
    await select("Settings");
    expect(keepSwitch().getAttribute("aria-checked")).toBe("false");

    // Another device's choice reads nothing.
    await act(async () =>
      view.live.publish({ type: "history.kept", device: "lamp", kept: true }),
    );
    expect(reads()).toBe(before + 1);

    kept = true;
    await act(async () =>
      view.live.publish({ type: "history.kept", device: plug.id, kept: true }),
    );
    expect(keepSwitch().getAttribute("aria-checked")).toBe("true");
    await select("History");
    expect(shows(notKept)).toBe(false);
  });
});
