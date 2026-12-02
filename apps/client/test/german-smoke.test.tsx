// @vitest-environment jsdom
import { useLanguage } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  container,
  homeData,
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

// Every page in German once: each renders without an error, and nothing
// on it comes out empty or as a value's leftovers. As screens get their
// German, their pages join here.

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

it("shows Home in German", async () => {
  const watch = watchErrors();
  try {
    await shownInGerman();
    expect(germanProblems(container)).toEqual([]);
  } finally {
    watch.stop();
  }
  expect(watch.errors).toEqual([]);
});

it("shows every page the sidebar opens in German", async () => {
  await shownInGerman();
  // The sidebar's dashboards, categories and rooms, apps' pins aside.
  const items = () =>
    [
      ...container.querySelectorAll<HTMLButtonElement>("aside nav button"),
    ].filter((button) => !button.closest("ul[aria-label='Pinned apps']"));
  const count = items().length;
  expect(count).toBeGreaterThan(8);
  for (let at = 0; at < count; at++) {
    const watch = watchErrors();
    let label = "";
    try {
      const item = items()[at]!;
      label = item.getAttribute("aria-label") ?? item.textContent ?? "";
      await act(async () => item.click());
      expect(pageTitle(), label).toBeTruthy();
      expect(germanProblems(container), label).toEqual([]);
    } finally {
      watch.stop();
    }
    expect(watch.errors, label).toEqual([]);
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
