// @vitest-environment jsdom
import type { AppInfo, DeviceInfo, EntityInfo } from "@meetsanctum/app-sdk";
import { createLiveFeed } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { HomeRooms } from "../src/home-dashboard";
import { followLanguage, ScreenLanguage } from "../src/language";
import { RoomPage } from "../src/place-pages";
import { useSectionEntities } from "../src/room-sections";
import { useDevices } from "../src/use-devices";
import {
  entity,
  hallLight,
  lamp,
  moods,
  places,
  relax,
} from "./place-pages-fixtures";

// Opens a room's line as a list from its page's top bar.
const openStatus = vi.fn();

vi.mock("../src/core-fetch", () => ({ coreJson: vi.fn() }));

// Whether this device has its big lights switch on (drawing.ts).
const bigSwitch = vi.hoisted(() => ({ on: true }));
vi.mock("../src/drawing", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/drawing")>()),
  useBigLightsSwitch: () => bigSwitch.on,
}));

// A room's row of looks: apps' buttons as chips, then apps' tiles, on its
// page and on Home, with no heading. The room's lights are its Lights tile's,
// first among its devices.

const glow: AppInfo = {
  ...moods,
  id: "sanctum.example",
  name: "Example",
  provides: {
    ...moods.provides,
    roomSections: [
      {
        id: "example.room",
        title: "Glow",
        entityType: "example.glow",
        kind: "buttons",
        order: 300,
        press: { action: "example.toggle" },
      },
    ],
  },
};
const officeGlow = entity("sanctum.example", "example.glow", "office", {
  placeId: "office",
  name: "Glow",
  icon: "sun",
  active: true,
  input: { placeId: "office" },
});
const hallGlow = entity("sanctum.example", "example.glow", "hall", {
  placeId: "hall",
  name: "Glow",
  icon: "sun",
  active: false,
  input: { placeId: "hall" },
});

let root: Root;
let container: HTMLDivElement;
let live: ReturnType<typeof createLiveFeed>;
let devices: DeviceInfo[];
let entities: EntityInfo[];

function Harness(props: { page: "room" | "home"; apps: AppInfo[] }) {
  const shown = useDevices(live);
  const sectionEntities = useSectionEntities(live, props.apps, shown.fail);
  return props.page === "room" ? (
    <RoomPage
      openStatus={openStatus}
      roomId="office"
      devices={shown}
      apps={props.apps}
      entities={sectionEntities}
      openDevice={() => {}}
      openThermostat={() => {}}
      back={() => {}}
    />
  ) : (
    <HomeRooms
      devices={shown}
      onHome={[]}
      homeName="Home"
      apps={props.apps}
      entities={sectionEntities}
      openRoom={() => {}}
      openNoRoom={() => {}}
      openDevice={() => {}}
      onEdit={() => {}}
    />
  );
}

async function show(page: "room" | "home", apps: AppInfo[] = [moods, glow]) {
  await act(async () => {
    root.render(
      <ScreenLanguage>
        <Harness page={page} apps={apps} />
      </ScreenLanguage>,
    );
  });
  await act(async () => {
    live.refresh();
  });
}

const buttons = () =>
  [...container.querySelectorAll("button")] as HTMLButtonElement[];
const named = (label: string) =>
  buttons().find((each) => each.getAttribute("aria-label") === label);
// A room's row, by what each of its looks says, without the room's lights'
// big switch that leads it on the room's page (room-lights.test.tsx).
const rowOf = (room: string) =>
  [
    ...(container
      .querySelector(`[role=group][aria-label='Looks in ${room}']`)
      ?.querySelectorAll("button") ?? []),
  ]
    .map((each) => each.getAttribute("aria-label") ?? each.textContent)
    .filter((label) => !label?.startsWith("Turn "));
const posted = (path: string) =>
  vi
    .mocked(coreJson)
    .mock.calls.filter(([each]) => each === path)
    .map(([, init]) => init?.json);

beforeEach(() => {
  bigSwitch.on = true;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  live = createLiveFeed();
  devices = [lamp, hallLight];
  entities = [relax, officeGlow, hallGlow];
  vi.mocked(coreJson).mockReset();
  vi.mocked(coreJson).mockImplementation(async (path) => {
    if (path === "/api/devices") return devices;
    if (path === "/api/places") return places;
    if (path.startsWith("/api/entities?")) {
      const query = new URLSearchParams(path.split("?")[1]);
      return entities.filter(
        (each) =>
          each.app === query.get("app") && each.type === query.get("type"),
      );
    }
    return { switched: 1, failed: [] };
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

describe("a room's row", () => {
  it("keeps the big switch's grid under the chips at every width", async () => {
    await show("room", [glow]);
    const chip = named("Glow in Office")!;
    const row = chip.closest("[role=group]")!;
    const grid = named("Turn off lights in Office")!.parentElement!;
    expect(grid.matches(".tile-grid")).toBe(true);
    expect(grid.children).toHaveLength(1);
    for (const element of [grid, chip, chip.parentElement!, row]) {
      expect(element.classList).not.toContain("sm:hidden");
      expect(element.classList).not.toContain("hidden");
    }
  });

  it("holds only the looks on a device without the big switch", async () => {
    bigSwitch.on = false;
    await show("room");
    expect(named("Turn off lights in Office")).toBeUndefined();
    const grid = named("Relax in Office")!.parentElement!;
    expect(grid.firstElementChild).toBe(named("Relax in Office"));
  });

  it("has apps' buttons as chips, then their tiles, with no heading", async () => {
    await show("room");
    expect(rowOf("Office")).toEqual(["Glow in Office", "Relax in Office"]);
    // A chip shows its name, and adds the room for a screen reader.
    expect(named("Glow in Office")?.textContent).toBe("Glow");
    expect(named("Glow in Office")?.getAttribute("aria-pressed")).toBe("true");
    expect(
      [...container.querySelectorAll("h2")].map((each) => each.textContent),
    ).toEqual(["Lights"]);
  });

  it("shows a tile that still carries every language in the screen's", async () => {
    const url = window.location.href;
    window.history.replaceState(null, "", "?language=de");
    const stop = followLanguage(window, true);
    const example = {
      ...glow,
      provides: {
        ...glow.provides,
        roomSections: [
          { ...glow.provides.roomSections[0]!, kind: "tiles" as const },
        ],
      },
    };
    entities = [
      {
        ...officeGlow,
        name: "Desk",
        state: {
          ...(officeGlow.state as object),
          name: { en: "Desk", de: "Schreibtisch" },
        },
      },
    ];
    try {
      await show("room", [example]);
      expect(named("Schreibtisch in Office")?.textContent).toBe("Schreibtisch");
    } finally {
      stop();
      window.history.replaceState(null, "", url);
    }
  });

  it("lights one look at most, a button before a tile that says it is active too", async () => {
    // Relax says it is active as well: its lights happen to show Glow's look.
    await show("room");
    expect(named("Glow in Office")?.getAttribute("aria-pressed")).toBe("true");
    expect(named("Relax in Office")?.getAttribute("aria-pressed")).toBe(
      "false",
    );
    entities = [
      relax,
      {
        ...officeGlow,
        state: { ...(officeGlow.state as object), active: false },
      },
    ];
    await show("room");
    expect(named("Relax in Office")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("puts its chips on a line of their own, over its tiles", async () => {
    await show("room");
    const chips = named("Glow in Office")!.parentElement!;
    expect(chips.className).toContain("flex-wrap");
    expect(chips.firstElementChild).toBe(named("Glow in Office"));
    expect(chips.nextElementSibling?.matches(".tile-grid")).toBe(true);
    expect(chips.nextElementSibling?.contains(named("Relax in Office")!)).toBe(
      true,
    );
  });

  it("reserves the last three columns' first four rows for the big lights switch at every width", async () => {
    await show("room");
    const big = named("Turn off lights in Office")!;
    const look = named("Relax in Office")!;
    const grid = look.parentElement!;
    expect(big.parentElement).toBe(grid);
    expect(grid.classList).toContain("tile-grid");
    expect(grid.classList).toContain("auto-rows-(--cell)");
    // Placed from the grid's end, so it is at the right edge however many
    // columns a wider screen has.
    for (const placement of [
      "col-start-[-4]",
      "col-end-[-1]",
      "row-start-1",
      "row-span-4",
    ]) {
      expect(big.classList).toContain(placement);
    }
    for (const element of [big, look, grid, big.closest("[role=group]")!]) {
      expect(element.classList).not.toContain("sm:hidden");
      expect(element.classList).not.toContain("hidden");
    }
  });

  it("puts a tile section of a lower weight first, as Natural Light's before the moods", async () => {
    // Natural Light's tiles weigh 100, Moods' 200.
    const sun: AppInfo = {
      ...glow,
      provides: {
        ...glow.provides,
        roomSections: [
          { ...glow.provides.roomSections[0]!, kind: "tiles", order: 100 },
        ],
      },
    };
    await show("room", [moods, sun]);
    expect(rowOf("Office")).toEqual(["Glow in Office", "Relax in Office"]);
    const grid = named("Relax in Office")!.parentElement!;
    expect(grid.matches(".tile-grid")).toBe(true);
    // After the lights' big switch, which leads the grid on the room's page.
    expect(grid.children[0]?.getAttribute("aria-label")).toBe(
      "Turn off lights in Office",
    );
    expect(grid.children[1]).toBe(named("Glow in Office"));
    expect(named("Glow in Office")?.getAttribute("aria-pressed")).toBe("true");
    expect(named("Relax in Office")?.getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it("calls the section's action with the chip's input on a tap", async () => {
    await show("room");
    await act(async () => {
      named("Glow in Office")!.click();
    });
    expect(posted("/api/apps/sanctum.example/actions/example.toggle")).toEqual([
      { placeId: "office" },
    ]);
  });

  it.each([
    { page: "room", label: "Glow in Office" },
    { page: "home", label: "Relax in Office" },
  ] as const)(
    "shows a failed tap on $label on the $page page",
    async ({ page, label }) => {
      const animate = vi.fn();
      Element.prototype.animate = animate;
      try {
        await show(page);
        const control = named(label)!;
        vi.mocked(coreJson).mockImplementationOnce(async () => {
          throw new Error("unavailable");
        });
        await act(async () => {
          control.click();
        });
        expect(animate.mock.contexts).toContain(control);
      } finally {
        delete (Element.prototype as Partial<Element>).animate;
      }
    },
  );

  it.each([
    {
      failure: "the request is refused",
      answer: () => Promise.reject(new Error("unavailable")),
    },
    {
      failure: "no light could be switched",
      answer: async () => ({
        on: false,
        switched: 0,
        failed: [{ device: lamp.id, capability: lamp.capabilities[0]!.id }],
      }),
    },
  ])(
    "shows a failure on the room's Lights tile when $failure",
    async ({ answer }) => {
      const animate = vi.fn();
      Element.prototype.animate = animate;
      try {
        await show("room");
        // Its round icon switches the room's lights; the tile shows it.
        const icon = named("Lights in Office")!;
        const tile = buttons().find((each) =>
          each.getAttribute("aria-label")?.startsWith("Lights in Office, "),
        )!;
        vi.mocked(coreJson).mockImplementationOnce(answer);
        await act(async () => {
          icon.click();
        });
        expect(animate.mock.contexts).toContain(tile);
      } finally {
        delete (Element.prototype as Partial<Element>).animate;
      }
    },
  );

  it("is under each room's name on Home, as on its page", async () => {
    await show("home");
    expect(named("Glow in Office")?.getAttribute("aria-pressed")).toBe("true");
    expect(named("Glow in Hall")?.getAttribute("aria-pressed")).toBe("false");
    expect(rowOf("Office")).toEqual(["Glow in Office", "Relax in Office"]);
    expect(rowOf("Hall")).toEqual(["Glow in Hall"]);
  });

  it("shows a room on Home that has nothing else to show", async () => {
    devices = [];
    entities = [hallGlow];
    await show("home");
    expect(
      [...container.querySelectorAll("h2")].map((each) => each.textContent),
    ).toEqual(["Hall"]);
    expect(named("Glow in Hall")).toBeDefined();
  });

  it("dims a paused chip and gives the highlight to the running app", async () => {
    await show("room", [moods, { ...glow, state: "paused" }]);
    const paused = named("Glow in Office: Paused");
    const mood = named("Relax in Office");
    expect(paused?.disabled).toBe(true);
    expect(paused?.title).toBe("Glow in Office: Paused");
    expect(paused?.getAttribute("aria-pressed")).toBe("false");
    expect(mood?.disabled).toBe(false);
    expect(mood?.getAttribute("aria-pressed")).toBe("true");
  });

  it("leaves out an app's chips once it is turned off", async () => {
    await show("room", [moods, { ...glow, state: "off" }]);
    expect(rowOf("Office")).toEqual(["Relax in Office"]);
  });
});
