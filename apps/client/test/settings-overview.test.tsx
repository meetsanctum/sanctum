// @vitest-environment jsdom
import type {
  AppInfo,
  DeviceInfo,
  Language,
  Places,
} from "@meetsanctum/app-sdk";
import type { ClientInfo, Me, PersonInfo } from "@meetsanctum/auth-protocol";
import {
  createLiveFeed,
  LanguageProvider,
  type PageParams,
} from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { SettingsPage } from "../src/settings";
import { zoneName } from "../src/settings-overview";
import { unknownHome } from "./home-fixtures";
import { light, office, zigbee } from "./settings-devices-fixtures";

// Settings' first page: a row for each area, which says how it stands in a
// few words and opens the area's page, which leads with Back to Settings.

vi.mock("../src/core-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/core-fetch")>()),
  coreJson: vi.fn(),
}));

const maya: Me = {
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
const tablet: ClientInfo = {
  ...maya.client,
  id: "tablet",
  name: "Kitchen tablet",
  kind: "shared",
  personId: null,
  current: false,
  reduceEffects: false,
  reduceMotion: false,
  bigLightsSwitch: false,
};

const home: Places = {
  home: {
    name: "Office",
    timeZone: "Europe/Zurich",
    temperatureUnit: "celsius",
    hourCycle: "24h",
    language: "en",
  },
  floors: [{ id: "ground", name: "Ground floor", level: 0 }],
  rooms: [
    { ...office, floorId: "ground" },
    { id: "hall", name: "Hall", floorId: "ground" },
  ],
  zones: [],
};
const weather: AppInfo = {
  ...zigbee,
  id: "sanctum.weather",
  name: "Weather",
  waiting: { id: "u1", version: "0.5.0", build: "b", needs: [] } as never,
};

let container: HTMLDivElement;
let root: Root;
let clients: ClientInfo[];
let people: { name: string }[];
let agents: unknown[];
let models: unknown[];
let opened: [string, PageParams | undefined][];
let wentBack: number;
const live = createLiveFeed();

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
    },
  );
  clients = [maya.client, tablet, { ...tablet, id: "phone", name: "Phone" }];
  agents = [{ id: "codex" }, { id: "claude" }];
  people = [
    { name: "Maya" },
    { name: "Jonas" },
    { name: "Ida" },
    { name: "Sam" },
  ];
  models = [
    {
      id: "mac",
      kind: "computer",
      model: "qwen3:8b",
      modelName: "Qwen3 8B",
      computer: "Office Mac",
      inUse: true,
      tokens: { today: 0, month: 0 },
    },
  ];
  opened = [];
  wentBack = 0;
  vi.mocked(coreJson).mockImplementation(async (path: string) => {
    if (path === "/api/auth/clients") return clients as never;
    if (path === "/api/people") return people as never;
    if (path === "/api/auth/agents") return agents as never;
    if (path === "/api/models") return { sources: models } as never;
    throw new Error(`unexpected ${path}`);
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

async function show(
  props: {
    page?: string;
    params?: PageParams;
    backTo?: string;
    apps?: AppInfo[];
    devices?: DeviceInfo[];
    places?: Places;
    me?: Me;
    language?: Language;
  } = {},
) {
  await act(async () =>
    root.render(
      <LanguageProvider language={props.language ?? "en"}>
        <SettingsPage
          page={props.page ?? "main"}
          params={props.params ?? {}}
          open={(page, params) => opened.push([page, params])}
          back={() => wentBack++}
          backTo={props.backTo}
          apps={props.apps ?? []}
          me={props.me ?? maya}
          core={{ state: "online", version: "1.2.3" } as never}
          live={live}
          devices={{ devices: props.devices ?? [], places: props.places }}
          home={unknownHome}
          onUpdating={() => undefined}
          status={{ problems: [], host: null } as never}
        />
      </LanguageProvider>,
    ),
  );
}

const rows = () =>
  [
    ...container.querySelectorAll<HTMLButtonElement>(
      'nav[aria-label="Settings"] button',
    ),
  ].map((button) => button.textContent);

const row = (area: string) =>
  [
    ...container.querySelectorAll<HTMLButtonElement>(
      'nav[aria-label="Settings"] button',
    ),
  ].find((button) => button.textContent?.startsWith(area))!;

it("adds a person and opens their Settings page using the returned ID", async () => {
  const added: PersonInfo = {
    id: "new-person",
    name: "Ida West",
    avatar: null,
    colour: "#fcd2b3",
    language: null,
  };
  const household = [maya.person!];
  vi.mocked(coreJson).mockImplementation(async (path, init) => {
    if (path === "/api/people") return household as never;
    if (
      path === "/api/auth/logins" ||
      path === "/api/auth/invites" ||
      path === "/api/auth/clients" ||
      path === "/api/auth/agents"
    )
      return [] as never;
    if (path === "/api/people/add" && init?.method === "POST") {
      household.push(added);
      return added as never;
    }
    throw new Error(`unexpected ${path}`);
  });
  await show({ page: "people" });
  const addPerson = [...container.querySelectorAll("button")].find(
    (button) => button.textContent === "Add a person",
  )!;
  await act(async () => addPerson.click());
  const dialog = document.querySelector('[role="dialog"]')!;
  const name = dialog.querySelector<HTMLInputElement>("input[maxlength]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(name, "  Ida West  ");
    name.dispatchEvent(new Event("input", { bubbles: true }));
    dialog
      .querySelector<HTMLButtonElement>('[role="radio"][aria-label="Peach"]')!
      .click();
  });
  await act(async () =>
    dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.click(),
  );

  expect(coreJson).toHaveBeenCalledWith("/api/people/add", {
    method: "POST",
    json: { name: "Ida West", colour: "#fcd2b3" },
  });
  expect(opened).toEqual([["person", { id: added.id, added: "yes" }]]);

  const [page, params] = opened[0]!;
  await show({ page, params });
  expect(container.textContent).toContain("Ida West");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
    "Will Ida West sign in?",
  );
});

it("offers Change password on your own page and Reset password elsewhere", async () => {
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/people") return [maya.person] as never;
    if (path === "/api/auth/logins") {
      return [{ personId: "maya", username: "maya" }] as never;
    }
    if (
      path === "/api/auth/invites" ||
      path === "/api/auth/clients" ||
      path === "/api/auth/agents"
    ) {
      return [] as never;
    }
    throw new Error(`unexpected ${path}`);
  });
  const buttons = () =>
    [...container.querySelectorAll("button")].map(
      (button) => button.textContent,
    );
  await show({ page: "person", params: { id: "maya" }, me: maya });
  expect(buttons()).toContain("Change password");
  expect(buttons()).not.toContain("Reset password");
  await show({
    page: "person",
    params: { id: "maya" },
    me: { client: tablet, person: null },
  });
  expect(buttons()).toContain("Reset password");
  expect(buttons()).not.toContain("Change password");
});

describe("the home's time zone on Settings' first page", () => {
  it("shows the German zone name on a German screen in an English home", async () => {
    await show({ places: home, language: "de" });
    const household = [
      ...container.querySelectorAll('nav[aria-label="Einstellungen"] button'),
    ].find((button) => button.textContent?.startsWith("Haushalt"));
    expect(household?.textContent).toContain("Mitteleuropäische Zeit");
  });

  it("goes by its name in the screen's language, else by its city", () => {
    expect(zoneName("en", "Europe/Zurich")).toBe("Central European Time");
    expect(zoneName("de", "Europe/Zurich")).toBe("Mitteleuropäische Zeit");
    // One named only by an offset, or unknown, goes by its city.
    expect(zoneName("de", "Etc/UTC")).toBe("UTC");
    expect(zoneName("de", "Mars/Olympus_Mons")).toBe("Olympus Mons");
  });
});

describe("Settings' first page", () => {
  it("has a row for each area, saying how it stands", async () => {
    await show({
      apps: [zigbee, weather],
      devices: [
        light("lamp", "Office Light", { roomId: "office" }),
        light("sensor", "Hall Sensor", { roomId: "hall", battery: 5 }),
      ],
      places: home,
    });

    expect(rows()).toEqual([
      "HouseholdOffice · Central European Time · Celsius",
      "PeopleMaya and 3 more",
      "Rooms and Floors2 rooms on 1 floor",
      "Devices2 devices",
      "Maintenance1 battery",
      "ActivityWho did what in the home",
      "Apps2 apps · 1 update waiting",
      "AI Agents2 agents",
      "AI ModelsQwen3 8B on Office Mac",
      "Linked DevicesThis device and 2 others",
      "SystemCan't check right now",
    ]);
    expect(row("System").getAttribute("aria-label")).toBe(
      "System: can't check right now",
    );
  });

  it("says what a new home doesn't have yet", async () => {
    clients = [maya.client];
    people = [{ name: "Maya" }];
    agents = [];
    models = [];
    await show({
      apps: [zigbee],
      places: { ...home, floors: [], rooms: [] },
    });

    expect(rows()).toEqual([
      "HouseholdOffice · Central European Time · Celsius",
      "PeopleMaya",
      "Rooms and FloorsNo rooms yet",
      "DevicesNone yet",
      "MaintenanceNothing to do",
      "ActivityWho did what in the home",
      "Apps1 app",
      "AI AgentsNone yet",
      "AI ModelsNone yet",
      "Linked DevicesThis device",
      "SystemCan't check right now",
    ]);
  });

  it("counts rooms and floors without putting unassigned rooms on a floor", async () => {
    await show({ places: { ...home, rooms: [office, home.rooms[1]!] } });
    expect(row("Rooms and Floors").textContent).toBe(
      "Rooms and Floors2 rooms · 1 floor",
    );

    await show({ places: { ...home, rooms: [] } });
    expect(row("Rooms and Floors").textContent).toBe(
      "Rooms and FloorsNo rooms yet · 1 floor",
    );
  });

  it("updates the client count on the shell's next refresh", async () => {
    await show();
    expect(row("Linked Devices").textContent).toBe(
      "Linked DevicesThis device and 2 others",
    );

    clients = [maya.client, tablet];
    await act(async () => live.refresh());

    expect(row("Linked Devices").textContent).toBe(
      "Linked DevicesThis device and 1 other",
    );
  });

  it("opens each area's page", async () => {
    await show({ places: home });

    for (const area of [
      "Household",
      "People",
      "Rooms and Floors",
      "Devices",
      "Maintenance",
      "Activity",
      "Apps",
      "Linked Devices",
      "System",
    ]) {
      await act(async () => row(area).click());
    }

    expect(opened.map(([page]) => page)).toEqual([
      "household",
      "people",
      "rooms",
      "devices",
      "maintenance",
      "activity",
      "apps",
      "clients",
      "system",
    ]);
  });
});

describe("an area's page", () => {
  it("leads with Back, named for the page under it, and has its title once", async () => {
    await show({ page: "clients", backTo: "Settings" });

    const back = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Back to Settings"]',
    )!;
    expect(back.textContent).toBe("Settings");
    // The page's title once, then its cards' headings.
    expect(
      [...container.querySelectorAll("h1, h2")].map((each) => each.textContent),
    ).toEqual(["Linked Devices", "This Device", "Other Devices"]);
    expect(container.textContent).toContain("Add a shared device");

    await act(async () => back.click());
    expect(wentBack).toBe(1);
  });

  it("closes with Done when it was opened from elsewhere", async () => {
    await show({ page: "maintenance" });
    expect(container.querySelector('button[aria-label^="Back to"]')).toBeNull();
    expect(
      [...container.querySelectorAll("button")].some(
        (button) => button.textContent === "Done",
      ),
    ).toBe(true);

    await show({ page: "maintenance", backTo: "Settings" });
    expect(
      [...container.querySelectorAll("button")].some(
        (button) => button.textContent === "Done",
      ),
    ).toBe(false);
  });
});
