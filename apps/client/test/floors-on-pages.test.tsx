// @vitest-environment jsdom
import type {
  DeviceInfo,
  LightFeatures,
  LightsResult,
  Places,
} from "@meetsanctum/app-sdk";
import { deviceTypeOf } from "@meetsanctum/app-sdk";
import { number } from "@meetsanctum/app-sdk/words";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { useDashboards } from "../src/dashboards";
import { byFloor } from "../src/floor-groups";
import { HomeRooms } from "../src/home-dashboard";
import { PlaceLightsDetail } from "../src/place-lights-detail";
import { CategoryPage } from "../src/place-pages";
import { placeOfLightsKey } from "../src/room-lights";
import { useSectionEntities } from "../src/room-sections";
import { getShell } from "../src/shell";
import { SidebarRooms } from "../src/sidebar-rooms";
import { useDevices } from "../src/use-devices";
import { deferred } from "./deferred";

vi.mock("../src/core-fetch", () => ({ coreJson: vi.fn() }));

// Floors on Home, Lights' page and the sidebar: rooms under their floors in
// the household's order, then those on none; a floor's name, which opens
// the detail of all its lights; and floors folding in the sidebar, which
// each device remembers.

const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    hourCycle: "24h",
    language: "en",
  },
  // In the household's order.
  floors: [
    { id: "first", name: "First floor", level: 0 },
    { id: "ground", name: "Ground floor", level: 1 },
  ],
  zones: [],
  rooms: [
    { id: "bedroom", name: "Bedroom", floorId: "first" },
    { id: "hall", name: "Hall", floorId: "ground" },
    { id: "kitchen", name: "Kitchen", floorId: "ground" },
    { id: "shed", name: "Shed", floorId: null },
  ],
};

const light = (
  id: string,
  name: string,
  roomId: string | null,
  on = false,
  features: LightFeatures = {
    brightness: true,
    colorTemperature: null,
    color: false,
  },
): DeviceInfo => {
  const capabilities = [
    {
      id: "light",
      kind: "light",
      features,
      state: { on, brightness: 40 },
      observed: { on, brightness: 40 },
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ] as unknown as DeviceInfo["capabilities"];
  return {
    id,
    name,
    driverName: name,
    type: deviceTypeOf(["light"]),
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId,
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
    capabilities,
  };
};

const devices = [
  light("pendant", "Pendant", "kitchen", true),
  light("ceiling", "Ceiling", "hall", true),
  light("bedside", "Bedside", "bedroom"),
  light("shed-light", "Shed light", "shed"),
  light("loose", "Loose lamp", null),
];

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;

// What a page opened, its detail shown as the shell shows a place's lights.
function Opened(props: {
  opened: string | null;
  devices: ReturnType<typeof useDevices>;
  close: () => void;
}) {
  const place = placeOfLightsKey(props.opened);
  return place ? (
    <PlaceLightsDetail
      container={container}
      place={place}
      open
      onClose={props.close}
      onCovering={() => {}}
      devices={props.devices}
    />
  ) : null;
}

function HomeHarness() {
  const shown = useDevices(live);
  const entities = useSectionEntities(live, [], shown.fail);
  const { home } = useDashboards(live);
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <>
      <HomeRooms
        devices={shown}
        onHome={home.devices}
        homeName={home.name}
        apps={[]}
        entities={entities}
        openRoom={() => {}}
        openNoRoom={() => {}}
        openDevice={(tile) => setOpened(tile.key)}
        onEdit={() => {}}
      />
      <Opened opened={opened} devices={shown} close={() => setOpened(null)} />
    </>
  );
}

function LightsHarness() {
  const shown = useDevices(live);
  const [opened, setOpened] = useState<string | null>(null);
  return (
    <>
      <CategoryPage
        id="lights"
        devices={shown}
        openDevice={(tile) => setOpened(tile.key)}
        openRoom={() => {}}
        back={() => {}}
      />
      <Opened opened={opened} devices={shown} close={() => setOpened(null)} />
    </>
  );
}

async function show(element: React.ReactElement) {
  await act(async () => root.render(element));
  await act(async () => live.refresh());
}

// Floors, rooms and their subheadings in order.
const outline = () =>
  [...container.querySelectorAll("h2, h3, h4")].map(
    (each) => `${each.tagName.toLowerCase()} ${each.textContent}`,
  );
const button = (label: string, within: ParentNode = container) =>
  [...within.querySelectorAll("button")].find(
    (each) => (each.getAttribute("aria-label") ?? each.textContent) === label,
  );
const dialog = () => container.querySelector('[role="dialog"]');
const posted = () =>
  vi
    .mocked(coreJson)
    .mock.calls.filter(([path]) => path === "/api/devices/lights")
    .map(([, init]) => init?.json);
// A floor's heading's button, and what it tells a screen reader besides.
const floorButton = (id: string) =>
  container.querySelector<HTMLButtonElement>(`#${id} > button`);
const description = (element: Element) =>
  element
    .getAttribute("aria-describedby")
    ?.split(" ")
    .map((id) => container.querySelector(`[id="${id}"]`)?.textContent)
    .join(" ");

async function click(element: HTMLElement | null | undefined) {
  if (!element) throw new Error("Nothing to click");
  await act(async () => element.click());
}

const brightness = () =>
  dialog()!.querySelector<HTMLInputElement>('input[type="range"]')!;

async function setBrightness(value: string) {
  const slider = brightness();
  const setValue = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!;
  await act(async () => {
    setValue.call(slider, value);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    slider.dispatchEvent(new FocusEvent("blur"));
  });
}

async function openPower() {
  // The pages not on show draw once the first has painted.
  await act(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => setTimeout(resolve)),
      ),
  );
  await click(button("Power", dialog()!));
}

// A lights card (lights-card.tsx) by its name, and what it says.
const lightsCard = (label: string) =>
  container.querySelector<HTMLElement>(`[role=group][aria-label="${label}"]`);
const said = (card: HTMLElement) =>
  [
    ...card.querySelectorAll(
      ":scope > :first-child > span > span:not(.sr-only)",
    ),
  ].map((line) => line.textContent);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  live = createLiveFeed();
  localStorage.clear();
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/devices") return devices;
    if (path === "/api/places") return places;
    if (path.startsWith("/api/entities?")) return [];
    if (path === "/api/devices/lights") {
      return { on: false, switched: 2, failed: [] };
    }
    const home = {
      id: "home",
      name: "Home",
      background: "mocha",
      kind: "home",
      devices: devices.map((each) => each.id),
    };
    return path === "/api/dashboards" ? [home] : home;
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("rooms by floor", () => {
  it("are none while the home has no floors", () => {
    expect(
      byFloor({ ...places, floors: [] }, ["hall"], (room) => room),
    ).toBeNull();
  });

  it("follow the floors' order, then the rooms on none, leaving out empty floors", () => {
    expect(
      byFloor(places, ["shed", "kitchen", null, "hall"], (room) => room)?.map(
        (group) => [group.floor?.name ?? null, group.items],
      ),
    ).toEqual([
      ["Ground floor", ["kitchen", "hall"]],
      [null, ["shed", null]],
    ]);
  });
});

it.each([
  ["Home", HomeHarness, "home"],
  ["Lights", LightsHarness, "category"],
] as const)(
  "spaces floors 64 px apart on %s",
  async (_page, Harness, prefix) => {
    await show(<Harness />);
    const sections = container.querySelectorAll(
      `section[aria-labelledby^="${prefix}-floor-"]`,
    );
    expect(sections).toHaveLength(3);
    const parent = sections[0]!.parentElement!;
    expect(parent.classList).toContain("gap-16");
    for (const section of sections) {
      expect(section.parentElement).toBe(parent);
    }
  },
);

describe("Home with floors", () => {
  it("heads rooms a level below their floor and Devices a level below their room", async () => {
    await show(<HomeHarness />);
    expect(outline()).toEqual([
      "h2 First floor",
      "h3 Bedroom",
      "h4 Devices",
      "h2 Ground floor",
      "h3 Hall",
      "h4 Devices",
      "h3 Kitchen",
      "h4 Devices",
      "h2 Other rooms",
      "h3 Shed",
      "h4 Devices",
      "h3 No room",
      "h4 Devices",
    ]);
  });

  it("heads a floor with its name alone, a title over rooms at the page's edge", async () => {
    await show(<HomeHarness />);
    const findSection = (id: string) =>
      container.querySelector(`section[aria-labelledby="${id}"]`)!;
    for (const id of ["home-floor-ground", "home-floor-other-rooms"]) {
      const section = findSection(id);
      const heading = section.querySelector("h2")!;
      // No mark beside the name, and the floor's type: 20 px in medium.
      expect(section.firstElementChild?.querySelector("svg")).toBeNull();
      expect(heading.classList).toContain("text-[20px]");
      expect(heading.classList).toContain("font-medium");
      // Nothing of the floor is indented, at any width.
      expect(section.innerHTML).not.toMatch(/\bps-6\.5\b/);
    }
  });

  it("makes a floor's name the button that opens its lights, with nothing more on its line", async () => {
    await show(<HomeHarness />);
    const ground = floorButton("home-floor-ground")!;
    // The floor's name, in the heading's type, and no chip or chevron.
    expect(ground.textContent).toBe("Ground floor");
    expect(ground.dataset.size).toBe("heading");
    expect(ground.getAttribute("aria-haspopup")).toBe("dialog");
    expect(ground.querySelector("svg")).toBeNull();
    expect(description(ground)).toBe("Lights, 2 on · 40%");
    // All off upstairs: it still opens, since the detail can turn them on.
    expect(description(floorButton("home-floor-first")!)).toBe("Lights, Off");
    // The rooms on no floor have none.
    expect(floorButton("home-floor-other-rooms")).toBeNull();
    expect(
      [...container.querySelectorAll("button")].filter((each) =>
        each.getAttribute("aria-label")?.startsWith("Turn off lights on "),
      ),
    ).toEqual([]);

    await click(ground);
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Lights");
    expect(dialog()?.textContent).toContain("Ground floor · 2 on · 40%");
    expect(posted()).toEqual([]);
  });

  it("dims and switches every light on the floor from its detail", async () => {
    await show(<HomeHarness />);
    await click(floorButton("home-floor-ground"));
    await setBrightness("70");
    await openPower();
    await click(button("Lights on Ground floor", dialog()!));
    expect(posted()).toEqual([
      { place: { kind: "floor", id: "ground" }, set: { brightness: 70 } },
      { place: { kind: "floor", id: "ground" }, to: "off" },
    ]);
  });

  it("turns a floor's lights on from its detail while all are off", async () => {
    await show(<HomeHarness />);
    await click(floorButton("home-floor-first"));
    expect(dialog()?.textContent).toContain("First floor · Off");
    await openPower();
    await click(button("Lights on First floor", dialog()!));
    expect(posted()).toEqual([
      { place: { kind: "floor", id: "first" }, to: "on" },
    ]);
  });

  it("waits for a floor's off request before sending its next on request", async () => {
    await show(<HomeHarness />);
    await click(floorButton("home-floor-ground"));
    await openPower();

    const off = deferred<LightsResult>();
    vi.mocked(coreJson).mockReturnValueOnce(off.promise);
    await click(button("Lights on Ground floor", dialog()!));
    expect(dialog()?.textContent).toContain("Ground floor · Off");
    await click(button("Lights on Ground floor", dialog()!));
    expect(posted()).toEqual([
      { place: { kind: "floor", id: "ground" }, to: "off" },
    ]);

    await act(async () => off.resolve({ on: false, switched: 2, failed: [] }));
    expect(posted()).toEqual([
      { place: { kind: "floor", id: "ground" }, to: "off" },
      { place: { kind: "floor", id: "ground" }, to: "on" },
    ]);
  });

  it("sets colour and white for a floor with different lights across rooms", async () => {
    await show(<HomeHarness />);
    const pendant = light("pendant", "Pendant", "kitchen", true, {
      brightness: true,
      colorTemperature: { min: 153, max: 500 },
      color: true,
    });
    await act(async () =>
      live.publish({ type: "device", id: pendant.id, device: pendant }),
    );
    await click(floorButton("home-floor-ground"));

    const picker = dialog()!.querySelector('[role="tabpanel"]')!;
    await click(button("Colour", picker));
    await click(button("Blue", dialog()!));
    await click(button("White", picker));
    await click(button(`${number("en", 2000)} K`, dialog()!));
    expect(posted()).toEqual([
      {
        place: { kind: "floor", id: "ground" },
        set: { hue: 220, saturation: 100 },
      },
      {
        place: { kind: "floor", id: "ground" },
        set: { colorTemperature: 500 },
      },
    ]);
  });

  it("drops the brightness preview when a dark floor's command fails", async () => {
    await show(<HomeHarness />);
    await click(floorButton("home-floor-first"));
    expect(brightness().value).toBe("0");
    let reject!: (error: Error) => void;
    const setting = new Promise<LightsResult>((_resolve, fail) => {
      reject = fail;
    });
    vi.mocked(coreJson).mockReturnValueOnce(setting);
    await setBrightness("70");
    expect(posted()).toEqual([
      { place: { kind: "floor", id: "first" }, set: { brightness: 70 } },
    ]);
    expect(brightness().value).toBe("70");

    await act(async () => reject(new Error("Unavailable")));
    expect(brightness().value).toBe("0");
  });
});

describe("Lights' page with floors", () => {
  it("heads its rooms by floor, each floor's name opening its lights and each room with its Lights tile", async () => {
    await show(<LightsHarness />);
    expect(outline()).toEqual([
      "h2 First floor",
      "h3 Bedroom",
      "h2 Ground floor",
      "h3 Hall",
      "h3 Kitchen",
      "h2 Other rooms",
      "h3 Shed",
      "h3 No room",
    ]);
    // The home's card, segmented, its switch on the right.
    expect(said(lightsCard("Lights")!)).toEqual(["Lights", "2 on"]);
    expect(description(floorButton("category-floor-ground")!)).toBe(
      "Lights, 2 on · 40%",
    );
    expect(description(floorButton("category-floor-first")!)).toBe(
      "Lights, Off",
    );
    expect(floorButton("category-floor-other-rooms")).toBeNull();
    await click(floorButton("category-floor-ground"));
    expect(dialog()?.textContent).toContain("Ground floor · 2 on · 40%");
    expect(button("Lights in Kitchen")?.getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(button("Lights in Bedroom")?.getAttribute("aria-pressed")).toBe(
      "false",
    );
  });
});

describe("the sidebar's floors", () => {
  const open = vi.fn();
  async function sidebar(currentRoom: string | null = null) {
    await act(async () =>
      root.render(
        <nav>
          <SidebarRooms
            places={places}
            currentRoom={currentRoom}
            hasNoRoom
            isNoRoomCurrent={false}
            openRoom={open}
            openNoRoom={() => {}}
          />
        </nav>,
      ),
    );
  }
  const rows = () =>
    [...container.querySelectorAll("button")].map((each) => {
      const nested = each.closest("[role=group]") ? "  " : "";
      return `${nested}${each.textContent}`;
    });
  const floorRow = (name: string) =>
    [...container.querySelectorAll("button[aria-expanded]")].find((each) =>
      each.textContent?.startsWith(name),
    ) as HTMLButtonElement;

  const headings = () =>
    [...container.querySelectorAll("h2")].map((each) => each.textContent);

  it("heads each floor's rooms with the floor, then the rooms on none and No room under Other rooms", async () => {
    await sidebar();
    expect(rows()).toEqual([
      "First floor",
      "  Bedroom",
      "Ground floor",
      "  Hall",
      "  Kitchen",
      "Shed",
      "No room",
    ]);
    expect(headings()).toEqual(["First floor", "Ground floor", "Other rooms"]);
    expect(floorRow("Ground floor").closest("h2")).not.toBeNull();
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe("true");
  });

  it("keeps one Rooms heading in a home without floors", async () => {
    await act(async () =>
      root.render(
        <nav>
          <SidebarRooms
            places={{ ...places, floors: [] }}
            currentRoom={null}
            hasNoRoom
            isNoRoomCurrent={false}
            openRoom={open}
            openNoRoom={() => {}}
          />
        </nav>,
      ),
    );
    expect(headings()).toEqual(["Rooms"]);
    expect(container.querySelector("[aria-expanded]")).toBeNull();
  });

  it("folds a floor's rooms away, says how many it holds, and keeps that on the device", async () => {
    await sidebar("kitchen");
    await act(async () => floorRow("Ground floor").click());
    expect(rows()).toEqual([
      "First floor",
      "  Bedroom",
      "Ground floor2",
      "  Kitchen",
      "Shed",
      "No room",
    ]);
    // It holds the page on show, so that room's row stays under it.
    const kitchen = [...container.querySelectorAll("button")].find(
      (each) => each.textContent === "Kitchen",
    );
    expect(kitchen?.getAttribute("aria-current")).toBe("page");
    expect(floorRow("Ground floor").hasAttribute("aria-current")).toBe(false);
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(
      localStorage.getItem("sanctum.preference.sidebar.folded-floors"),
    ).toBe('["ground"]');

    await sidebar("hall");
    expect(rows()).toEqual([
      "First floor",
      "  Bedroom",
      "Ground floor2",
      "  Hall",
      "Shed",
      "No room",
    ]);
    expect(button("Hall")?.getAttribute("aria-current")).toBe("page");
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe(
      "false",
    );

    await sidebar();
    expect(rows()).toEqual([
      "First floor",
      "  Bedroom",
      "Ground floor2",
      "Shed",
      "No room",
    ]);
    expect(container.querySelector('[aria-current="page"]')).toBeNull();
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe(
      "false",
    );

    // Another start of the sidebar keeps it folded.
    await act(async () => root.render(<nav />));
    await sidebar("kitchen");
    await act(async () => {});
    expect(rows()).toContain("Ground floor2");
  });

  it("keeps folds with a key the desktop preference store accepts", async () => {
    const saved = new Map<string, string>();
    const preferences = getShell().preferences;
    vi.spyOn(preferences, "get").mockImplementation(
      async (key) => saved.get(key) ?? null,
    );
    vi.spyOn(preferences, "set").mockImplementation(async (key, value) => {
      if (!/^[a-z][a-z0-9.-]{0,63}$/.test(key)) {
        throw new TypeError("Not a preference to keep");
      }
      saved.set(key, value);
    });
    await sidebar();
    await act(async () => floorRow("Ground floor").click());
    await act(async () => root.render(<nav />));
    await sidebar();
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe(
      "false",
    );
  });

  it("preserves an early fold and the other saved folds when preferences arrive late", async () => {
    let answer!: (value: string | null) => void;
    vi.spyOn(getShell().preferences, "get").mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await sidebar();
    await act(async () => floorRow("Ground floor").click());
    await act(async () => answer('["first"]'));
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(floorRow("First floor").getAttribute("aria-expanded")).toBe("false");
    await act(async () => root.render(<nav />));
    await sidebar();
    expect(floorRow("Ground floor").getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(floorRow("First floor").getAttribute("aria-expanded")).toBe("false");
  });
});
