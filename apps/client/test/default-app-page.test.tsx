// @vitest-environment jsdom
import type { AppInfo, ManifestInfo, Places } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { light, places } from "./settings-devices-fixtures";
import { listedApps } from "../src/apps-page";
import { coreJson } from "../src/core-fetch";
import { appBackdrop, DefaultAppPage } from "../src/default-app-page";

// The page the shell draws for an app that brings none of its own: its name
// and version over its colours, and what it does, with Show devices for a
// driver.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const example: AppInfo = {
  id: "sanctum.example",
  name: "Example Devices",
  version: "0.3.1",
  icon: { glyph: "tv", color: "graphite" },
  pages: [],
  permissions: [],
  requests: [],
  state: "running",
  settings: null,
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
};

const manifest = (driver: boolean) =>
  ({
    id: example.id,
    summary: "Brings your example devices into your home.",
    driver: driver ? { hooks: ["add"] } : null,
  }) as unknown as ManifestInfo;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.mocked(coreJson).mockReset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function show(
  app: AppInfo,
  live = createLiveFeed(),
  devices: ReturnType<typeof light>[] = [],
  homePlaces?: Places,
) {
  const openDevices = vi.fn();
  await act(async () => {
    root.render(
      <DefaultAppPage
        app={app}
        live={live}
        home={{ devices, places: homePlaces, loaded: true, apply: vi.fn() }}
        openDevices={openDevices}
        openSettings={vi.fn()}
        openStatus={vi.fn()}
      />,
    );
  });
  return { live, openDevices };
}

const button = (name: string) =>
  [...container.querySelectorAll("button")].find(
    (each) => each.textContent === name,
  );

describe("an app's default page", () => {
  beforeEach(() => {
    vi.mocked(coreJson).mockImplementation(async (path) =>
      path.endsWith("/manifest")
        ? manifest(true)
        : {
            drivers: [],
            finders: [example.id],
            found: [],
            offers: [],
            joined: [],
            until: null,
          },
    );
  });

  it("names the app and its version, with Look for updates dimmed", async () => {
    vi.mocked(coreJson).mockResolvedValueOnce(manifest(false));
    await show(example);
    expect(container.querySelector("h1")?.textContent).toBe("Example Devices");
    expect(container.textContent).toContain("Version 0.3.1");
    expect(button("Look for updates")?.disabled).toBe(true);
  });

  it("says what the app does, from its manifest", async () => {
    await show(example);
    expect(coreJson).toHaveBeenCalledWith("/api/apps/sanctum.example/manifest");
    expect(container.textContent).toContain(
      "Brings your example devices into your home.",
    );
  });

  it("opens the home's devices from Show devices, for an app that brings them", async () => {
    const { openDevices } = await show(example, createLiveFeed(), [
      light("one", "One", { driver: example.id, roomId: "office" }),
      light("other", "Other"),
    ]);
    expect(container.textContent).toContain("1 device in 1 room");
    expect(container.textContent).not.toContain("Version");
    expect(button("Add devices")?.disabled).toBe(false);
    await act(async () => button("Lights1")!.click());
    expect(openDevices).toHaveBeenCalledWith("light");
    openDevices.mockClear();
    await act(async () => button("Show devices")?.click());
    expect(openDevices).toHaveBeenCalledOnce();
  });

  it("has no Show devices for an app that brings none", async () => {
    vi.mocked(coreJson).mockResolvedValue(manifest(false));
    await show(example);
    expect(button("Show devices")).toBeUndefined();
  });

  it("asks for a device's room only once the home has rooms", async () => {
    const devices = [light("one", "One", { driver: example.id })];
    const live = createLiveFeed();
    await show(example, live, devices, places);
    expect(container.textContent).toContain("1 needs attention");
    await show(example, live, devices, { ...places, rooms: [] });
    expect(container.textContent).not.toContain("needs attention");
  });

  it("shows an offline device when the startup minute ends and stops its clock", async () => {
    vi.useFakeTimers();
    const now = Date.parse("2026-12-01T12:00:00Z");
    vi.setSystemTime(now);
    await show(
      { ...example, run: { since: new Date(now - 59_000).toISOString() } },
      createLiveFeed(),
      [
        light("one", "One", {
          driver: example.id,
          roomId: "office",
          availability: "offline",
        }),
      ],
      places,
    );
    expect(container.textContent).not.toContain("needs attention");
    await act(async () => vi.advanceTimersByTime(999));
    expect(container.textContent).not.toContain("needs attention");
    await act(async () => vi.advanceTimersByTime(1));
    expect(container.textContent).toContain("1 needs attention");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cancels the startup clock when the offline device answers", async () => {
    vi.useFakeTimers();
    const app = { ...example, run: { since: new Date().toISOString() } };
    const device = light("one", "One", {
      driver: example.id,
      roomId: "office",
      availability: "offline",
    });
    const live = createLiveFeed();
    await show(app, live, [device], places);
    expect(vi.getTimerCount()).toBe(1);
    await show(app, live, [{ ...device, availability: "online" }], places);
    expect(vi.getTimerCount()).toBe(0);
    expect(container.textContent).not.toContain("needs attention");
  });

  it("says so while the app isn't running", async () => {
    vi.mocked(coreJson).mockResolvedValue({ summary: null, driver: null });
    await show({ ...example, state: "stopped" });
    expect(container.textContent).toContain("Example Devices isn't running");
    expect(button("Open System")).toBeDefined();
    expect(container.textContent).not.toContain("What it does");
  });

  it("keeps the driver action when the manifest has an invalid summary", async () => {
    vi.mocked(coreJson).mockResolvedValue({
      ...manifest(true),
      summary: { text: "Description" },
    });
    await show(example);
    expect(container.textContent).toContain(example.name);
    expect(container.textContent).not.toContain("Description");
    expect(button("Add devices")).toBeDefined();
  });

  it("retries a failed manifest read on the shell's next refresh", async () => {
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Connection lost"));
    const { live } = await show(example);
    expect(button("Show devices")).toBeUndefined();

    await act(async () => live.refresh());
    expect(container.textContent).toContain(manifest(true).summary);
    expect(button("Add devices")).toBeDefined();

    await act(async () => live.refresh());
    expect(
      vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) => path.endsWith("/manifest")),
    ).toHaveLength(2);
  });

  it("reloads the summary for the app's new language and ignores the earlier read", async () => {
    let finishEnglish!: (value: ManifestInfo) => void;
    vi.mocked(coreJson).mockReturnValueOnce(
      new Promise<ManifestInfo>((resolve) => {
        finishEnglish = resolve;
      }),
    );
    const app = { ...example, build: "0.3.1+test" };
    const { live } = await show(app);

    const summary = "Bringt Geräte in dein Zuhause.";
    vi.mocked(coreJson).mockResolvedValueOnce({ ...manifest(true), summary });
    await show({ ...app, language: "de" }, live);
    await act(async () => finishEnglish(manifest(true)));

    expect(container.textContent).toContain(summary);
    expect(
      vi
        .mocked(coreJson)
        .mock.calls.filter(([path]) => path.endsWith("/manifest")),
    ).toHaveLength(2);
  });
});

describe("its background", () => {
  it("runs through the app's own colours, darkest at the bottom left", () => {
    expect(
      appBackdrop({ ...example, backdrop: { from: "#0a5c7a", to: "#18bcf2" } }),
    ).toContain("linear-gradient(to top right, #0a5c7a, #18bcf2)");
  });

  it("takes the icon's colour where the app names none", () => {
    expect(appBackdrop(example)).toContain("var(--graphite)");
  });

  it("falls back when the icon's colour is unknown", () => {
    const icon = {
      glyph: "tv",
      color: "unknown",
    } as unknown as AppInfo["icon"];
    expect(appBackdrop({ ...example, icon })).toContain("var(--graphite)");
  });

  it.each([
    { from: "#3e6ae1", to: "#18bcf2" },
    { from: "#0a5c7a", to: "#3E6AE1" },
  ])(
    "reserves the action colour when the backdrop is $from to $to",
    (backdrop) => {
      expect(appBackdrop({ ...example, backdrop })).toContain(
        "var(--graphite)",
      );
    },
  );

  it("paints nothing but colours", () => {
    const backdrop = appBackdrop({
      ...example,
      backdrop: { from: "url(https://example.com/x)", to: "#18bcf2" },
    });
    expect(backdrop).not.toContain("url(");
    expect(backdrop).toContain("var(--graphite)");
  });
});

describe("Apps", () => {
  it("opens every installed app at its main page, its own or the default", () => {
    const show = vi.fn();
    const [listed] = listedApps("en", [], [example], show);
    listed!.onOpen();
    expect(show).toHaveBeenCalledWith([
      { app: "sanctum.example", page: "main", params: {} },
    ]);
  });
});
