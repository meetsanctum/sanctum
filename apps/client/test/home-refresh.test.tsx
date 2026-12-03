// @vitest-environment jsdom
import { useLanguage } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { setCredential } from "../src/core-fetch";
import { setCoreBaseUrl } from "../src/core-url";
import { followEffects } from "../src/effects";
import { followLanguage } from "../src/language";
import { host, weather } from "./home-shell-fixtures";
import {
  container,
  homeData,
  mockCoreJson,
  pushLiveState,
  refresh,
  remountHome,
} from "./home-shell-harness";
import { light } from "./settings-devices-fixtures";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const requests = (path: string) =>
  mockCoreJson.mock.calls.filter(([called]) => called === path).length;

it("follows the language the core says once connected, reading everything again when it changes", async () => {
  function Selection() {
    return <output data-language={useLanguage()} />;
  }
  let receive!: (data: object) => void;
  vi.stubGlobal(
    "WebSocket",
    class {
      onmessage?: (event: MessageEvent) => void;
      constructor() {
        receive = (data) =>
          this.onmessage?.(
            new MessageEvent("message", { data: JSON.stringify(data) }),
          );
      }
      send() {}
      close() {}
    },
  );
  vi.spyOn(window.navigator, "languages", "get").mockReturnValue(["en-US"]);
  setCredential(host);
  setCoreBaseUrl(host.url);
  const html = document.documentElement;
  const originalLang = html.lang;
  html.lang = "en";
  const stop = followLanguage(window, true);
  const selected = () =>
    container
      .querySelector("output[data-language]")
      ?.getAttribute("data-language");
  const cardOnHome = () =>
    container.querySelector("main article[aria-labelledby]");
  homeData.devices = [light("lamp", "Lamp")];
  homeData.installed = [
    {
      ...weather,
      provides: {
        ...weather.provides,
        widgets: [
          {
            id: "weather.card",
            title: "Weather",
            size: { columns: 4, rows: 4 },
          },
        ],
      },
    },
  ];
  const serveCard = (text: string) => {
    homeData.entities = [
      {
        app: weather.id,
        key: "home",
        type: "weather.card",
        name: "Weather",
        state: { blocks: [{ kind: "note", text }] },
        updatedAt: "2026-11-03T09:00:00.000Z",
      },
    ];
  };
  serveCard("Rain soon.");
  try {
    const live =
      await vi.importActual<typeof import("../src/live")>("../src/live");
    const { connectLive } = await import("../src/live");
    vi.mocked(connectLive).mockImplementationOnce(live.connectLive);
    await remountHome(<Selection />);
    await act(async () => receive({ type: "ready" }));
    await act(async () => receive({ type: "language", language: "en" }));
    const card = cardOnHome();
    expect(card?.textContent).toContain("Rain soon.");

    serveCard("Bald Regen.");
    await act(async () => receive({ type: "language", language: "de" }));
    expect(selected()).toBe("de");
    expect(html.lang).toBe("en");
    expect(cardOnHome()).toBe(card);
    expect(card?.textContent).toContain("Bald Regen.");

    // The same language again reads nothing.
    mockCoreJson.mockClear();
    await act(async () => receive({ type: "language", language: "de" }));
    expect(requests("/api/apps")).toBe(0);

    serveCard("Rain soon.");
    await act(async () => receive({ type: "language", language: "en" }));
    expect(selected()).toBe("en");
    expect(requests("/api/apps")).toBe(1);
    expect(requests("/api/places")).toBe(1);
  } finally {
    stop();
    html.lang = originalLang;
    setCoreBaseUrl(null);
    setCredential(null);
  }
});

function visibility() {
  const state = vi.spyOn(document, "visibilityState", "get");
  return async (next: DocumentVisibilityState) => {
    state.mockReturnValue(next);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };
}

it.each(["focus", "visibility"] as const)(
  "refreshes once when %s is the first event on return",
  async (first) => {
    const show = visibility();
    await show("hidden");
    mockCoreJson.mockClear();
    vi.spyOn(performance, "now").mockReturnValue(200);

    if (first === "focus") {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      await refresh();
      await show("visible");
    } else {
      await show("visible");
      await refresh();
    }
    expect(requests("/api/auth/me")).toBe(1);
    expect(requests("/api/apps")).toBe(1);
    expect(requests("/api/devices")).toBe(1);

    await refresh();
    expect(requests("/api/auth/me")).toBe(2);
  },
);

it("checks the token while hidden if the live connection is down", async () => {
  vi.useFakeTimers();
  await remountHome();
  const show = visibility();
  await act(async () => pushLiveState("live"));
  await show("hidden");
  mockCoreJson.mockClear();

  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(requests("/api/auth/me")).toBe(0);

  await act(async () => pushLiveState("offline"));
  await act(async () => vi.advanceTimersByTimeAsync(30_000));
  expect(requests("/api/auth/me")).toBe(1);
  expect(requests("/api/apps")).toBe(0);
  expect(requests("/api/devices")).toBe(0);
});

it("applies drawing choices from a live notice, reading only Me", async () => {
  let receive!: (data: object) => void;
  vi.stubGlobal(
    "WebSocket",
    class {
      onmessage?: (event: MessageEvent) => void;
      constructor() {
        receive = (data) =>
          this.onmessage?.(
            new MessageEvent("message", { data: JSON.stringify(data) }),
          );
      }
      close() {}
    },
  );
  setCredential(host);
  setCoreBaseUrl(host.url);
  const stopEffects = followEffects();
  try {
    const live =
      await vi.importActual<typeof import("../src/live")>("../src/live");
    const { connectLive } = await import("../src/live");
    vi.mocked(connectLive).mockImplementationOnce(live.connectLive);
    const original = mockCoreJson.getMockImplementation()!;
    let me = {
      client: {
        id: host.clientId,
        reduceEffects: false,
        reduceMotion: false,
      },
      person: null,
    };
    mockCoreJson.mockImplementation((path, init) =>
      path === "/api/auth/me" ? Promise.resolve(me) : original(path, init),
    );
    await remountHome();
    expect(document.documentElement.dataset.motion).toBeUndefined();
    mockCoreJson.mockClear();

    me = {
      ...me,
      client: { ...me.client, reduceMotion: true },
    };
    await act(async () => receive({ type: "client" }));

    expect(mockCoreJson.mock.calls.map(([path]) => path)).toEqual([
      "/api/auth/me",
    ]);
    expect(document.documentElement.dataset.motion).toBe("reduced");
  } finally {
    stopEffects();
    delete document.documentElement.dataset.motion;
    delete document.documentElement.dataset.effects;
    setCoreBaseUrl(null);
    setCredential(null);
  }
});
