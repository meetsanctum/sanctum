// @vitest-environment jsdom
import type {
  NotificationBarItem,
  NotificationBarPlaying,
} from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import {
  container,
  homeData,
  mockCoreJson,
  pageTitle,
  publishCoreStatus,
  pushLive,
  refresh,
} from "./home-shell-harness";
import { mediaPlayer, plug } from "./place-pages-fixtures";
import { barPageOf, showsPlayback } from "../src/notification-bar-items";

// The notification bar: something playing shows on Home and its rooms'
// pages as one tab, named by its room or by a count, and pressing it
// opens the player's page.

const playing = (
  rooms: string[],
  players: string[],
  isPlaying = true,
): NotificationBarPlaying => ({
  kind: "playing",
  id: `group:sanctum.example:${players.join("+")}`,
  rooms,
  players: players.map((device) => ({ device, capability: "player" })),
  playing: isPlaying,
});

const tab = () =>
  container.querySelector<HTMLButtonElement>(".notification-bar-tab");
const screen = () => container.querySelector(".home-screen");
const dialog = () => container.querySelector('[role="dialog"]');
const announce = () => container.querySelector(".home-screen > [aria-live]");

const pushItems = (items: NotificationBarItem[]) =>
  act(async () => pushLive({ type: "notificationBar", items }));

function stubArtwork() {
  const response = () => new Response(new Blob(["picture"]));
  const fetch = vi.fn(async (_url: URL) => response());
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL() {
        return "blob:cover";
      }
      static override revokeObjectURL() {}
    },
  );
  return { fetch, response };
}

function playersIn(rooms: Record<string, string>) {
  homeData.rooms = Object.entries(rooms).map(([id, name]) => ({
    id,
    name,
    floorId: null,
  }));
}

describe("the notification bar", () => {
  it("shows what plays and its room on Home, and opens its player", async () => {
    playersIn({ kitchen: "Kitchen" });
    const player = mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
      activity: "playing",
      media: { title: "Midnight City" },
    });
    homeData.devices = [
      {
        ...player,
        capabilities: [...plug.capabilities, ...player.capabilities],
      },
    ];
    homeData.bar = [playing(["kitchen"], ["pod"])];
    await refresh();

    expect(tab()?.textContent).toBe("Midnight CityKitchen");
    expect(tab()?.getAttribute("aria-label")).toBe(
      "Midnight City, Kitchen, Playing",
    );
    expect(tab()?.querySelector(".playing-bars")).not.toBeNull();
    expect(screen()?.hasAttribute("data-bar")).toBe(true);

    await act(async () => tab()!.click());
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Kitchen Speaker");
    expect(
      dialog()
        ?.querySelector('[role="tab"][aria-selected="true"]')
        ?.getAttribute("aria-label"),
    ).toBe("Playing");
  });

  it("shows grouped playback and opens the player in the room on screen", async () => {
    playersIn({ kitchen: "Kitchen", office: "Office" });
    homeData.devices = [
      mediaPlayer("a", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "Midnight City" },
      }),
      mediaPlayer("b", "Office Speaker", "office", {
        activity: "playing",
        app: { id: "music", name: "Music" },
      }),
    ];
    homeData.bar = [playing(["kitchen", "office"], ["a", "b"])];
    await refresh();

    expect(tab()?.textContent).toBe("Midnight City2 rooms");
    const office = [
      ...container.querySelectorAll<HTMLButtonElement>("aside nav button"),
    ].find((button) => button.textContent === "Office");
    await act(async () => office!.click());
    expect(pageTitle()).toBe("Office");
    await act(async () => tab()!.click());
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Office Speaker");
  });

  it("drops the bars while paused, as a screen reader hears", async () => {
    playersIn({ kitchen: "Kitchen" });
    homeData.devices = [
      mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
        activity: "paused",
        app: { id: "music", name: "Music" },
      }),
    ];
    homeData.bar = [playing(["kitchen"], ["pod"], false)];
    await refresh();

    expect(tab()?.getAttribute("aria-label")).toBe("Music, Kitchen, Paused");
    expect(tab()?.querySelector(".playing-bars")).toBeNull();
  });

  it("follows the live list, and sinks when nothing is left", async () => {
    playersIn({ kitchen: "Kitchen" });
    const player = mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
      activity: "playing",
      media: { title: "Midnight City" },
    });
    const item = playing(["kitchen"], ["pod"]);
    homeData.devices = [player];
    await refresh();
    expect(tab()).toBeNull();
    expect(screen()?.hasAttribute("data-bar")).toBe(false);

    await pushItems([item]);
    expect(tab()?.textContent).toBe("Midnight CityKitchen");
    expect(announce()?.textContent).toBe("Midnight City, Kitchen, Playing");
    const focusedTab = tab()!;
    focusedTab.focus();
    expect(document.activeElement).toBe(focusedTab);

    await pushItems([]);
    expect(tab()?.hasAttribute("data-leaving")).toBe(true);
    expect(tab()?.getAttribute("aria-disabled")).toBe("true");
    expect(tab()?.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(focusedTab);
    expect(screen()?.hasAttribute("data-bar")).toBe(false);
    expect(announce()?.textContent).toBe("");
    await act(async () => tab()!.click());
    expect(dialog()).toBeNull();

    const next = mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
      activity: "playing",
      media: { title: "New track" },
    });
    await act(async () =>
      pushLive({ type: "device", id: next.id, device: next }),
    );
    await pushItems([item]);
    expect(announce()?.textContent).toBe("New track, Kitchen, Playing");
  });

  it("enables playback only when the exact media tile is available", async () => {
    await pushItems([playing(["kitchen"], ["pod"])]);
    expect(tab()?.getAttribute("aria-disabled")).toBe("true");

    const switchOnly = { ...plug, id: "pod", roomId: "kitchen" };
    await act(async () =>
      pushLive({ type: "device", id: "pod", device: switchOnly }),
    );
    expect(tab()?.getAttribute("aria-disabled")).toBe("true");
    await act(async () => tab()!.click());
    expect(dialog()).toBeNull();

    const player = mediaPlayer("pod", "Kitchen Speaker", "kitchen", null);
    await act(async () =>
      pushLive({ type: "device", id: "pod", device: player }),
    );
    expect(tab()?.hasAttribute("aria-disabled")).toBe(false);
    expect(tab()?.tabIndex).toBe(0);
  });

  it("announces playback that starts under the veil once it lifts", async () => {
    homeData.devices = [
      mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "Midnight City" },
      }),
    ];
    await refresh();
    const liveRegion = announce()!;
    await act(async () => publishCoreStatus({ state: "offline" }));

    homeData.bar = [playing(["kitchen"], ["pod"])];
    await pushItems(homeData.bar);
    expect(tab()?.closest("[inert]")).not.toBeNull();
    expect(liveRegion.closest("[inert]")).toBeNull();
    expect(liveRegion.textContent).toBe("");

    await act(async () =>
      publishCoreStatus({ state: "online", version: "dev" }),
    );
    expect(tab()?.closest("[inert]")).toBeNull();
    expect(announce()).toBe(liveRegion);
    expect(liveRegion.textContent).toBe("Midnight City, Kitchen, Playing");

    await act(async () => publishCoreStatus({ state: "offline" }));
    expect(liveRegion.textContent).toBe("");
    await act(async () =>
      publishCoreStatus({ state: "online", version: "dev" }),
    );
    expect(liveRegion.textContent).toBe("");
  });

  it("keeps the live list when an older read finishes", async () => {
    playersIn({ kitchen: "Kitchen", office: "Office" });
    homeData.devices = [
      mediaPlayer("a", "Kitchen Speaker", "kitchen", null),
      mediaPlayer("b", "Office Speaker", "office", null),
    ];
    let finishRead!: (snapshot: { items: NotificationBarItem[] }) => void;
    const pending = new Promise<{ items: NotificationBarItem[] }>((resolve) => {
      finishRead = resolve;
    });
    const read = mockCoreJson.getMockImplementation()!;
    mockCoreJson.mockImplementation((path, init) =>
      path === "/api/notification-bar" ? pending : read(path, init),
    );
    mockCoreJson.mockClear();
    await refresh();
    expect(mockCoreJson).toHaveBeenCalledWith("/api/notification-bar");
    expect(tab()).toBeNull();

    await pushItems([playing(["office"], ["b"])]);
    expect(tab()?.textContent).toContain("Office");
    await act(async () => finishRead({ items: [playing(["kitchen"], ["a"])] }));
    expect(tab()?.textContent).toContain("Office");
  });

  it("shows the first stream and advances when it leaves", async () => {
    playersIn({ kitchen: "Kitchen", office: "Office" });
    homeData.devices = [
      mediaPlayer("a", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "First track" },
      }),
      mediaPlayer("b", "Office Speaker", "office", {
        activity: "playing",
        media: { title: "Second track" },
      }),
    ];
    const second = playing(["office"], ["b"]);
    homeData.bar = [playing(["kitchen"], ["a"]), second];
    await refresh();
    expect(tab()?.textContent).toBe("First trackKitchen");

    await pushItems([second]);
    expect(tab()?.textContent).toBe("Second trackOffice");
  });

  it("shows the track's artwork and falls back when the image fails", async () => {
    stubArtwork();
    homeData.devices = [
      mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "Midnight City", artwork: "a".repeat(64) },
      }),
    ];
    homeData.bar = [playing(["kitchen"], ["pod"])];
    await refresh();

    const image = tab()?.querySelector("img");
    expect(image?.getAttribute("src")).toBe("blob:cover");
    await act(async () => image!.dispatchEvent(new Event("error")));
    expect(tab()?.querySelector("img")).toBeNull();
    expect(
      tab()?.querySelector<HTMLElement>("span[style]")?.style.background,
    ).toContain("gradient");
  });

  it("drops the glass as the tab leaves over an app page", async () => {
    homeData.devices = [mediaPlayer("pod", "Kitchen Speaker", "kitchen", null)];
    homeData.bar = [playing(["kitchen"], ["pod"])];
    await refresh();
    expect(tab()?.hasAttribute("data-glass")).toBe(true);

    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('aside button[aria-label="Apps"]')!
        .click(),
    );
    expect(tab()?.hasAttribute("data-leaving")).toBe(true);
    expect(tab()?.hasAttribute("data-glass")).toBe(false);
  });
});

describe("which pages show an item", () => {
  const kitchen = playing(["kitchen"], ["pod"]);
  const nowhere = playing([], ["box"]);
  const room = (id: string) =>
    barPageOf({ app: "places", page: "room", params: { id } });
  const category = (id: string) =>
    barPageOf({ app: "places", page: "category", params: { id } });

  it("shows something playing on a dashboard, its rooms' pages and Media's", () => {
    expect(showsPlayback(kitchen, barPageOf(undefined))).toBe(true);
    expect(showsPlayback(kitchen, room("kitchen"))).toBe(true);
    expect(showsPlayback(kitchen, room("office"))).toBe(false);
    expect(showsPlayback(kitchen, category("media"))).toBe(true);
    expect(showsPlayback(kitchen, category("lights"))).toBe(false);
  });

  it("shows a player in no room on dashboards and Media's page only", () => {
    expect(showsPlayback(nowhere, barPageOf(undefined))).toBe(true);
    expect(
      showsPlayback(
        nowhere,
        barPageOf({ app: "places", page: "no-room", params: {} }),
      ),
    ).toBe(false);
    expect(showsPlayback(nowhere, category("media"))).toBe(true);
  });

  it("keeps playback off Settings and apps' pages", () => {
    const settings = barPageOf({
      app: "sanctum.settings",
      page: "main",
      params: {},
    });
    expect(showsPlayback(kitchen, settings)).toBe(false);
    expect(
      showsPlayback(
        kitchen,
        barPageOf({
          app: "sanctum.example",
          page: "main",
          params: {},
        }),
      ),
    ).toBe(false);
  });
});
