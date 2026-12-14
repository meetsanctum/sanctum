// @vitest-environment jsdom
import type { EntityInfo, Places } from "@meetsanctum/app-sdk";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { defaultCurve } from "../../src/settings.js";
import { previewOf, type Preview } from "../../src/preview.js";
import { sunToday } from "../../src/sun.js";
import {
  container,
  device,
  fakeClient,
  now,
  rows,
  show,
  target,
  today,
  zurich,
} from "./page-support";

// Natural Light's page: today's curve, and the lights that take a colour
// temperature with where each stands, as both states show it, by room once
// it may read the home's rooms.

describe("natural light's page", () => {
  it("keeps the refreshed status when an older read finishes later", async () => {
    const { client, refresh } = fakeClient({
      devices: [device("office", "Office light")],
      entities: [target("office", "paused")],
      preview: today,
    });
    let finishOlder!: (entities: EntityInfo[]) => void;
    const older = new Promise<EntityInfo[]>(
      (resolve) => (finishOlder = resolve),
    );
    vi.mocked(client.entities).mockImplementationOnce(() => older);
    await show(client);

    await act(async () => refresh());
    expect(rows()).toEqual([
      "Office lightPaused until it’s switched offResume",
    ]);

    await act(async () => finishOlder([]));
    expect(rows()).toEqual([
      "Office lightPaused until it’s switched offResume",
    ]);
  });

  it("says where to set the location before the home has one", async () => {
    const text = await show(
      fakeClient({ devices: [], entities: [], preview: null }).client,
    );

    expect(text).toContain(
      "Natural Light follows the sun once the home’s location is set in Settings.",
    );
    expect(text).toContain("No lights that change colour temperature yet.");
  });

  it("writes the sun's times as the home does, with 12 hours", async () => {
    const text = await show(
      fakeClient({ devices: [], entities: [], preview: today }).client,
      () => undefined,
      "12h",
    );

    expect(text).toContain("Sunrise 7:04 AM · Peak 12:09 PM · Sunset 5:13 PM");
  });

  it("shows today's curve and where each light stands", async () => {
    const text = await show(
      fakeClient({
        devices: [
          device("office", "Office light"),
          device("hall", "Hall light"),
          device("desk", "Desk lamp"),
          device("plain", "Plain bulb", false),
        ],
        entities: [target("office", "following"), target("hall", "paused")],
        preview: today,
      }).client,
    );

    expect(text).toContain("4,150 K");
    expect(text).toContain("Sunrise 07:04 · Peak 12:09 · Sunset 17:13");
    // In name order; a light without colour temperature is left out.
    expect(rows()).toEqual([
      "Desk lampNot following",
      "Hall lightPaused until it’s switched offResume",
      "Office lightFollowing · 3,450 K at 92%",
    ]);
  });

  it("says a dimmed light follows the colour at someone's brightness, with Resume", async () => {
    await show(
      fakeClient({
        devices: [device("office", "Office light")],
        entities: [target("office", "dimmed")],
        preview: today,
      }).client,
    );

    expect(rows()).toEqual([
      "Office lightFollowing · 3,450 K at your brightnessResume",
    ]);
  });

  it("says so while natural light is off, keeping each light's switch", async () => {
    await show(
      fakeClient({
        devices: [device("office", "Office light")],
        entities: [target("office", "off")],
        preview: today,
      }).client,
    );

    expect(rows()).toEqual(["Office lightNatural Light is off"]);
    expect(
      container
        .querySelector('[aria-label="Office light follows natural light"]')
        ?.getAttribute("aria-checked"),
    ).toBe("true");
  });

  it("draws a changing temperature when the night is cooler than the peak", async () => {
    const preview = previewOf(
      { ...defaultCurve, lowKelvin: 5500, highKelvin: 2000 },
      sunToday(zurich, now)!,
      now,
    );
    await show(fakeClient({ devices: [], entities: [], preview }).client);

    const points = container.querySelector("polyline")!.getAttribute("points")!;
    const heights = points
      .split(" ")
      .map((point) => Number(point.split(",")[1]));
    expect(heights[0]).toBeLessThan(Math.max(...heights));
    expect(new Set(heights).size).toBeGreaterThan(1);
  });

  it("follows a light with its switch, and resumes a paused one", async () => {
    const { client, call, push } = fakeClient({
      devices: [device("office", "Office light"), device("hall", "Hall light")],
      entities: [target("hall", "paused")],
      preview: today,
    });
    await show(client);

    const office = container.querySelector<HTMLButtonElement>(
      '[aria-label="Office light follows natural light"]',
    )!;
    expect(office.getAttribute("aria-checked")).toBe("false");
    await act(async () => office.click());
    expect(call).toHaveBeenCalledWith("naturalLight.follow", {
      device: "office",
      capability: "light",
      follow: true,
    });

    const resume = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Resume",
    )!;
    await act(async () => resume.click());
    expect(call).toHaveBeenCalledWith("naturalLight.resume", {
      device: "hall",
      capability: "light",
    });

    // The light's entity arrives live once it follows.
    await act(async () =>
      push({
        type: "entity",
        app: "sanctum.natural-light",
        key: "office/light",
        entity: target("office", "following"),
        was: null,
      }),
    );
    expect(office.getAttribute("aria-checked")).toBe("true");
  });

  it("draws the curve again when its settings change", async () => {
    const line = () =>
      container.querySelector("polyline")!.getAttribute("points");
    // An early riser peaks a third of the way into the day.
    const curve = { ...defaultCurve, shape: "early_riser" as const };
    const earlyRiser = previewOf(curve, sunToday(zurich, now)!, now);
    await show(
      fakeClient({ devices: [], entities: [], preview: earlyRiser }).client,
    );
    const drawn = line();

    const options = {
      devices: [],
      entities: [],
      preview: today as Preview | null,
    };
    const { client, push } = fakeClient(options);
    await show(client);
    expect(line()).not.toBe(drawn);
    // Its settings are opened by the shell's button, not one of its own.
    expect(
      container.querySelector('[aria-label="Natural Light settings"]'),
    ).toBeNull();

    options.preview = earlyRiser;
    await act(async () =>
      push({ type: "settings", app: "sanctum.natural-light", settings: curve }),
    );
    expect(line()).toBe(drawn);
  });

  describe("by room", () => {
    const places: Places = {
      home: {
        name: "Home",
        timeZone: "Europe/Zurich",
        temperatureUnit: "celsius",
        currency: "CHF",
        hourCycle: "24h",
        language: "en",
      },
      floors: [],
      zones: [],
      rooms: [
        { id: "office", name: "Office", floorId: null },
        { id: "hall", name: "Hall", floorId: null },
        { id: "attic", name: "Attic", floorId: null },
      ],
    };
    const devices = [
      device("ceiling", "Ceiling", true, "office"),
      device("desk", "Desk lamp", true, "office"),
      device("hall", "Hall light", true, "hall"),
      device("loose", "Loose lamp", true, null),
    ];
    const headings = () =>
      [...container.querySelectorAll("h2")]
        .map((each) => each.textContent)
        .filter((text) => text !== "Today");
    const roomSwitch = (room: string) =>
      container.querySelector<HTMLButtonElement>(
        room === "No room"
          ? '[aria-label="Lights without a room follow natural light"]'
          : `[aria-label="Lights in ${room} follow natural light"]`,
      )!;

    it.each(["answers", "fails"])(
      "keeps live room names when an older read %s later",
      async (outcome) => {
        const { client, push } = fakeClient({
          devices,
          entities: [],
          preview: today,
          places,
        });
        let finishOlder!: (places: Places) => void;
        let failOlder!: (error: Error) => void;
        vi.mocked(client.places).mockImplementationOnce(
          () =>
            new Promise<Places>((resolve, reject) => {
              finishOlder = resolve;
              failOlder = reject;
            }),
        );
        await show(client);
        const renamed = {
          ...places,
          rooms: places.rooms.map((room) =>
            room.id === "office" ? { ...room, name: "Study" } : room,
          ),
        };
        await act(async () => push({ type: "places", places: renamed }));
        expect(headings()).toEqual(["Study", "Hall", "No room"]);

        await act(async () => {
          if (outcome === "answers") finishOlder(places);
          else failOlder(new Error("Connection lost"));
        });

        expect(headings()).toEqual(["Study", "Hall", "No room"]);
      },
    );

    it.each(["answers", "fails"])(
      "keeps refreshed rooms when an older read %s later",
      async (outcome) => {
        const { client, refresh } = fakeClient({
          devices,
          entities: [],
          preview: today,
          places,
        });
        let finishOlder!: (places: Places) => void;
        let failOlder!: (error: Error) => void;
        vi.mocked(client.places).mockImplementationOnce(
          () =>
            new Promise<Places>((resolve, reject) => {
              finishOlder = resolve;
              failOlder = reject;
            }),
        );
        await show(client);
        await act(async () => refresh());
        expect(headings()).toEqual(["Office", "Hall", "No room"]);

        await act(async () => {
          if (outcome === "answers") finishOlder({ ...places, rooms: [] });
          else failOlder(new Error("Connection lost"));
        });

        expect(headings()).toEqual(["Office", "Hall", "No room"]);
      },
    );

    it("lists the lights by room in the home's order, those in no room last, with how many follow", async () => {
      await show(
        fakeClient({
          devices,
          entities: [target("ceiling", "following"), target("hall", "paused")],
          preview: today,
          places,
        }).client,
      );

      expect(headings()).toEqual(["Office", "Hall", "No room"]);
      expect(container.textContent).toContain("1 of 2 lights follows");
      expect(container.textContent).toContain("Its light follows");
      expect(container.textContent).toContain("Not following");
      expect(roomSwitch("Office").getAttribute("aria-checked")).toBe("true");
      expect(roomSwitch("No room").getAttribute("aria-checked")).toBe("false");
      expect(rows()).toEqual([
        "CeilingFollowing · 3,450 K at 92%",
        "Desk lampNot following",
        "Hall lightPaused until it’s switched offResume",
        "Loose lampNot following",
      ]);
    });

    it("has every light in a room follow or leaves them out with its switch", async () => {
      const { client, call } = fakeClient({
        devices,
        entities: [target("ceiling", "following")],
        preview: today,
        places,
      });
      call.mockImplementation(async (action: string) =>
        action === "naturalLight.followRoom" ? { failed: [] } : null,
      );
      await show(client);

      await act(async () => roomSwitch("Office").click());
      expect(call).toHaveBeenCalledWith("naturalLight.followRoom", {
        placeId: "office",
        follow: false,
      });
      await act(async () => roomSwitch("No room").click());
      expect(call).toHaveBeenCalledWith("naturalLight.followRoom", {
        placeId: null,
        follow: true,
      });
    });

    it("says so beside a room when a light couldn't be changed", async () => {
      const { client, call } = fakeClient({
        devices,
        entities: [],
        preview: today,
        places,
      });
      call.mockImplementation(async (action: string) =>
        action === "naturalLight.followRoom"
          ? { failed: [{ device: "desk", capability: "light" }] }
          : null,
      );
      await show(client);

      await act(async () => roomSwitch("Office").click());
      expect(container.textContent).toContain("Couldn’t change every light");
    });
  });

  it("says first that natural light is off, with a link to its settings", async () => {
    const openSettings = vi.fn();
    await show(
      fakeClient({
        devices: [device("office", "Office light")],
        entities: [target("office", "off")],
        preview: today,
        settings: { on: false },
      }).client,
      openSettings,
    );

    expect(container.textContent).toContain(
      "Natural Light is offLights keep the look they have and don’t change with the day.",
    );
    const link = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Open settings",
    )!;
    await act(async () => link.click());
    expect(openSettings).toHaveBeenCalledTimes(1);
  });
});
