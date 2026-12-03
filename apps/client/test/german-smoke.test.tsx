// @vitest-environment jsdom
import { useLanguage } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  container,
  homeData,
  openFromOverview,
  pageTitle,
  refresh,
  remountHome,
} from "./home-shell-harness";
import { germanProblems, screensInGerman, watchErrors } from "./german-smoke";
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
    sensor("climate", "office", 21, 48),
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
    ].filter((button) => !button.closest("ul[aria-label='Pinned apps']"));
  const titles = [
    "Lights",
    "Switches",
    "Environment",
    "Presence",
    "Security",
    "Media",
    "Buttons",
    ...places.rooms.map(({ name }) => name),
    "No room",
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
  await shownInGerman();
  const areas = () =>
    [
      ...container.querySelectorAll<HTMLButtonElement>(
        'main nav[aria-label="Einstellungen"] button',
      ),
    ].map((button) => button.textContent ?? "");
  await openFromOverview("Settings");
  expect(germanProblems(container)).toEqual([]);
  const names = areas();
  expect(names.length).toBeGreaterThan(5);
  for (const [index, name] of names.entries()) {
    await openFromOverview("Settings");
    const watch = watchErrors();
    try {
      await act(async () => {
        container
          .querySelectorAll<HTMLButtonElement>(
            'main nav[aria-label="Einstellungen"] button',
          )
          [index]!.click();
        await new Promise((resolve) => setTimeout(resolve, 10));
      });
      expect(germanProblems(container), name).toEqual([]);
    } finally {
      watch.stop();
    }
    expect(watch.errors, name).toEqual([]);
  }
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
