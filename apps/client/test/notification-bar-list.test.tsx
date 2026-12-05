// @vitest-environment jsdom
import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import { act } from "react";
import { beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import {
  container,
  homeData,
  pageTitle,
  publishCoreStatus,
  pushLive,
  refresh,
} from "./home-shell-harness";
import { mediaPlayer } from "./place-pages-fixtures";

// Several items on the notification bar share one tab: the front item in
// full, the next two as squares and the rest as a count. Pressing the tab
// opens them as a list, a row for each that opens its page, over a veil at
// the page's foot; a press outside or Esc closes it.

// Settings loads when first opened (Home.tsx): loaded here first, it opens
// as quickly as the tests look for it.
beforeAll(() => import("../src/settings"));

const playing = (room: string, device: string): NotificationBarItem => ({
  kind: "playing",
  id: `group:sanctum.example:${device}`,
  rooms: [room],
  players: [{ device, capability: "player" }],
  playing: true,
});
const starting: NotificationBarItem = {
  kind: "starting",
  id: "starting",
  started: 2,
  total: 7,
};
const downloading: NotificationBarItem = {
  kind: "updating",
  id: "update",
  step: "downloading",
  share: 0.42,
};

const tab = () =>
  container.querySelector<HTMLButtonElement>(".notification-bar-tab");
const list = () =>
  container.querySelector<HTMLElement>(".notification-bar-list");
const rows = () => [...(list()?.querySelectorAll("button") ?? [])];
const veil = () => container.querySelector(".notification-bar-veil");
const outside = () =>
  container.querySelector<HTMLElement>(".notification-bar-catch");
const fill = () => list()?.querySelector(".notification-bar-fill");
const isOpen = () => list()?.hasAttribute("data-open") ?? false;

// A press with a pointer, which counts its clicks; a key's has none.
const press = (element: Element) =>
  act(async () => {
    element.dispatchEvent(
      new MouseEvent("click", { bubbles: true, detail: 1 }),
    );
  });

function home() {
  homeData.rooms = [
    { id: "kitchen", name: "Kitchen", floorId: null },
    { id: "office", name: "Office", floorId: null },
  ];
  homeData.devices = [
    mediaPlayer("pod", "Kitchen Speaker", "kitchen", {
      activity: "playing",
      media: { title: "Midnight City" },
    }),
    mediaPlayer("box", "Office Speaker", "office", {
      activity: "playing",
      media: { title: "Severance" },
    }),
  ];
}

describe("several items on the notification bar", () => {
  it("measures the tab and list again when either changes size", async () => {
    const observers: {
      resize: () => void;
      observe: ReturnType<typeof vi.fn>;
      disconnect: ReturnType<typeof vi.fn>;
    }[] = [];
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
        constructor(resize: () => void) {
          observers.push({
            resize,
            observe: this.observe,
            disconnect: this.disconnect,
          });
        }
      },
    );
    homeData.bar = [starting, downloading];
    await refresh();
    const tabSize = { width: 240, height: 52 };
    const listSize = { width: 400, height: 112 };
    for (const [element, size] of [
      [tab()!, tabSize],
      [list()!, listSize],
    ] as const) {
      Object.defineProperties(element, {
        offsetWidth: { get: () => size.width },
        offsetHeight: { get: () => size.height },
      });
    }
    const observer = observers.find((each) =>
      each.observe.mock.calls.some(([element]) => element === list()),
    )!;
    expect(observer.observe.mock.calls).toEqual([[tab()], [list()]]);
    const measurements = () => {
      observer.resize();
      const style =
        container.querySelector<HTMLElement>(".notification-bar")!.style;
      return ["shift-x", "shift-y", "scale-x", "scale-y"].map((property) =>
        style.getPropertyValue(`--bar-${property}`),
      );
    };
    expect(measurements()).toEqual(["80px", "60px", "0.6", `${52 / 112}`]);
    listSize.width = 320;
    listSize.height = 160;
    expect(measurements()).toEqual(["40px", "108px", "0.75", "0.325"]);
    tabSize.width = 160;
    expect(measurements()).toEqual(["80px", "108px", "0.5", "0.325"]);

    await act(async () =>
      pushLive({ type: "notificationBar", items: [downloading] }),
    );
    expect(observer.disconnect).toHaveBeenCalledOnce();
  });

  it("frosts the list over Home and makes it solid over Apps", async () => {
    homeData.bar = [starting, downloading];
    await refresh();
    await press(tab()!);
    expect(isOpen()).toBe(true);
    expect(rows()).toHaveLength(2);
    expect(fill()?.classList.contains("frosted")).toBe(true);

    await press(outside()!);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('aside button[aria-label="Apps"]')!
        .click(),
    );
    await press(tab()!);
    expect(pageTitle()).toBe("Apps");
    expect(isOpen()).toBe(true);
    expect(rows()).toHaveLength(2);
    expect(fill()?.classList.contains("frosted")).toBe(false);
  });

  it("shows the front item in full, two squares and a count", async () => {
    home();
    homeData.bar = [
      starting,
      playing("kitchen", "pod"),
      playing("office", "box"),
      downloading,
    ];
    await refresh();

    expect(tab()?.textContent).toBe("Starting apps3 of 7+1");
    // Two squares: the players' pictures, with no words of their own.
    expect(tab()?.querySelectorAll(".playing-bars")).toHaveLength(2);
    // No ›: the tab opens the list, not one page.
    expect(tab()?.querySelector("svg.lucide-chevron-right")).toBeNull();
    expect(tab()?.getAttribute("aria-label")).toBe(
      "4 things under way: Starting apps, 3 of 7; Midnight City, Kitchen, Playing; Severance, Office, Playing; Updating, 42%. Show them",
    );
    expect(tab()?.getAttribute("aria-expanded")).toBe("false");
    expect(isOpen()).toBe(false);
    expect(list()?.hasAttribute("inert")).toBe(true);
    expect(outside()).toBeNull();
  });

  it("opens the list, whose rows open their pages", async () => {
    home();
    homeData.bar = [playing("kitchen", "pod"), downloading];
    await refresh();

    await press(tab()!);
    expect(isOpen()).toBe(true);
    expect(tab()?.getAttribute("aria-expanded")).toBe("true");
    expect(tab()?.hasAttribute("inert")).toBe(true);
    expect(veil()?.hasAttribute("data-open")).toBe(true);
    expect(rows().map((row) => row.getAttribute("aria-label"))).toEqual([
      "Midnight City, Kitchen, Playing",
      "Updating, 42%",
    ]);
    expect(rows().map((row) => row.textContent)).toEqual([
      "Midnight CityKitchen",
      "Updating42%",
    ]);
    // Each row opens its page, so it ends in a ›.
    expect(rows()[0]?.querySelector("svg.lucide-chevron-right")).not.toBeNull();
    // A pointer leaves focus where it was.
    expect(list()?.contains(document.activeElement)).toBe(false);

    Element.prototype.scrollIntoView = () => {};
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    await press(rows()[1]!);
    expect(pageTitle()).toBe("System");
    // Playback doesn't reach Settings: the update is alone there.
    expect(list()).toBeNull();
    expect(veil()).toBeNull();
    expect(outside()).toBeNull();
  });

  it("draws the tab with the list's surface until it has closed into it", async () => {
    homeData.bar = [starting, downloading];
    await refresh();
    const morphing = () =>
      [tab(), list()].map((each) => each?.hasAttribute("data-morph"));
    expect(morphing()).toEqual([false, false]);

    await press(tab()!);
    expect(morphing()).toEqual([true, true]);

    // Closing, the surface shrinks back into the tab and still draws it.
    await press(outside()!);
    expect(isOpen()).toBe(false);
    expect(morphing()).toEqual([true, true]);
    await act(() => new Promise((done) => setTimeout(done, 600)));
    expect(morphing()).toEqual([false, false]);
  });

  it("closes on a press outside, which reaches nothing under it", async () => {
    home();
    homeData.bar = [playing("kitchen", "pod"), downloading];
    await refresh();
    await press(tab()!);
    expect(outside()).not.toBeNull();

    await press(outside()!);
    expect(isOpen()).toBe(false);
    expect(outside()).toBeNull();
    expect(pageTitle()).toBe("Home");
  });

  it("opens onto its first row from a key, and Esc closes it onto the tab", async () => {
    home();
    homeData.bar = [playing("kitchen", "pod"), downloading];
    await refresh();

    tab()!.focus();
    // A key's press is a click with no count.
    await act(async () => tab()!.click());
    expect(isOpen()).toBe(true);
    expect(document.activeElement).toBe(rows()[0]);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
      await new Promise((done) => requestAnimationFrame(() => done(null)));
    });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(tab());
  });

  it("closes once one item is left, which the tab then opens itself", async () => {
    home();
    homeData.bar = [playing("kitchen", "pod"), downloading];
    await refresh();
    await press(tab()!);
    expect(isOpen()).toBe(true);

    await act(async () =>
      pushLive({ type: "notificationBar", items: [downloading] }),
    );
    expect(list()).toBeNull();
    expect(outside()).toBeNull();
    expect(tab()?.hasAttribute("aria-expanded")).toBe(false);
    expect(tab()?.textContent).toBe("Updating42%");

    Element.prototype.scrollIntoView = () => {};
    onTestFinished(() => {
      Reflect.deleteProperty(Element.prototype, "scrollIntoView");
    });
    await press(tab()!);
    expect(pageTitle()).toBe("System");
  });

  it("returns focus to the tab when the focused row disappears with the list", async () => {
    home();
    homeData.bar = [playing("kitchen", "pod"), downloading];
    await refresh();
    tab()!.focus();
    await act(async () => tab()!.click());
    expect(document.activeElement).toBe(rows()[0]);

    await act(async () =>
      pushLive({ type: "notificationBar", items: [downloading] }),
    );
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(tab());
  });

  it("leaves focus elsewhere when the list closes without owning it", async () => {
    home();
    homeData.bar = [starting, downloading];
    await refresh();
    await act(async () => tab()!.click());
    const elsewhere = container.querySelector<HTMLButtonElement>(
      'aside button[aria-label="Apps"]',
    )!;
    elsewhere.focus();
    await act(async () =>
      pushLive({ type: "notificationBar", items: [downloading] }),
    );
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(document.activeElement).toBe(elsewhere);
  });

  it("does not return focus to the tab when a veil closes the list", async () => {
    homeData.bar = [starting, downloading];
    await refresh();
    await act(async () => tab()!.click());
    expect(document.activeElement).toBe(rows()[0]);
    await act(async () => publishCoreStatus({ state: "offline" }));
    await act(async () => {
      await new Promise((done) => requestAnimationFrame(done));
    });
    expect(isOpen()).toBe(false);
    expect(tab()?.closest("[inert]")).not.toBeNull();
    expect(document.activeElement).not.toBe(tab());
  });

  it.each([false, true])(
    "makes the retained tab unavailable when all items disappear (list open: %s)",
    async (openList) => {
      home();
      homeData.bar = [playing("kitchen", "pod"), downloading];
      await refresh();
      if (openList) await press(tab()!);

      await act(async () => pushLive({ type: "notificationBar", items: [] }));
      expect(tab()?.hasAttribute("data-leaving")).toBe(true);
      expect(list()?.hasAttribute("data-leaving")).toBe(true);
      expect(tab()?.getAttribute("aria-disabled")).toBe("true");
      expect(tab()?.tabIndex).toBe(-1);
      expect(isOpen()).toBe(false);
      expect(outside()).toBeNull();

      await press(tab()!);
      expect(isOpen()).toBe(false);
      expect(outside()).toBeNull();
      expect(pageTitle()).toBe("Home");
    },
  );

  it("tells a screen reader at once that the update didn't work, behind the apps starting", async () => {
    homeData.bar = [
      starting,
      { kind: "updating", id: "update", step: "failed" },
    ];
    await refresh();
    expect(
      container.querySelector('.home-screen > [aria-live="assertive"]')
        ?.textContent,
    ).toBe("Update didn't work");
  });

  it("announces new front items while a failed update stays in its own live region", async () => {
    home();
    const failed: NotificationBarItem = {
      kind: "updating",
      id: "update",
      step: "failed",
    };
    homeData.bar = [starting, failed];
    await refresh();
    const polite = container.querySelector(
      '.home-screen > [aria-live="polite"]',
    )!;
    const urgent = container.querySelector(
      '.home-screen > [aria-live="assertive"]',
    )!;
    const urgentItem = urgent.firstChild;
    expect(polite.textContent).toBe("Starting apps, 3 of 7");
    expect(urgent.textContent).toBe("Update didn't work");

    await act(async () =>
      pushLive({
        type: "notificationBar",
        items: [playing("kitchen", "pod"), failed],
      }),
    );
    expect(polite.textContent).toBe("Midnight City, Kitchen, Playing");
    expect(urgent.textContent).toBe("Update didn't work");
    expect(urgent.firstChild).toBe(urgentItem);

    const frontItem = polite.firstChild;
    await act(async () =>
      pushLive({
        type: "notificationBar",
        items: [playing("kitchen", "pod")],
      }),
    );
    expect(urgent.textContent).toBe("");
    expect(polite.firstChild).toBe(frontItem);
  });

  it("shows only the items that belong to the page", async () => {
    home();
    homeData.bar = [playing("kitchen", "pod"), downloading];
    await refresh();
    expect(tab()?.hasAttribute("aria-expanded")).toBe(true);

    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('aside button[aria-label="Apps"]')!
        .click(),
    );
    // Playback doesn't reach apps' pages: the update is alone there.
    expect(tab()?.hasAttribute("aria-expanded")).toBe(false);
    expect(tab()?.textContent).toBe("Updating42%");
  });
});
