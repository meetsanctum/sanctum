// @vitest-environment jsdom
import type {
  AppInfo,
  AppSettings,
  AvailableApp,
  EntityInfo,
  Places,
} from "@meetsanctum/app-sdk";
import type { Me } from "@meetsanctum/auth-protocol";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CoreError, coreJson } from "../src/core-fetch";
import { SettingsPage } from "../src/settings";
import { PreferencesSection } from "../src/settings-preferences";
import { unknownHome } from "./home-fixtures";
import { problemLines } from "./problem-lines";

// Settings → Apps → the app: every app opens its own page, with its
// preferences as a form generated from its settings schema, which every
// client changes. The rest of the page is in app-settings.test.tsx.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const admin: Me = {
  client: {
    id: "macbook",
    name: "Maya's MacBook",
    kind: "personal",
    platform: "macos",
    transport: "pinned",
    address: null,
    personId: "maya",
    createdAt: "2026-10-26T12:00:00Z",
    lastSeenAt: null,
    connectedSince: null,
    current: true,
    reduceEffects: false,
    reduceMotion: false,
    bigLightsSwitch: false,
  },
  person: {
    id: "maya",
    name: "Maya",
    avatar: null,
    colour: "#c5cdac",
    language: null,
  },
};
const tablet: Me = {
  client: { ...admin.client, id: "tablet", kind: "shared", personId: null },
  person: null,
};

const weather: AppInfo = {
  id: "sanctum.weather",
  name: "Weather",
  version: "0.1.0",
  icon: { glyph: "cloud-sun", color: "sky" },
  pages: ["main"],
  permissions: [],
  requests: [],
  state: "running",
  settings: {
    type: "object",
    properties: {
      temperatureUnit: {
        type: "string",
        title: "Temperature unit",
        enum: ["celsius", "fahrenheit"],
        options: { celsius: "Celsius", fahrenheit: "Fahrenheit" },
        default: "celsius",
      },
      feelsLike: { type: "boolean", title: "Feels like", default: false },
      days: {
        type: "integer",
        title: "Days",
        description: "How many days the page shows",
        minimum: 1,
        maximum: 14,
        default: 7,
      },
    },
  },
  provides: { entities: [], widgets: [], roomSections: [], devicePages: [] },
};
const zigbee: AppInfo = {
  ...weather,
  id: "sanctum.zigbee",
  name: "Zigbee",
  version: "0.2.0",
  settings: null,
};
const moods: AppInfo = {
  ...weather,
  id: "sanctum.moods",
  name: "Moods",
  settings: null,
  provides: {
    entities: [{ id: "mood", title: "Mood" }],
    widgets: [],
    roomSections: [],
    devicePages: [],
  },
};

const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  rooms: [
    { id: "office", name: "Office", floorId: null },
    { id: "kitchen", name: "Kitchen", floorId: null },
  ],
  zones: [{ id: "downstairs", name: "Downstairs", roomIds: ["kitchen"] }],
};

let root: Root;
let container: HTMLDivElement;
let stored: AppSettings;
let updates: unknown[];
let opened: [string, unknown][];
let openedApps: string[];
let entities: EntityInfo[];
const live = createLiveFeed();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  stored = { temperatureUnit: "celsius", feelsLike: false, days: 7 };
  updates = [];
  opened = [];
  openedApps = [];
  entities = [];
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path, init = {}) => {
    switch (path) {
      case "/api/apps/sanctum.weather/settings":
        return stored;
      case "/api/apps/sanctum.weather/settings/update": {
        const changes = init.json as Record<string, unknown>;
        updates.push(changes);
        if (changes.days === 30) throw new CoreError(400, "invalid_request");
        stored = { ...stored, ...changes } as AppSettings;
        if (changes.days === null) stored.days = 7;
        return stored;
      }
      case "/api/entities":
        return entities;
      case "/api/devices":
        return [];
      case "/api/places":
        return places;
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

async function show(me: Me, page = "app", app = weather.id) {
  await act(async () =>
    root.render(
      <SettingsPage
        page={page}
        params={{ id: app }}
        open={(next, params) => opened.push([next, params])}
        onOpenApp={(id) => openedApps.push(id)}
        back={() => opened.push(["back", {}])}
        apps={[weather, zigbee, moods]}
        me={me}
        core={{ state: "online", version: "1.2.3" } as never}
        live={live}
        devices={{ devices: [], places: undefined }}
        home={unknownHome}
        onUpdating={() => undefined}
      />,
    ),
  );
}

const segment = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find(
    (each) => each.textContent === name,
  )!;
const isChosen = (name: string) =>
  segment(name).getAttribute("aria-checked") === "true";
const field = (name: string) =>
  [...container.querySelectorAll("label")]
    .find((label) => label.textContent === name)!
    .parentElement!.querySelector("input")!;

const leave = (input: HTMLInputElement) =>
  input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));

async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("Settings → Apps", () => {
  it("opens each app's own page", async () => {
    await show(admin, "apps");
    const zigbeeRow = [
      ...container.querySelectorAll<HTMLButtonElement>("#settings-apps button"),
    ].find((button) => button.textContent?.startsWith("Zigbee"))!;

    await act(async () => zigbeeRow.click());

    expect(opened).toEqual([["app", { id: "sanctum.zigbee" }]]);
  });

  it("opens an app just added as Apps does, not its settings", async () => {
    const example: AppInfo = {
      ...weather,
      id: "sanctum.example",
      name: "Example",
      settings: null,
    };
    const available: AvailableApp = {
      id: example.id,
      name: example.name,
      version: example.version,
      icon: example.icon,
      summary: null,
      requests: [],
      memory: 64,
      data: 256,
      adds: { devices: false },
      shortfalls: [],
    };
    const read = vi.mocked(coreJson).getMockImplementation()!;
    vi.mocked(coreJson).mockImplementation(async (path, init) => {
      if (path === "/api/apps/available") return [available];
      if (path === "/api/apps/add") return example;
      return read(path, init);
    });
    await show(admin, "apps");

    const add = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add Example"]',
    )!;
    await act(async () => add.click());
    const sheet = document.querySelector('[role="dialog"]');
    const confirm = [
      ...(sheet?.querySelectorAll<HTMLButtonElement>("button") ?? []),
    ].at(-1);
    expect(confirm?.textContent).toMatch(/^Add/);
    await act(async () => confirm!.click());

    expect(openedApps).toEqual(["sanctum.example"]);
    expect(opened).toEqual([]);
  });
});

describe("Settings → Apps → the app", () => {
  it("shows the app, and no preferences for one without settings", async () => {
    await show(admin, "app", zigbee.id);

    expect(container.querySelector("h1")?.textContent).toBe("Zigbee Settings");
    expect(container.textContent).toContain("Version 0.2.0");
    expect(container.textContent).not.toContain("Preferences");
  });

  it("lets someone choose, and saves the choice at once", async () => {
    await show(admin);
    expect(isChosen("Celsius")).toBe(true);

    await act(async () => segment("Fahrenheit").click());

    expect(updates).toEqual([{ temperatureUnit: "fahrenheit" }]);
    expect(isChosen("Fahrenheit")).toBe(true);
  });

  it("saves a switch at once, and a number once it is left", async () => {
    await show(admin);

    await act(async () =>
      container.querySelector<HTMLButtonElement>('[role="switch"]')!.click(),
    );
    await type(field("Days"), "3");
    expect(updates).toEqual([{ feelsLike: true }]);
    await act(async () => leave(field("Days")));

    expect(updates).toEqual([{ feelsLike: true }, { days: 3 }]);
    expect(container.textContent).toContain("How many days the page shows");
  });

  it("gives back the default when a number is cleared", async () => {
    stored.days = 3;
    await show(admin);

    await type(field("Days"), "");
    await act(async () => leave(field("Days")));

    expect(updates).toEqual([{ days: null }]);
    expect(field("Days").value).toBe("7");
  });

  it("shows the default again when clearing a number already at its default", async () => {
    await show(admin);
    await type(field("Days"), "");
    await act(async () => leave(field("Days")));
    expect(updates).toEqual([{ days: null }]);
    expect(field("Days").value).toBe("7");
  });

  it("does not replace a live value with an older save response", async () => {
    await show(admin);
    let resolve!: (value: AppSettings) => void;
    vi.mocked(coreJson).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await act(async () => segment("Fahrenheit").click());
    await act(async () =>
      live.publish({
        type: "settings",
        app: weather.id,
        settings: stored,
      }),
    );
    await act(async () =>
      resolve({ ...stored, temperatureUnit: "fahrenheit" }),
    );
    expect(isChosen("Celsius")).toBe(true);
  });

  it("finishes queued edits after leaving the page", async () => {
    await show(admin);
    let resolve!: (value: AppSettings) => void;
    vi.mocked(coreJson).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await act(async () => segment("Fahrenheit").click());
    await act(async () => segment("Celsius").click());
    await show(admin, "main");
    await act(async () =>
      resolve({ ...stored, temperatureUnit: "fahrenheit" }),
    );
    expect(updates).toEqual([{ temperatureUnit: "celsius" }]);
  });

  it("puts back what the core refused, and says so", async () => {
    await show(admin);

    const input = field("Days");
    const hintId = input.getAttribute("aria-describedby")!;
    expect(document.getElementById(hintId)?.textContent).toBe(
      "How many days the page shows",
    );
    await type(input, "30");
    await act(async () => leave(input));

    expect(input.value).toBe("7");
    // A field's own line, under it, saying what to use instead.
    const line =
      input.parentElement!.parentElement!.querySelector('[role="alert"]');
    expect(line?.textContent).toBe("Use a number from 1 to 14.");
    expect(line?.querySelector("[data-slot=alert-title]")).toBeNull();
    expect(line?.id).toBeTruthy();
    expect(input.getAttribute("aria-describedby")).toBe(
      `${hintId} ${line!.id}`,
    );
    expect(input.getAttribute("aria-invalid")).toBe("true");

    await type(input, "8");
    await act(async () => leave(input));

    expect(input.getAttribute("aria-describedby")).toBe(hintId);
    expect(input.hasAttribute("aria-invalid")).toBe(false);
    expect(line?.isConnected).toBe(false);
  });

  it("says what step a refused number must use", async () => {
    const app: AppInfo = {
      ...weather,
      id: "sanctum.natural-light",
      name: "Natural Light",
      settings: {
        type: "object",
        properties: {
          lowBrightness: {
            type: "integer",
            title: "Brightness at night",
            minimum: 20,
            maximum: 100,
            multipleOf: 5,
            default: 80,
          },
        },
      },
    };
    vi.mocked(coreJson)
      .mockResolvedValueOnce({ lowBrightness: 80 })
      .mockRejectedValueOnce(new CoreError(400, "invalid_request"));
    await act(async () =>
      root.render(<PreferencesSection app={app} live={live} />),
    );

    const input = field("Brightness at night");
    await type(input, "83");
    await act(async () => leave(input));

    expect(input.value).toBe("80");
    expect(
      input.parentElement!.parentElement!.querySelector('[role="alert"]')
        ?.textContent,
    ).toBe("Use a multiple of 5 from 20 to 100.");
  });

  it("restores the previous value and shows a connection error under the preference", async () => {
    await show(admin);
    vi.mocked(coreJson).mockRejectedValueOnce(new Error("Connection lost"));

    const input = field("Days");
    await type(input, "8");
    await act(async () => leave(input));

    expect(input.value).toBe("7");
    expect(
      problemLines(
        input.parentElement!.parentElement!.querySelector('[role="alert"]'),
      ),
    ).toEqual([
      "Days wasn't changed",
      "Sanctum didn't answer. Check that it's on, then try again.",
    ]);
  });

  it("follows a change made on another client", async () => {
    await show(admin);

    await act(async () =>
      live.publish({
        type: "settings",
        app: weather.id,
        settings: { ...stored, temperatureUnit: "fahrenheit" },
      }),
    );

    expect(isChosen("Fahrenheit")).toBe(true);
  });

  it("keeps live changes when an older snapshot finishes loading", async () => {
    let resolve!: (value: AppSettings) => void;
    vi.mocked(coreJson).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await show(admin);
    await act(async () =>
      live.publish({
        type: "settings",
        app: weather.id,
        settings: { ...stored, temperatureUnit: "fahrenheit" },
      }),
    );
    await act(async () => resolve(stored));
    expect(isChosen("Fahrenheit")).toBe(true);
  });

  it("preserves a live change when a pending edit is refused", async () => {
    await show(admin);
    let reject!: (error: Error) => void;
    vi.mocked(coreJson).mockImplementationOnce(
      () =>
        new Promise((_done, fail) => {
          reject = fail;
        }),
    );
    await type(field("Days"), "30");
    await act(async () => leave(field("Days")));
    await act(async () =>
      live.publish({
        type: "settings",
        app: weather.id,
        settings: { ...stored, temperatureUnit: "fahrenheit" },
      }),
    );
    await act(async () => reject(new CoreError(400, "invalid_request")));
    expect(isChosen("Fahrenheit")).toBe(true);
    expect(field("Days").value).toBe("7");
  });

  it("saves quick successive choices in order while showing the latest choice", async () => {
    await show(admin);
    let resolve!: (value: AppSettings) => void;
    vi.mocked(coreJson).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await act(async () => segment("Fahrenheit").click());
    await act(async () => segment("Celsius").click());
    expect(isChosen("Celsius")).toBe(true);
    // The second write waits, so the core cannot apply these out of order.
    expect(updates).toEqual([]);

    await act(async () =>
      resolve({ ...stored, temperatureUnit: "fahrenheit" }),
    );
    expect(updates).toEqual([{ temperatureUnit: "celsius" }]);
    expect(isChosen("Celsius")).toBe(true);
  });

  it("lets a shared client change them too", async () => {
    await show(tablet);

    expect(
      container.querySelectorAll("input, [role='switch']").length,
    ).toBeGreaterThan(0);
    expect(container.textContent).not.toContain("Admins change these");
  });
});
