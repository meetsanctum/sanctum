// @vitest-environment jsdom
import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it } from "vitest";

import { container, homeData, pushLive, refresh } from "./home-shell-harness";
import { mediaPlayer } from "./place-pages-fixtures";
import { barPageOf, isShownOn } from "../src/notification-bar-items";

// The notification bar: something playing shows on Home and its rooms'
// pages as one tab, named by its room or by a count, and pressing it
// opens the player's page.

const playing = (
  rooms: string[],
  players: string[],
  isPlaying = true,
): NotificationBarItem => ({
  kind: "playing",
  id: `group:sanctum.example:${players.join("+")}`,
  rooms,
  players: players.map((device) => ({ device, capability: "player" })),
  playing: isPlaying,
});

const tab = () =>
  container.querySelector<HTMLButtonElement>(".notification-bar-tab");
const screen = () => container.querySelector(".home-screen");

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
    homeData.devices = [
      mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "Midnight City" },
      }),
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
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain(
      "Kitchen Speaker",
    );
  });

  it("names two rooms by a count and the title of the player that started", async () => {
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
    homeData.devices = [
      mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
        activity: "playing",
        media: { title: "Midnight City" },
      }),
    ];
    await refresh();
    expect(tab()).toBeNull();
    expect(screen()?.hasAttribute("data-bar")).toBe(false);

    await act(async () =>
      pushLive({
        type: "notificationBar",
        items: [playing(["kitchen"], ["pod"])],
      }),
    );
    expect(tab()?.textContent).toBe("Midnight CityKitchen");
    expect(container.querySelector("[aria-live]")?.textContent).toBe(
      "Midnight City, Kitchen, Playing",
    );

    await act(async () => pushLive({ type: "notificationBar", items: [] }));
    expect(tab()?.hasAttribute("data-leaving")).toBe(true);
    expect(screen()?.hasAttribute("data-bar")).toBe(false);
  });
});

describe("which pages show an item", () => {
  const kitchen = playing(["kitchen"], ["pod"]);
  const nowhere = playing([], ["box"]);
  const starting: NotificationBarItem = {
    kind: "starting",
    id: "starting",
    started: 1,
    total: 3,
  };
  const room = (id: string) =>
    barPageOf({ app: "places", page: "room", params: { id } });
  const category = (id: string) =>
    barPageOf({ app: "places", page: "category", params: { id } });

  it("shows something playing on a dashboard, its rooms' pages and Media's", () => {
    expect(isShownOn(kitchen, barPageOf(undefined))).toBe(true);
    expect(isShownOn(kitchen, room("kitchen"))).toBe(true);
    expect(isShownOn(kitchen, room("office"))).toBe(false);
    expect(isShownOn(kitchen, category("media"))).toBe(true);
    expect(isShownOn(kitchen, category("lights"))).toBe(false);
  });

  it("shows a player in no room on dashboards and Media's page only", () => {
    expect(isShownOn(nowhere, barPageOf(undefined))).toBe(true);
    expect(
      isShownOn(
        nowhere,
        barPageOf({ app: "places", page: "no-room", params: {} }),
      ),
    ).toBe(false);
    expect(isShownOn(nowhere, category("media"))).toBe(true);
  });

  it("keeps something playing off Settings and apps' pages, and Sanctum's own on every page", () => {
    const settings = barPageOf({
      app: "sanctum.settings",
      page: "main",
      params: {},
    });
    expect(isShownOn(kitchen, settings)).toBe(false);
    expect(isShownOn(starting, settings)).toBe(true);
    expect(isShownOn(starting, room("office"))).toBe(true);
  });
});
