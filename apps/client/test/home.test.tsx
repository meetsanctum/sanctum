// @vitest-environment jsdom
import type {
  AppInfo,
  AvailableApp,
  EntityInfo,
  WidgetContent,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { pieces, workflow } from "./automations-fixtures";
import { deferred } from "./deferred";
import {
  homeDashboard,
  moods,
  naturalLight,
  night,
  weather,
} from "./home-shell-fixtures";
import {
  appView,
  appViewShown,
  backShown,
  backTo,
  container,
  homeData,
  mockCoreJson,
  openArea,
  openFromOverview,
  pageTitle,
  placesSnapshot,
  publishCoreStatus,
  pushLive,
  refresh,
  remountHome,
  showAppView,
} from "./home-shell-harness";
import { light } from "./settings-devices-fixtures";

// The places in the docked sidebar, after its pins.
async function showSidebar() {
  return [
    ...container.querySelectorAll<HTMLButtonElement>(
      "aside.sidebar-column nav > button",
    ),
  ];
}

// A place in the sidebar.
async function choose(name: string) {
  const places = await showSidebar();
  await act(async () => {
    places.find((button) => button.textContent === name)!.click();
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

// The kitchen's page, from the rooms in the sidebar, which are the shell's.
async function openKitchen() {
  await choose("Kitchen");
  expect(pageTitle()).toBe("Kitchen");
}

const title = () => container.querySelector("header")?.textContent;

// Settings and Automations load when first opened (Home.tsx): loaded here
// first, they open as quickly as the tests look for them.
beforeAll(() =>
  Promise.all([import("../src/settings"), import("../src/automations/page")]),
);

describe("navigation", () => {
  it("opens a room from the sidebar, named in the top bar, with no Back", async () => {
    await openKitchen();
    expect(backShown()).toBe(false);
    expect(container.querySelector(".top-bar h1")?.textContent).toBe("Kitchen");
    expect(container.querySelector("main h1")).toBeNull();
  });

  it("shows the page on the dashboard's background, with no card around it", async () => {
    const main = container.querySelector("main")!;
    expect(main.className).toBe("page");
    expect(container.querySelector("header")?.textContent).toBe("Home");
  });

  it("opens Apps from the sidebar's last tile, as a page in the device's mode", async () => {
    const fade = container.querySelector(".top-fade")!;
    expect(fade.matches(".panel[data-flat] .top-fade")).toBe(false);
    const tile = container.querySelector<HTMLButtonElement>(
      'aside button[aria-label="Apps"]',
    )!;
    await act(async () => tile.click());
    expect(pageTitle()).toBe("Apps");
    expect(container.querySelector("main")!.className).toBe("page app-page");
    expect(fade.matches(".panel[data-flat] .top-fade")).toBe(true);
    expect(tile.getAttribute("aria-current")).toBe("page");
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("lists Sanctum's own apps and every installed one in the overview, by name, opening each in its place", async () => {
    expect(await openFromOverview("Settings")).toEqual([
      "Automations",
      "Moods",
      "Settings",
    ]);
    expect(pageTitle()).toBe("Settings");
    expect(container.querySelector("main")?.textContent).toContain("Apps1 app");
    expect(backShown()).toBe(false);

    await openArea("Apps");
    expect(pageTitle()).toBe("Apps");
    expect(container.querySelector("main")?.textContent).toContain(
      "MoodsVersion 0.1.0",
    );
    await act(async () => backTo("Settings")!.click());
    expect(pageTitle()).toBe("Settings");
  });

  it("keeps an open page when the app list has not changed", async () => {
    await openKitchen();
    await refresh();
    expect(pageTitle()).toBe("Kitchen");
  });

  it("starts the next room's page at the top, not where the last was left", async () => {
    homeData.rooms = [
      ...homeData.rooms,
      { id: "bedroom", name: "Bedroom", floorId: null },
    ];
    await refresh();
    await openKitchen();
    container.querySelector("main")!.scrollTop = 250;

    await choose("Bedroom");

    expect(pageTitle()).toBe("Bedroom");
    expect(container.querySelector("main")!.scrollTop).toBe(0);
  });

  it("keeps a room's page when Moods goes: rooms are the shell's", async () => {
    await openKitchen();
    homeData.installed = [];
    await refresh();
    expect(pageTitle()).toBe("Kitchen");
  });
});

describe("adding an app from Settings → Apps", () => {
  const example: AppInfo = {
    ...moods,
    id: "sanctum.example",
    name: "Example",
    pages: [],
  };
  const available: AvailableApp = {
    id: example.id,
    name: example.name,
    version: example.version,
    icon: example.icon,
    summary: null,
    requests: [],
    memory: 128,
    data: 256,
    adds: { devices: true },
    shortfalls: [],
  };
  const sheet = () => document.querySelector('[role="dialog"]');

  async function add(response: AppInfo | Promise<AppInfo>) {
    homeData.manifests.set(example.id, { driver: { hooks: [] } });
    const read = mockCoreJson.getMockImplementation()!;
    mockCoreJson.mockImplementation(async (path, init) => {
      if (path === "/api/apps/available") return [available];
      if (path === "/api/apps/add") return response;
      return read(path, init);
    });
    await openFromOverview("Settings");
    await openArea("Apps");
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('button[aria-label="Add Example"]')!
        .click(),
    );
    expect(sheet()?.textContent).toContain("Add Example?");
    await act(async () =>
      [...sheet()!.querySelectorAll("button")]
        .find((button) => button.textContent === "Add")!
        .click(),
    );
  }

  it("opens the driver's default page from the Add response and follows its first start", async () => {
    await add({
      ...example,
      state: "starting",
      run: {
        since: "2026-01-01T00:00:00.000Z",
        isFirstStart: true,
        isAdding: true,
      },
    });

    const main = container.querySelector("main");
    expect(main?.querySelector("h1")?.textContent).toBe(example.name);
    expect(main?.textContent).toContain(`Version ${example.version}`);
    expect(main?.textContent).toContain("Show devices");
    expect(main?.querySelector('[role="status"]')?.textContent).toContain(
      "Adding Example",
    );

    await act(async () => pushLive({ type: "app", app: example }));
    expect(main?.querySelector('[role="status"]')).toBeNull();
  });

  it("keeps the room opened after a live update closes the Add sheet", async () => {
    const response = deferred<AppInfo>();
    await add(response.promise);
    expect(sheet()?.textContent).toContain("Adding…");

    await act(async () => pushLive({ type: "app", app: example }));
    expect(sheet()).toBeNull();
    await openKitchen();

    await act(async () => response.resolve(example));
    expect(pageTitle()).toBe("Kitchen");
  });
});

describe("an app's settings", () => {
  const openFromApps = async (name: string) => {
    await openFromOverview("Settings");
    await openArea("Apps");
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("main li button")]
        .find((button) => button.textContent?.startsWith(name))!
        .click();
    });
  };

  it.each(["Settings", "Moods"])(
    "return to the same blocked automation with Done from %s",
    async (view) => {
      homeData.installed = [{ ...moods, state: "paused" }];
      const evening = workflow({
        id: "evening",
        name: "Evening lights",
        graph: {
          version: 1,
          nodes: [
            { id: "trigger", kind: "trigger", piece: "manual", config: {} },
            {
              id: "mood",
              kind: "step",
              app: moods.id,
              piece: "moods.runMood",
              config: { id: "evening" },
            },
          ],
          edges: [{ from: "trigger", to: "mood" }],
        },
      });
      const usual = mockCoreJson.getMockImplementation()!;
      mockCoreJson.mockImplementation(async (path, init) => {
        switch (path) {
          case "/api/workflows":
            return [evening];
          case "/api/workflows/pieces":
            return pieces;
          case "/api/workflows/runs?workflow=evening":
            return [];
          default:
            return usual(path, init);
        }
      });
      await refresh();
      await openFromOverview("Automations");
      const eveningRow = () =>
        [...container.querySelectorAll<HTMLButtonElement>("main button")].find(
          (button) => button.textContent?.includes(evening.name),
        );
      await vi.waitFor(() => expect(eveningRow()).toBeDefined());
      await act(async () => eveningRow()!.click());
      expect(pageTitle()).toBe(evening.name);
      const openMoodsSettings = () =>
        [...container.querySelectorAll<HTMLButtonElement>("main button")].find(
          (button) => button.textContent === "Open Moods settings",
        );
      await act(async () => openMoodsSettings()!.click());
      expect(appViewShown()).toBe("Settings");
      if (view === "Moods") await showAppView(view);
      expect(appViewShown()).toBe(view);

      await act(async () => {
        [...container.querySelectorAll<HTMLButtonElement>(".top-bar button")]
          .find((button) => button.textContent === "Done")!
          .click();
      });
      expect(pageTitle()).toBe(evening.name);
      expect(openMoodsSettings()).toBeDefined();
    },
  );

  it("open from Settings → Apps beside their app, and Back before the switch returns to Apps", async () => {
    await openFromApps("Moods");

    expect(pageTitle()).toBe("Moods Settings");
    expect(appViewShown()).toBe("Settings");
    expect(backShown()).toBe(false);
    expect(backTo("Apps")).not.toBeNull();
    // Back, then the switch, which stands in the title's place.
    const bar = [...container.querySelectorAll(".top-bar button")];
    expect(bar.indexOf(backTo("Apps")!)).toBeLessThan(
      bar.indexOf(appView("Moods")!),
    );

    // The app's own view keeps the way back to where it was opened.
    await showAppView("Moods");
    expect(appViewShown()).toBe("Moods");
    expect(container.querySelector("main")?.textContent).toContain(
      `Version ${moods.version}`,
    );
    await act(async () => backTo("Apps")!.click());
    expect(pageTitle()).toBe("Apps");
  });

  it("switch with the default page Apps shows for an app without one of its own", async () => {
    await openFromOverview("Moods");
    // The shell's own page: the app's name and version, no settings yet.
    expect(pageTitle()).toBe("Moods");
    expect(appViewShown()).toBe("Moods");

    await showAppView("Settings");
    expect(pageTitle()).toBe("Moods Settings");
    // Opened from Apps, it needs no way out but the sidebar.
    expect(backShown()).toBe(false);
    expect(
      [...container.querySelectorAll(".top-bar button")].some(
        (button) => button.textContent === "Done",
      ),
    ).toBe(false);

    await showAppView("Moods");
    expect(pageTitle()).toBe("Moods");
  });

  it("are the same switch in the title's place on every app page, never on Sanctum's own", async () => {
    homeData.installed = [moods, weather];
    homeData.pins = ["sanctum.settings", weather.id];
    await refresh();
    const currentPin = () =>
      container
        .querySelector('aside [aria-current="page"]')
        ?.getAttribute("aria-label");

    await openFromOverview("Weather");
    expect(appViewShown()).toBe("Weather");
    expect(currentPin()).toBe("Weather");
    // The page's title stays for screen readers only.
    expect(container.querySelector(".top-bar h1")?.className).toBe("sr-only");
    // Right after the sidebar's toggle, before the page's own buttons.
    expect(
      container.querySelector(".top-bar button + [role=radiogroup]"),
    ).not.toBeNull();
    await showAppView("Settings");
    expect(pageTitle()).toBe("Weather Settings");
    expect(appViewShown()).toBe("Settings");
    // One place: Weather is marked in the sidebar on both views.
    expect(currentPin()).toBe("Weather");

    await openFromOverview("Settings");
    expect(container.querySelector(".top-bar [role=radiogroup]")).toBeNull();
  });

  it("open from the app's own page, and its own view returns to it", async () => {
    homeData.installed = [moods, naturalLight];
    await refresh();
    await openFromOverview("Natural Light");
    await showAppView("Settings");

    expect(container.querySelector("main")?.textContent).toContain(
      "Version 0.1.0",
    );
    expect(container.querySelector("main")?.textContent).toContain(
      "CurveBalanced",
    );
    await showAppView("Natural Light");
    expect(appViewShown()).toBe("Natural Light");
    expect(pageTitle()).toBe("Natural Light");
  });

  it("go when their app does", async () => {
    homeData.installed = [moods, weather];
    await refresh();
    await openFromOverview("Settings");
    await openArea("Apps");
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("main li button")]
        .find((button) => button.textContent?.startsWith("Weather"))!
        .click();
    });
    homeData.installed = [moods];
    await refresh();

    expect(pageTitle()).toBe("Apps");
  });
});

describe("apps' widgets", () => {
  const card = (content: WidgetContent): EntityInfo => ({
    app: "sanctum.weather",
    key: "home",
    type: "weather.card",
    name: "Weather",
    state: content,
    updatedAt: "2026-11-03T09:00:00.000Z",
  });
  const withCard: AppInfo = {
    ...weather,
    provides: {
      ...weather.provides,
      widgets: [
        { id: "weather.card", title: "Weather", size: { columns: 4, rows: 4 } },
      ],
    },
  };
  const cardOnHome = () =>
    container.querySelector<HTMLElement>("main article[aria-labelledby]");
  // A home with a device shows its dashboard, not how to set it up.
  beforeEach(() => {
    homeData.devices = [light("lamp", "Lamp")];
  });

  it("opens settings from a widget's app page and returns to that page", async () => {
    homeData.installed = [{ ...withCard, pages: ["details"] }];
    homeData.entities = [
      card({
        blocks: [{ kind: "action", label: "See forecast", page: "details" }],
      }),
    ];
    await refresh();

    await act(async () => cardOnHome()!.querySelector("button")!.click());
    const settings = () =>
      container.querySelector<HTMLButtonElement>(
        '.top-bar button[aria-label="Weather settings"]',
      );
    expect(appView("Settings")).toBeUndefined();
    await act(async () => settings()!.click());
    expect(pageTitle()).toBe("Weather Settings");

    await showAppView("Weather");
    expect(settings()).not.toBeNull();
    expect(appView("Settings")).toBeUndefined();
    expect(container.querySelector("main")?.textContent).not.toContain(
      `Version ${weather.version}`,
    );
  });

  it("draws each card on Home after the rooms, from what its app shows, and follows it", async () => {
    homeData.installed = [moods, withCard];
    homeData.entities = [
      card({
        blocks: [
          { kind: "headline", icon: "cloud-sun", value: { temperature: 8.2 } },
          {
            kind: "line",
            text: "Updated {time}",
            values: { time: { time: "2026-11-03T18:30:00Z" } },
          },
          { kind: "note", text: "No forecast yet." },
        ],
      }),
    ];
    await refresh();

    const shown = cardOnHome()!;
    expect(shown.textContent).toBe("Weather8°Updated 18:30No forecast yet.");
    expect(shown.querySelector("h2")?.style.color).toBe("var(--sky-text)");
    // Last on Home, after the rooms.
    expect(shown.parentElement).toBe(
      container.querySelector("main")?.lastElementChild,
    );

    const places = placesSnapshot();
    await act(async () =>
      pushLive({
        type: "places",
        places: {
          ...places,
          home: { ...places.home, temperatureUnit: "fahrenheit" },
        },
      }),
    );
    expect(cardOnHome()?.textContent).toBe(
      "Weather47°Updated 18:30No forecast yet.",
    );

    await act(async () =>
      pushLive({
        type: "places",
        places: {
          ...places,
          home: {
            ...places.home,
            temperatureUnit: "fahrenheit",
            hourCycle: "12h",
          },
        },
      }),
    );
    expect(cardOnHome()?.textContent).toBe(
      "Weather47°Updated 6:30 PMNo forecast yet.",
    );

    await act(async () =>
      pushLive({
        type: "entity",
        app: "sanctum.weather",
        key: "home",
        entity: card({ blocks: [{ kind: "note", text: "Rain soon." }] }),
        was: "weather.card",
      }),
    );
    expect(cardOnHome()?.textContent).toBe("WeatherRain soon.");

    await act(async () =>
      pushLive({
        type: "entity",
        app: "sanctum.weather",
        key: "home",
        entity: null,
        was: "weather.card",
      }),
    );
    expect(cardOnHome()).toBeNull();
  });

  it("runs a card's check through the gate as whoever pressed it", async () => {
    homeData.installed = [withCard];
    homeData.entities = [
      card({
        blocks: [
          {
            kind: "rows",
            items: [
              {
                text: "Umbrella",
                check: {
                  checked: false,
                  action: "weather.remind",
                  input: { thing: "umbrella" },
                },
              },
            ],
          },
        ],
      }),
    ];
    await refresh();

    await act(async () =>
      cardOnHome()!
        .querySelector<HTMLButtonElement>('[role="checkbox"]')!
        .click(),
    );

    expect(mockCoreJson).toHaveBeenCalledWith(
      "/api/apps/sanctum.weather/actions/weather.remind",
      { method: "POST", json: { thing: "umbrella" } },
    );
  });

  it("shows none for an app that has shown no card", async () => {
    homeData.installed = [moods, withCard];
    await refresh();

    expect(cardOnHome()).toBeNull();
  });
});

describe("the home's dashboards", () => {
  beforeEach(async () => {
    homeData.dashboards = [homeDashboard, night];
    await refresh();
  });

  const dashboardItems = async () =>
    (await showSidebar()).slice(0, homeData.dashboards.length);

  async function openDashboardMenu(name = "Night") {
    await act(async () =>
      container
        .querySelector(`button[aria-label="${name}: more"]`)!
        .dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        ),
    );
  }

  async function startRenaming() {
    await openDashboardMenu();
    await act(async () =>
      document.querySelector<HTMLElement>("[role=menuitem]")!.click(),
    );
  }

  it.each(["menu", "rename dialog"])(
    "closes the %s when the connection veil appears",
    async (surface) => {
      await choose("Night");
      if (surface === "menu") await openDashboardMenu();
      else await startRenaming();
      expect(
        document.querySelector("[role=menu], [role=dialog]"),
      ).not.toBeNull();

      await act(async () => publishCoreStatus({ state: "offline" }));

      expect(container.querySelector(".veil")?.textContent).toContain(
        "Reconnecting",
      );
      expect(document.querySelector("[role=menu], [role=dialog]")).toBeNull();
      await act(async () =>
        publishCoreStatus({ state: "online", version: "dev" }),
      );
      expect(document.querySelector("[role=menu], [role=dialog]")).toBeNull();
      expect(
        container.querySelector('button[aria-label="Night: more"]'),
      ).not.toBeNull();
    },
  );

  it("closes a rename when another client removes that dashboard", async () => {
    await choose("Night");
    await startRenaming();

    await act(async () =>
      pushLive({ type: "dashboards", dashboards: [homeDashboard] }),
    );

    expect(title()).toBe("Home");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(mockCoreJson).not.toHaveBeenCalledWith(
      "/api/dashboards/update",
      expect.anything(),
    );
  });

  it("lists them in the sidebar in their order, the one on show White, Home with its house", async () => {
    const items = await dashboardItems();
    expect(items.map((item) => item.textContent)).toEqual(["Home", "Night"]);
    expect(items.map((item) => item.getAttribute("aria-current"))).toEqual([
      "page",
      null,
    ]);
    expect(items[0]!.querySelector("svg.lucide-house")).not.toBeNull();
    expect(
      items[1]!.querySelector<HTMLElement>("span[aria-hidden]")?.style
        .background,
    ).toBe("var(--dashboard-mocha)");
    expect(title()).toBe("Home");
  });

  it("draws the page on the current dashboard's background, in a frame of it deepened", () => {
    expect(
      container.querySelector<HTMLElement>(".panel")!.style.background,
    ).toBe("var(--dashboard-mocha)");
    expect(
      container.querySelector<HTMLElement>(".frame-place")!.style.background,
    ).toBe("var(--dashboard-mocha-deep)");
  });

  it("shows the one chosen in the sidebar, and still after a restart", async () => {
    await openKitchen();
    await choose("Night");
    expect(title()).toBe("Night");
    expect(pageTitle()).toBe("Night");

    await remountHome();
    expect(title()).toBe("Night");
    expect(
      (await dashboardItems()).map((item) => item.getAttribute("aria-current")),
    ).toEqual([null, "page"]);
  });

  it("starts the next dashboard at the top, not where the last was left", async () => {
    container.querySelector("main")!.scrollTop = 250;

    await choose("Night");

    expect(title()).toBe("Night");
    expect(container.querySelector("main")!.scrollTop).toBe(0);
  });

  it("starts Home at the top when returning from a room", async () => {
    await openKitchen();
    container.querySelector("main")!.scrollTop = 250;

    await choose("Home");

    expect(pageTitle()).toBe("Home");
    expect(container.querySelector("main")!.scrollTop).toBe(0);
  });

  it("marks none in the sidebar while another page is on show", async () => {
    await openKitchen();
    expect(
      (await dashboardItems()).map((item) => item.getAttribute("aria-current")),
    ).toEqual([null, null]);
  });

  it("follows what the core pushes", async () => {
    await act(async () =>
      pushLive({
        type: "dashboards",
        dashboards: [{ ...night, name: "Bedtime" }, homeDashboard],
      }),
    );
    expect(title()).toBe("Home");
    expect((await dashboardItems()).map((item) => item.textContent)).toEqual([
      "Bedtime",
      "Home",
    ]);
  });

  it("falls back to the first when the one on show is gone", async () => {
    await choose("Night");
    await act(async () =>
      pushLive({ type: "dashboards", dashboards: [homeDashboard] }),
    );
    expect(title()).toBe("Home");
  });

  it("keeps a room's scroll position when the selected dashboard is removed", async () => {
    await choose("Night");
    expect(pageTitle()).toBe("Night");
    await openKitchen();
    container.querySelector("main")!.scrollTop = 250;

    await act(async () =>
      pushLive({ type: "dashboards", dashboards: [homeDashboard] }),
    );

    expect((await showSidebar()).map((item) => item.textContent)).not.toContain(
      "Night",
    );
    expect(pageTitle()).toBe("Kitchen");
    expect(container.querySelector("main")!.scrollTop).toBe(250);
  });

  it("renames the one on show from its menu, on a shared client too", async () => {
    await choose("Night");
    await startRenaming();
    const input = document.querySelector<HTMLInputElement>(
      "[role=dialog] input",
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, "Bedtime");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")]
        .find((button) => button.textContent === "Save")!
        .click(),
    );

    expect(mockCoreJson).toHaveBeenCalledWith("/api/dashboards/update", {
      method: "POST",
      json: { id: "d-night", name: "Bedtime" },
    });
    expect(title()).toBe("Bedtime");
    await vi.waitFor(() =>
      expect(document.querySelector("[role=dialog]")).toBeNull(),
    );
  });

  it("starts at the top when entering and leaving Edit Home", async () => {
    homeData.devices = [light("lamp", "Lamp", { roomId: "kitchen" })];
    await refresh();
    await openDashboardMenu("Home");
    container.querySelector("main")!.scrollTop = 250;

    await act(async () =>
      document.querySelector<HTMLElement>("[role=menuitem]")!.click(),
    );

    expect(pageTitle()).toBe("Edit Home");
    expect(container.querySelector("main")!.scrollTop).toBe(0);
    container.querySelector("main")!.scrollTop = 250;

    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("header button")]
        .find((button) => button.textContent === "Done")!
        .click();
    });

    expect(pageTitle()).toBe("Home");
    expect(container.querySelector("main")!.scrollTop).toBe(0);
  });

  it("opens Home editing from the empty card on another dashboard", async () => {
    await act(async () =>
      pushLive({
        type: "device",
        id: "unknown",
        device: {
          id: "unknown",
          name: "Unknown device",
          driverName: "Unknown device",
          type: "unknown",
          driver: "sanctum.zigbee",
          manufacturer: null,
          model: null,
          roomId: null,
          availability: "online",
          lastSeenAt: null,
          firmware: null,
          probe: false,
          identify: false,
          battery: null,
          batteryLow: null,
          shownAs: null,
          leftAt: null,
          problem: null,
          capabilities: [],
        },
      }),
    );
    await choose("Night");
    await act(async () => {
      [...container.querySelectorAll<HTMLButtonElement>("main button")]
        .find((button) => button.textContent === "Edit Home")!
        .click();
    });
    expect(pageTitle()).toBe("Edit Home");
    expect(title()).toBe("Edit HomeDone");
    expect(container.textContent).toContain("Unknown device");
  });

  it("has no menu off the dashboards", async () => {
    await openKitchen();
    expect(
      container.querySelector("header button[aria-label$=more]"),
    ).toBeNull();
  });
});
