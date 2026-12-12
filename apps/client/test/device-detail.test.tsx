// @vitest-environment jsdom
import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { coreJson } from "../src/core-fetch";
import { pressesApp } from "./device-detail-app-fixtures";
import { lamp, lampState, remote } from "./device-detail-fixtures";
import {
  button,
  click,
  view,
  dialog,
  glass,
  live,
  onHome,
  pagesDrawn,
  posted,
  press,
  show,
  showActivity,
} from "./device-detail-tile-support";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

vi.mock("../src/core-fetch", () => ({
  coreJson: vi.fn(),
  currentCredential: () => ({ token: "client" }),
}));

describe("a device's detail", () => {
  it("opens from a tile's body with the light's name, room and status", async () => {
    await show();
    expect(dialog()).toBeNull();
    await click(button("Lamp, 40%"));
    expect(dialog()?.querySelector("h2")?.textContent).toBe("Lamp");
    expect(dialog()?.textContent).toContain("Office · 40%");
    expect(
      [...dialog()!.querySelectorAll('[role="tab"]')].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["Colour", "Brightness", "History", "Activity", "Settings"]);
  });

  it("keeps its controls on the glass and puts what is read on solid Carbon", async () => {
    await show();
    await click(button("Lamp, 40%"));
    // The veil's current layer, not one fading out as another comes in.
    const solid = () =>
      [...document.querySelectorAll<HTMLElement>(".veil-glass [data-tint]")]
        .filter((layer) => !layer.classList.contains("opacity-0"))
        .at(-1)?.style.background === "var(--carbon)";
    const onPage = async (label: string) => {
      await click(
        dialog()!.querySelector<HTMLElement>(
          `[role="tab"][aria-label="${label}"]`,
        )!,
      );
      return solid();
    };
    expect(solid()).toBe(false);
    expect(await onPage("Brightness")).toBe(false);
    expect(await onPage("History")).toBe(true);
    expect(await onPage("Activity")).toBe(true);
    expect(await onPage("Settings")).toBe(true);
    expect(await onPage("Colour")).toBe(false);
  });

  it("says who did what to it on its Activity page, and opens the home's Activity", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await click(button("Activity", dialog()!));

    expect(vi.mocked(coreJson).mock.calls.map(([path]) => path)).toContain(
      "/api/activity?limit=8&device=lamp",
    );
    expect(dialog()?.textContent).toContain("Last change");
    expect(dialog()?.textContent).toMatch(/Alex turned it on at \d\d:\d\d/);
    expect(dialog()?.textContent).toContain("Today");
    expect(dialog()?.textContent).toContain("Turned on at 80%");

    await click(button("Show all in Activity", dialog()!));
    expect(showActivity).toHaveBeenCalledWith("lamp");
  });

  it("shows the device's history from core History", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await click(button("History", dialog()!));
    const asked = vi
      .mocked(coreJson)
      .mock.calls.map(([path]) => path)
      // Its Settings asks whether its history is kept.
      .filter(
        (path) =>
          path.startsWith("/api/history/") && path !== "/api/history/devices",
      );
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatch(
      /^\/api\/history\/states\?device=lamp&capability=light&to=/,
    );
    expect(asked[1]).toContain("period=hour");
    expect(dialog()?.textContent).toContain("Last 24 hours");
    expect(dialog()?.textContent).toContain("On for 3 h");
    // Today's alone until a day has ended, however the 3 hours fall either
    // side of midnight.
    expect(dialog()?.textContent).toMatch(
      /Last 7 days(On for 3 h today|.* a day)/,
    );
  });

  it("says when the household doesn't keep a device's history", async () => {
    view.kept = false;
    await show();
    await click(button("Kettle, On"));
    await pagesDrawn();
    expect(
      [...dialog()!.querySelectorAll('[role="tab"]')].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["Power", "History", "Activity", "Settings"]);
    expect(dialog()?.textContent).toContain(
      "doesn't keep this device's history",
    );
  });

  it("keeps every live transition between history refreshes", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    try {
      vi.setSystemTime(new Date("2026-10-30T12:00:00Z"));
      await show();
      await click(button("Lamp, 40%"));
      await click(button("History", dialog()!));
      const capability = lamp.capabilities[0]!;
      if (capability.kind !== "light") throw new Error("Expected a light");
      const report = async (on: boolean) => {
        await act(async () => {
          live.publish({
            type: "device",
            id: lamp.id,
            device: {
              ...lamp,
              lastSeenAt: new Date().toISOString(),
              capabilities: [{ ...capability, observed: { ...lampState, on } }],
            },
          });
        });
      };
      await report(false);
      await act(async () => {
        vi.advanceTimersByTime(2 * 60_000);
      });
      await report(true);
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      expect(dialog()?.textContent).toContain("On for 3 h 1 min");
      expect(dialog()?.textContent).toContain(
        `${clock.timeText(Date.parse("2026-10-30T12:00:00Z"))} to ${clock.timeText(Date.parse("2026-10-30T12:02:00Z"))}: Off`,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends a colour through core Devices, turning the light on", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await click(button("Red", dialog()!));
    expect(posted()).toEqual([
      {
        device: "lamp",
        capability: "light",
        command: { on: true, hue: 0, saturation: 100 },
      },
    ]);
  });

  it.each([
    ["light", "Lamp, 40%", "Lamp"],
    ["switch", "Kettle, On", "Kettle"],
  ] as const)(
    "shows app pages as a page after the shell's %s controls",
    async (kind, tileLabel, name) => {
      const app = pressesApp([`devices.read:${kind}`]);
      app.info.provides.devicePages[0]!.kinds = [kind];
      view.apps = [app];
      await show();
      await click(button(tileLabel));
      await pagesDrawn();
      expect(
        dialog()
          ?.querySelector('iframe[title="Presses: Presses"]')
          ?.getAttribute("src"),
      ).toContain("/pages/page_ticket/apps/test.presses/page/");
      expect(button(kind === "light" ? "Red" : name, dialog()!)).toBeTruthy();
      expect(
        [...dialog()!.querySelectorAll('[role="tab"]')].map((each) =>
          each.getAttribute("aria-label"),
        ),
      ).toEqual([
        ...(kind === "light" ? ["Colour", "Brightness"] : ["Power"]),
        "Presses, from Presses",
        "History",
        "Activity",
        "Settings",
      ]);
      // An app's page is read as the shell's data is, on solid Carbon.
      await click(
        dialog()!.querySelector<HTMLElement>(
          '[role="tab"][aria-label="Presses, from Presses"]',
        )!,
      );
      expect(
        [...document.querySelectorAll<HTMLElement>(".veil-glass [data-tint]")]
          .filter((layer) => !layer.classList.contains("opacity-0"))
          .at(-1)?.style.background,
      ).toBe("var(--carbon)");
    },
  );

  it("closes with Done", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await click(button("Done", dialog()!));
    expect(dialog()).toBeNull();
  });

  it("closes with a click on the glass around its controls, focusing the tile", async () => {
    await show();
    // A real click focuses the tile; jsdom's does not.
    button("Lamp, 40%").focus();
    await click(button("Lamp, 40%"));
    await press(glass());
    expect(dialog()).toBeNull();
    // Radix gives focus back a task after the overlay goes.
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(document.activeElement).toBe(button("Lamp, 40%"));
  });

  it("closes with a click on its page around its controls", async () => {
    await show();
    await click(button("Lamp, 40%"));
    // The pages span the glass; the page on show is the one not inert.
    await press(dialog()!.querySelector("[role=tabpanel]:not([inert])")!);
    expect(dialog()).toBeNull();
  });

  it("stays open after a click in its header, its controls or its tabs", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await press(dialog()!.querySelector("header")!);
    await press(
      dialog()!.querySelector(
        "[role=tabpanel]:not([inert]) [data-slot=swipe-page-content]",
      )!,
    );
    await press(dialog()!.querySelector("[role=tablist]")!);
    expect(dialog()).not.toBeNull();
  });

  it("stays open after a press that starts or ends in its controls", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await pagesDrawn();
    const slider = dialog()!.querySelector<HTMLElement>(
      '[aria-label="Lamp brightness"]',
    )!;
    // A drag on the slider let go on the glass, whose click the browser
    // then gives to the glass, their common ancestor.
    await press(glass(), { from: slider });
    expect(dialog()).not.toBeNull();
    await press(glass(), { to: slider });
    expect(dialog()).not.toBeNull();
  });

  it("stays open after a touch that lifts over its controls, though the glass keeps it", async () => {
    await show();
    await click(button("Lamp, 40%"));
    // A touch's events all go to where it began, the glass, wherever it
    // lifts; what is under the finger then is the control. jsdom has no
    // elementFromPoint of its own.
    const under = vi.fn(() => button("Red", dialog()!));
    Object.assign(document, { elementFromPoint: under });
    try {
      await press(glass());
      expect(under).toHaveBeenCalled();
      expect(dialog()).not.toBeNull();
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("gives a switch one power button, which switches it", async () => {
    await show();
    await click(button("Kettle, On"));
    await click(button("Kettle", dialog()!));
    expect(posted()).toEqual([
      { device: "kettle", capability: "power", command: { on: false } },
    ]);
  });

  it("says when an offline device was last seen", async () => {
    view.devices = [
      {
        ...lamp,
        availability: "offline",
        lastSeenAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      },
    ];
    await show();
    await click(button("Lamp, Offline"));
    expect(dialog()?.textContent).toContain(
      "Office · Offline · Seen 5 minutes ago",
    );
    expect(button("Red", dialog()!).disabled).toBe(true);
  });

  it("puts its device on Home from its header, and takes it off again", async () => {
    await show();
    await click(button("Kettle, On"));
    const add = button("Add to Home", dialog()!);
    await click(add);

    expect(vi.mocked(coreJson)).toHaveBeenCalledWith(
      "/api/dashboards/home/add",
      { method: "POST", json: { device: "kettle" } },
    );
    expect(onHome).toEqual(["lamp", "kettle"]);
    expect(add.textContent).toBe("On Home, remove from Home");

    await click(add);
    expect(onHome).toEqual(["lamp"]);
    expect(add.textContent).toBe("Add to Home");
  });

  it("closes when its device is removed", async () => {
    await show();
    await click(button("Lamp, 40%"));
    await act(async () => {
      live.publish({ type: "device", id: "lamp", device: null });
    });
    expect(dialog()).toBeNull();
  });
});

describe("a remote's detail", () => {
  it("opens from anywhere on its tile and shows the pages apps add for remotes", async () => {
    view.devices = [lamp, remote];
    view.apps = [pressesApp(["devices.read:button"])];
    await show();

    await click(button("Office button, Idle"));

    expect(dialog()?.querySelector("h2")?.textContent).toBe("Office button");
    expect(dialog()?.textContent).toContain("Office · Idle");
    expect(
      dialog()
        ?.querySelector('iframe[title="Presses: Presses"]')
        ?.getAttribute("src"),
    ).toContain("/pages/page_ticket/apps/test.presses/page/");
    // Then its Activity: its presses and what each did.
    await click(button("Activity", dialog()!));
    expect(dialog()?.textContent).toContain("Last press");
    expect(dialog()?.textContent).toContain("Double press");
    expect(dialog()?.textContent).toContain("Moods changed Lamp");
  });

  it("shows its press on its tile for a few seconds", async () => {
    vi.useFakeTimers();
    try {
      view.devices = [remote];
      await show();
      await act(async () => {
        live.publish({
          type: "press",
          device: "remote",
          capability: "button",
          action: "double",
          at: "2026-10-30T12:00:00.000Z",
          isCaptured: false,
        });
      });
      expect(button("Office button, Double press")).toBeTruthy();

      await act(async () => {
        vi.advanceTimersByTime(5_000);
      });
      expect(button("Office button, Idle")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a remote no app adds a page for on its Activity, with its Settings after", async () => {
    view.devices = [remote];
    await show();

    await click(button("Office button, Idle"));

    expect(dialog()?.textContent).toContain("Last press");
    expect(dialog()?.textContent).not.toContain("From apps");
    expect(
      [...dialog()!.querySelectorAll('[role="tab"]')].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["Activity", "Settings"]);
  });
});

describe("the detail of a device Sanctum cannot use", () => {
  const purifier: DeviceInfo = {
    ...lamp,
    id: "purifier",
    name: "Unknown device",
    driverName: "STARKVIND air purifier",
    type: "unknown",
    roomId: null,
    capabilities: [],
  };

  it("opens from its tile with its name, its place and what its driver calls it, on its Activity, then its Settings", async () => {
    view.devices = [purifier];
    await show();

    await click(button("Unknown device, STARKVIND air purifier"));

    expect(dialog()?.querySelector("h2")?.textContent).toBe("Unknown device");
    expect(dialog()?.textContent).toContain("No room · STARKVIND air purifier");
    expect(dialog()?.textContent).toContain("Last change");
    // Nothing of it to control, and no other page but its Settings.
    expect(
      [...dialog()!.querySelectorAll('[role="tab"]')].map((each) =>
        each.getAttribute("aria-label"),
      ),
    ).toEqual(["Activity", "Settings"]);
    expect(dialog()!.querySelector('[role="slider"]')).toBeNull();
    expect(posted()).toEqual([]);
  });

  it("goes on Home from its header, and closes when it is removed", async () => {
    view.devices = [purifier];
    await show();
    await click(button("Unknown device, STARKVIND air purifier"));

    await click(button("Add to Home", dialog()!));
    expect(onHome).toEqual(["lamp", "purifier"]);

    await act(async () => {
      live.publish({ type: "device", id: "purifier", device: null });
    });
    expect(dialog()).toBeNull();
  });
});
