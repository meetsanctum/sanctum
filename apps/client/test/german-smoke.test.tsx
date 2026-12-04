// @vitest-environment jsdom
import type { DeviceStatistics } from "@meetsanctum/app-sdk";
import type { PersonInfo } from "@meetsanctum/auth-protocol";
import { useLanguage } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  container,
  homeData,
  mockCoreJson,
  openFromOverview,
  pageTitle,
  pushLive,
  refresh,
  remountHome,
  showAppView,
} from "./home-shell-harness";
import { germanProblems, screensInGerman, watchErrors } from "./german-smoke";
import { entry } from "./activity-fixtures";
import { lights, manual, time, workflow } from "./automations-fixtures";
import { moods } from "./home-shell-fixtures";
import {
  contactSensor,
  light,
  mediaPlayer,
  motionSensor,
  places,
  plug,
  sensor,
} from "./place-pages-fixtures";
import { remote } from "./settings-devices-fixtures";

// With German selected, Home, the sidebar destinations and Settings' areas
// render without errors, blank labels or stray values such as undefined.

let stop = () => {};
beforeEach(async () => {
  // Charts measure their width, which jsdom can't.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  stop = await screensInGerman();
});
afterEach(() => stop());

// Says which language the screens are in, so a test knows it is German.
const Probe = () => <i data-language={useLanguage()} hidden />;

async function shownInGerman() {
  homeData.rooms = places.rooms;
  homeData.devices = [
    light("lamp", "Lamp", "office", true),
    { ...plug, roomId: "office" },
    {
      ...sensor("climate", "office", 21, 48),
      lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    },
    motionSensor("hall", "hall", { motion: true, minutesAgo: 2 }),
    contactSensor("front", "Front door", "hall", false),
    mediaPlayer("tv", "TV", "office", null),
    { ...remote, roomId: "office" },
    light("loose", "Loose", null, false),
  ];
  await remountHome(<Probe />);
  await refresh();
  expect(container.querySelector("[data-language]")).toHaveProperty(
    "dataset.language",
    "de",
  );
}

it("renders Home with German selected", async () => {
  const watch = watchErrors();
  try {
    await shownInGerman();
    expect(germanProblems(container)).toEqual([]);
  } finally {
    watch.stop();
  }
  expect(watch.errors).toEqual([]);
});

it("opens each sidebar destination with German selected", async () => {
  await shownInGerman();
  // The sidebar's dashboards, categories and rooms, apps' pins aside.
  const items = () =>
    [
      ...container.querySelectorAll<HTMLButtonElement>("aside nav button"),
    ].filter((button) => !button.closest("ul[aria-label='Angeheftete Apps']"));
  const titles = [
    "Licht",
    "Schalter",
    "Umgebung",
    "Anwesenheit",
    "Sicherheit",
    "Medien",
    "Taster",
    ...places.rooms.map(({ name }) => name),
    "Kein Raum",
    "Home",
  ];
  expect(items()).toHaveLength(titles.length);
  for (const title of titles) {
    const item = items().find(
      (button) =>
        button.textContent === title ||
        button.getAttribute("aria-label")?.startsWith(`${title}, `),
    );
    expect(item, title).toBeDefined();
    const watch = watchErrors();
    try {
      await act(async () => item!.click());
      expect(pageTitle()).toBe(title);
      expect(germanProblems(container), title).toEqual([]);
    } finally {
      watch.stop();
    }
    expect(watch.errors, title).toEqual([]);
  }
});

it("opens each of Settings' areas with German selected", async () => {
  await import("../src/settings");
  const person: PersonInfo = {
    id: "maya",
    name: "Maya Keller",
    avatar: null,
    colour: "#b9defc",
    language: null,
  };
  const request = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/people") return [person];
    if (path === "/api/auth/logins")
      return [{ personId: person.id, username: "maya" }];
    if (path === "/api/auth/invites") return [];
    if (path.startsWith("/api/activity?"))
      return {
        entries: [entry({ at: new Date().toISOString() })],
        more: false,
      };
    return request(path, init);
  });
  await shownInGerman();
  const areas = [
    { row: "Haushalt", heading: "Haushalt", lang: "de" },
    { row: "Personen", heading: "Personen", lang: "de" },
    { row: "Räume und Etagen", heading: "Räume und Etagen", lang: "de" },
    { row: "Geräte", heading: "Geräte", lang: "de" },
    { row: "Wartung", heading: "Wartung", lang: "de" },
    { row: "Aktivität", heading: "Aktivität", lang: "de" },
    { row: "Apps", heading: "Apps", lang: "de" },
    { row: "KI-Agenten", heading: "KI-Agenten", lang: "de" },
    { row: "KI-Modelle", heading: "KI-Modelle", lang: "de" },
    { row: "Verknüpfte Geräte", heading: "Verknüpfte Geräte", lang: "de" },
    { row: "System", heading: "System", lang: "de" },
  ];
  for (const { row, heading, lang } of areas) {
    await openFromOverview("Einstellungen");
    expect(pageTitle()).toBe("Einstellungen");
    expect(container.querySelector(".top-bar h1")?.getAttribute("lang")).toBe(
      "de",
    );
    expect(germanProblems(container)).toEqual([]);
    const rows = [
      ...container.querySelectorAll<HTMLButtonElement>(
        'main nav[aria-label="Einstellungen"] button',
      ),
    ];
    const button = rows.find((each) => each.textContent?.startsWith(row));
    expect(button, row).toBeDefined();
    const watch = watchErrors();
    try {
      await act(async () => button!.click());
      await vi.waitFor(() => expect(pageTitle()).toBe(heading));
      if (lang)
        expect(
          container.querySelector(".top-bar h1")?.getAttribute("lang"),
        ).toBe(lang);
      if (row === "Personen") {
        await vi.waitFor(() => {
          const personRow = container.querySelector(
            'button[aria-label="Maya Keller: Meldet sich an"]',
          );
          expect(personRow?.textContent).toContain("Meldet sich an");
        });
      }
      if (row === "Aktivität") {
        await vi.waitFor(() => {
          const main = container.querySelector("main");
          expect(main?.textContent).toContain(
            "Lamp: Eingeschaltet mit 80\u00a0%",
          );
          expect(
            [...(main?.querySelectorAll("h2, h3") ?? [])].map(
              (heading) => heading.textContent,
            ),
          ).toContain("Heute");
        });
      }
      expect(germanProblems(container), row).toEqual([]);
    } finally {
      watch.stop();
    }
    expect(watch.errors, row).toEqual([]);
  }
});

it("names an app's Settings view in German for screen readers", async () => {
  await import("../src/settings");
  await shownInGerman();
  await openFromOverview("Moods");
  await showAppView("Einstellungen");

  const heading = container.querySelector(".top-bar h1");
  expect(heading?.textContent).toBe("Einstellungen für Moods");
  expect(heading?.getAttribute("lang")).toBe("de");
  expect(heading?.classList.contains("sr-only")).toBe(true);
});

it("shows the sensor's update age and recorded history in German", async () => {
  await shownInGerman();
  const request = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    const [route, search] = path.split("?");
    if (route !== "/api/history/statistics") return request(path, init);
    const query = new URLSearchParams(search);
    const period = query.get("period") === "5m" ? "5m" : "hour";
    const seconds = period === "5m" ? 300 : 3600;
    const to = query.get("to")!;
    const end = Math.floor(Date.parse(to) / (seconds * 1000)) * seconds * 1000;
    const capability = query.get("capability")!;
    const [min, max] = capability === "temperature" ? [19.5, 21.5] : [45, 52];
    return {
      device: query.get("device")!,
      capability,
      kind: "sensor",
      period,
      from: query.get("from")!,
      to,
      kept: true,
      fields: {
        value: [
          {
            start: new Date(end - seconds * 1000).toISOString(),
            mean: (min + max) / 2,
            min,
            max,
            seconds,
          },
        ],
      },
    } satisfies DeviceStatistics;
  });
  const category = [...container.querySelectorAll("aside nav button")].find(
    (button) =>
      button.textContent === "Umgebung" ||
      button.getAttribute("aria-label")?.startsWith("Umgebung, "),
  ) as HTMLButtonElement;
  await act(async () => category.click());
  const tile = container.querySelector<HTMLButtonElement>(
    'main button[aria-label^="climate sensor,"]',
  )!;
  await act(async () => tile.click());
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toMatch(/Vor \d+ Minuten aktualisiert/);
  const subtitle = [...(dialog?.querySelectorAll("header span") ?? [])].find(
    (span) => /aktualisiert/.test(span.textContent ?? ""),
  );
  expect(subtitle?.getAttribute("lang")).toBe("de");
  expect(dialog?.textContent).toContain("Zu Home hinzufügen");
  expect(dialog?.textContent).toContain("19,5–21,5° in den letzten 24 Stunden");
  expect(dialog?.textContent).toContain(
    "45–52\u00a0% in den letzten 24 Stunden",
  );
  const weekHeadings = [...(dialog?.querySelectorAll("h3") ?? [])].filter(
    (heading) => heading.textContent === "Letzte 7 Tage",
  );
  expect(weekHeadings).toHaveLength(2);
});

it("marks the German device tabs with their language and shows Activity", async () => {
  const request = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) =>
    path === "/api/activity?limit=8&device=tv"
      ? {
          entries: [
            entry({
              subject: { type: "device", id: "tv", name: "TV", gone: false },
            }),
          ],
          more: false,
        }
      : request(path, init),
  );
  await shownInGerman();
  const category = [
    ...container.querySelectorAll<HTMLButtonElement>("aside nav button"),
  ].find(
    (button) =>
      button.textContent === "Medien" ||
      button.getAttribute("aria-label")?.startsWith("Medien, "),
  )!;
  await act(async () => category.click());
  // A player with nothing playing is named alone.
  const tile = container.querySelector<HTMLButtonElement>(
    'main button[aria-label="TV"]',
  )!;
  await act(async () => tile.click());
  for (const name of ["Wiedergabe", "Verlauf", "Aktivität"]) {
    const tab = container.querySelector(`[role="tab"][aria-label="${name}"]`);
    expect(tab?.getAttribute("lang"), name).toBe("de");
  }
  const activity = container.querySelector<HTMLButtonElement>(
    '[role="tab"][aria-label="Aktivität"]',
  )!;
  await act(async () => activity.click());
  const dialog = container.querySelector('[role="dialog"]');
  expect(dialog?.textContent).toContain("Letzte Änderung");
  expect(dialog?.textContent).toContain("Alex hat es um 21:52 eingeschaltet");
});

it("names Home's status region and app update progress in German", async () => {
  await shownInGerman();
  await act(async () =>
    pushLive({
      type: "apps.updating",
      progress: { apps: ["sanctum.moods", "sanctum.example"], done: 0 },
    }),
  );
  const status = container.querySelector(
    'section[aria-label="Status des Zuhauses"]',
  );
  expect(status?.getAttribute("lang")).toBe("de");
  const tile = status?.querySelector(
    'button[aria-label="Apps, Aktualisierung 1 von 2"]',
  );
  expect(tile?.textContent).toContain("Aktualisierung 1 von 2");
});

it("opens Apps and an app's settings in German", async () => {
  await import("../src/settings");
  homeData.manifests.set(moods.id, {
    driver: null,
    actions: [],
    runtime: { memory: 128, data: 256 },
    provides: {
      ...moods.provides,
      triggers: [],
      conditions: [],
      steps: [],
      roomSections: [
        {
          id: "moods.room",
          title: "Moods",
          entityType: "mood",
          kind: "tiles",
          preview: [
            { icon: "sparkles", name: "Aurora", active: true },
            { icon: "moon", name: "Night", active: false },
          ],
        },
      ],
    },
  });
  await shownInGerman();
  const watch = watchErrors();
  try {
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('aside button[aria-label="Apps"]')!
        .click();
    });
    const search = container.querySelector<HTMLInputElement>("main input")!;
    expect(search.placeholder).toBe("Apps durchsuchen");
    const searchFor = (name: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(search, name);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    for (const name of ["Einstellungen", "Automationen"]) {
      await searchFor(name);
      expect(
        [...container.querySelectorAll("main li button")].map(
          (button) => button.textContent,
        ),
      ).toEqual([name]);
    }
    await searchFor("");
    expect(germanProblems(container)).toEqual([]);

    await openFromOverview("Moods");
    await showAppView("Einstellungen");
    const page = container.querySelector("main")?.textContent;
    expect(page).toContain("Moods ausschalten");
    expect(page).toContain("Moods entfernen");
    expect(
      [...container.querySelectorAll("main span[lang=de] > span")].some(
        (span) => span.textContent === "Läuft",
      ),
    ).toBe(true);
    expect(
      container
        .querySelector('main [role="img"].home-slice')
        ?.getAttribute("aria-label"),
    ).toBe(
      "Vorschau der Kacheln von Moods in der Zeile eines Raums: Aurora, eingeschaltet und Night",
    );
    expect(germanProblems(container)).toEqual([]);
  } finally {
    watch.stop();
  }
  expect(watch.errors).toEqual([]);
});

it("shows German automation groups, trigger cards and chooser options", async () => {
  await import("../src/automations/page");
  const zeit = { ...moods, id: "sanctum.example", name: "Zeit" };
  homeData.installed.push(zeit);
  const appTrigger = {
    ...manual,
    app: zeit.id,
    id: "example.starts",
    title: "Zeit meldet sich",
    group: null,
  };
  const scheduled = workflow({
    id: "friday",
    name: "Freitagmorgen",
    graph: {
      version: 1,
      nodes: [
        {
          id: "t",
          kind: "trigger",
          piece: "time",
          config: { time: "07:00", days: ["fri"] },
        },
      ],
      edges: [],
    },
  });
  const fromApp = workflow({
    id: "from-app",
    name: "Vom Beispiel ausgelöst",
    graph: {
      version: 1,
      nodes: [
        {
          id: "t",
          kind: "trigger",
          app: zeit.id,
          piece: appTrigger.id,
          config: {},
        },
      ],
      edges: [],
    },
  });
  const germanPieces = [
    {
      ...manual,
      title: "Von Hand starten",
      sentence: "Von Hand",
      card: { name: "Von Hand", specifics: null },
    },
    { ...time, title: "Zu einer Uhrzeit", sentence: "Um {time} {days}" },
    {
      ...lights,
      title: "Licht schalten",
      sentence: "Licht in {place}: {to}",
      presets: [
        {
          title: "Licht einschalten",
          sentence: "Licht in {place} einschalten",
          config: { to: "on" },
        },
      ],
    },
    appTrigger,
  ];
  const request = mockCoreJson.getMockImplementation()!;
  mockCoreJson.mockImplementation(async (path, init) => {
    if (path === "/api/workflows") return [scheduled, fromApp];
    if (path === "/api/workflows/pieces") return germanPieces;
    if (path === "/api/people") return [];
    return request(path, init);
  });
  await shownInGerman();
  const watch = watchErrors();
  try {
    await openFromOverview("Automationen");
    await vi.waitFor(() => expect(pageTitle()).toBe("Automationen"));
    const button = [
      ...container.querySelectorAll<HTMLButtonElement>("button"),
    ].find((each) => each.textContent === "Neue Automation");
    expect(button).toBeDefined();
    await vi.waitFor(() => expect(container.textContent).toContain("Freitags"));
    const timeGroups = [...container.querySelectorAll("h2")].filter(
      (heading) => heading.textContent === "Zeit",
    );
    expect(timeGroups).toHaveLength(2);
    expect(timeGroups[0]?.closest("section")?.textContent).toContain(
      "Freitags",
    );
    expect(timeGroups[1]?.closest("section")?.textContent).toContain(
      fromApp.name,
    );
    expect(germanProblems(container)).toEqual([]);
    await act(async () => button!.click());
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain("Auslöser hinzufügen"),
    );
    expect(document.body.textContent).toContain("Wenn");
    expect(document.body.textContent).toContain("Dann");
    expect(germanProblems(container)).toEqual([]);

    const press = async (label: string) => {
      const button = [
        ...document.querySelectorAll<HTMLButtonElement>("button"),
      ].find((each) => each.textContent === label);
      expect(button, label).toBeDefined();
      await act(async () => button!.click());
    };
    await press("Auslöser hinzufügen");
    const chooser = document.querySelector('[role="dialog"]')!;
    const byHand = chooser.querySelector('section[aria-label="Von Hand"]');
    expect(byHand?.querySelector("h3")?.textContent).toBe("Von Hand");
    expect(byHand?.textContent).toContain("Von Hand starten");
    const timeOptions = [
      ...chooser.querySelectorAll('section[aria-label="Zeit"]'),
    ];
    expect(timeOptions).toHaveLength(2);
    expect(timeOptions[0]?.textContent).toContain("Zu einer Uhrzeit");
    expect(timeOptions[1]?.textContent).toContain("Zeit meldet sich");
  } finally {
    watch.stop();
  }
  expect(watch.errors).toEqual([]);
});

it("finds words left empty and values' leftovers", () => {
  const page = document.createElement("main");
  page.innerHTML = [
    "<h1>Licht</h1>",
    "<h2> </h2>",
    '<button aria-label="Schließen"><svg></svg></button>',
    "<button></button>",
    '<input placeholder="">',
    '<button aria-label="Helligkeit auf null setzen">Helligkeit auf null</button>',
    "<p>3 undefined</p>",
    '<span title="NaN %">Feuchtigkeit</span>',
  ].join("");
  expect(germanProblems(page)).toEqual([
    "no words: <h2> </h2>",
    "no words: <button></button>",
    'placeholder “”: <input placeholder="">',
    'title “NaN %”: <span title="NaN %">Feuchtigkeit</span>',
    "text “3 undefined”: <p>3 undefined</p>",
  ]);
});
