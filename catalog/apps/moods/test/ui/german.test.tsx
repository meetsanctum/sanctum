// @vitest-environment jsdom
import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import {
  AppScope,
  HomeTimeZoneProvider,
  LanguageProvider,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { act, type ComponentType, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RoomMotion } from "../../src/motion/room-motion.js";
import { MoodPage } from "../../src/ui/mood-editor";
import type { Mood } from "../../src/ui/mood-draft";
import { MainPage } from "../../src/ui/pages";
import { PressesPage } from "../../src/ui/presses";
import { RoomMoodsPage } from "../../src/ui/room-moods";
import { ScheduledMoodPage } from "../../src/ui/scheduled-editor";
import type { RoomSchedule } from "../../src/ui/schedules";
import { MoodsProvider } from "../../src/ui/state";
import {
  device,
  illuminanceCapability,
  lightCapability,
  motionCapability,
} from "../moods/home";
import { fakeClient } from "./support";

// Moods' pages in German: a room's moods, schedule, turning on and motion,
// the mood editor, a scheduled mood's editor and a remote's presses, with a
// smart mood named in German and times and levels as German writes them.

const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  zones: [],
  rooms: [{ id: "office", name: "Office", floorId: null }],
};

const remote: DeviceInfo = {
  ...device("remote", "office", [
    {
      id: "button",
      kind: "button",
      features: { actions: ["single", "hold"], holds: ["hold"] },
      state: null,
      observed: null,
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ]),
  name: "Office button",
};
const devices: DeviceInfo[] = [
  device("lamp", "office", [lightCapability({ on: false })]),
  {
    ...device("sensor", "office", [
      motionCapability(false),
      illuminanceCapability(318),
    ]),
    name: "Office sensor",
  },
  remote,
];

// A smart mood, named in English as Moods keeps it.
const harbour: Mood = {
  id: "harbour",
  roomId: "office",
  name: "Quiet harbour",
  icon: "waves",
  lights: [],
  smart: { definition: "quiet-harbor", brightness: 53, off: [] },
};
const schedule: RoomSchedule = {
  roomId: "office",
  scheduled: [
    {
      id: "morning",
      roomId: "office",
      moodId: "harbour",
      start: 390,
      end: 540,
    },
  ],
  turnOn: "followSchedule",
  snapshot: null,
};
const motion: RoomMotion = {
  roomId: "office",
  turnOn: true,
  darkerThan: 30,
  turnOffAfter: 10,
};

function answer(action: string) {
  switch (action) {
    case "moods.moods":
      return Promise.resolve([harbour]);
    case "moods.schedules":
      return Promise.resolve([schedule]);
    case "moods.motion":
      return Promise.resolve([motion]);
    case "moods.presses":
      return Promise.resolve({
        presses: ["single", "hold"].map((action) => ({
          action,
          choice: null,
          default: {
            kind: "lights",
            place: { kind: "room", id: "office" },
            to: action === "hold" ? "brightenOrDimWhileHeld" : "toggle",
          },
          hold: action === "hold",
        })),
        defaults: { roomId: "office", dimmer: false },
      });
    default:
      return Promise.resolve({ switched: 1, failed: [] });
  }
}

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  // Radix's slider measures itself.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T12:00:00Z"));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function show(
  Page: ComponentType<PageProps>,
  params: PageProps["params"] = {},
) {
  await render(
    <Page
      params={params}
      open={() => {}}
      back={() => {}}
      openSettings={() => {}}
      openDevice={() => {}}
      openHousehold={() => {}}
      openAiModels={() => {}}
      addDevices={() => {}}
    />,
  );
}

async function render(page: ReactNode) {
  const client = fakeClient();
  client.devices.mockResolvedValue(devices);
  client.places.mockResolvedValue(places);
  client.call.mockImplementation(answer);
  await act(async () => {
    root.render(
      <LanguageProvider language="de">
        <HomeTimeZoneProvider timeZone="UTC" hourCycle="24h">
          <AppScope client={client}>
            <MoodsProvider>{page}</MoodsProvider>
          </AppScope>
        </HomeTimeZoneProvider>
      </LanguageProvider>,
    );
  });
}

const text = () => container.textContent ?? "";
const labelled = (label: string) =>
  container.querySelector(`[aria-label="${label}"]`);

describe("Moods' pages in German", () => {
  it("say what each room has, in the screen's language", async () => {
    await show(MainPage);

    expect(container.querySelector("h1")?.textContent).toBe("Stimmungen");
    expect(container.querySelector("h1")?.getAttribute("lang")).toBe("de");
    const room = [...container.querySelectorAll("button")].find((button) =>
      button.textContent?.startsWith("Office"),
    );
    expect(room?.textContent).toBe("Office");
    expect(text()).toContain("Ruhiger Hafen um 06:30");
    expect(text()).toContain("An und aus mit Bewegung");
    expect(labelled("Neue Stimmung in Office")).not.toBeNull();
    expect(labelled("Ruhiger Hafen in Office starten")).not.toBeNull();
    expect(room?.closest("[lang]")?.getAttribute("lang")).toBe("de");
  });

  it("word a room's moods, schedule, turning on and motion", async () => {
    await show(RoomMoodsPage, { placeId: "office" });

    expect(container.querySelector("h1")?.textContent).toBe(
      "Stimmungen in Office",
    );
    expect(labelled("Ruhiger Hafen bearbeiten")).not.toBeNull();
    expect(text()).toContain("Neue Stimmung");
    expect(text()).toContain("ZeitplanJeden Tag");
    expect(text()).toContain("Ruhiger Hafen06:30 bis 09:00");
    expect(labelled("Ruhiger Hafen 06:30 bis 09:00. Jetzt 12:00.")).not.toBe(
      null,
    );
    expect(text()).toContain(
      "Schaltest du die Lichter jetzt ein, geht jedes Licht so an, wie es sich selbst merkt.",
    );
    expect(text()).toContain(
      "Lichter bei Bewegung einschaltenWenn jedes Licht in Office aus ist",
    );
    expect(text()).toContain("Office misst gerade 320 lx");
    expect(text()).toContain("10 Minuten");
    expect(text()).toContain(
      "Bei Bewegung gehen die Lichter so an, wie das Einschalten von Office sie bringt.",
    );
  });

  it("names the mood gallery, its collections and preview in German", async () => {
    await show(MoodPage, { room: "office" });
    expect(text()).toContain("Später hinzugefügte Lichter einbeziehen");
    await act(async () =>
      (labelled("Stimmungsgalerie") as HTMLButtonElement).click(),
    );
    const gallery = document.querySelector(
      'section[aria-label="Stimmungsgalerie"]',
    );
    // The gallery's name and Use mood are in its top bar, over it.
    const shown = container.textContent ?? "";
    expect(shown).toContain("Stimmungsgalerie");
    expect(shown).toContain("Stimmung verwenden");
    expect(shown).toContain("Entspannung");
    expect(shown).toContain("Ruhiger Hafen");
    expect(
      gallery?.querySelector('[aria-label="40 Stimmungen durchsuchen"]'),
    ).not.toBe(null);
    expect(
      gallery
        ?.querySelector('[aria-label="Stimmungsvorschau"]')
        ?.getAttribute("role"),
    ).toBe("switch");
  });

  it("word a smart mood's editor", async () => {
    await show(MoodPage, { room: "office", id: "harbour" });

    expect(container.querySelector("h1")?.textContent).toBe("Ruhiger Hafen");
    expect(text()).toContain("Helligkeit der Stimmung53 %");
    expect(text()).toContain("Stimmungsvorschau");
    expect(labelled("Stimmungsvorschau")?.getAttribute("role")).toBe("switch");
    expect(text()).toContain("Stimmung löschen");
  });

  it("word a scheduled mood's editor", async () => {
    await show(ScheduledMoodPage, { room: "office", id: "morning" });

    expect(container.querySelector("h1")?.textContent).toBe(
      "Geplante Stimmung",
    );
    expect(text()).toContain("StimmungRuhiger Hafen");
    expect(text()).toContain("WannJeden Tag");
    expect(text()).toContain("2 Stunden 30 Minuten");
    expect(text()).toContain(
      "Um 06:30 startet Ruhiger Hafen, wenn eines der Lichter des Raums an ist. Bis 09:00 bringt das Einschalten der Lichter des Raums Ruhiger Hafen.",
    );
    expect(text()).toContain("Aus dem Zeitplan entfernen");
  });

  it("word what a remote's presses do", async () => {
    await render(<PressesPage device={remote} />);

    expect(text()).toContain(
      "Einmal drückenDie Lichter in Office ein- oder ausschalten",
    );
    expect(text()).toContain(
      "Gedrückt haltenDie Lichter in Office beim Halten heller oder dunkler machen",
    );
    expect(text()).toContain(
      "Tastendrücke, die du nicht festgelegt hast, schalten die Lichter in Office ein oder aus, und Halten macht sie heller oder dunkler.",
    );
    expect(text()).toContain("Druck finden");
  });
});
