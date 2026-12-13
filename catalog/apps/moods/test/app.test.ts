import {
  permissionIds,
  pickManifest,
  toStaticManifest,
  untranslatedWords,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import moodsApp from "../src/index.js";

// What Moods is, as the core and the shell find it.

describe("Moods", () => {
  it("has its own page, a page for a room, the mood editor and a scheduled mood's editor", () => {
    expect(moodsApp).toMatchObject({
      id: "sanctum.moods",
      icon: { glyph: "swatch-book", color: "ember" },
      pages: ["main", "room", "mood", "scheduled"],
    });
  });

  it("needs only rooms and their lights to work; the rest serve presses and motion", () => {
    expect(
      moodsApp.permissions.map(({ id, needed, startsOn }) => [
        id,
        needed ?? false,
        startsOn ?? false,
      ]),
    ).toEqual([
      ["places.read", true, false],
      ["devices.control:light", true, false],
      // What a remote's presses do, which Moods keeps as workflows: on from
      // the start, so a remote switches its room's lights at once.
      ["devices.read:button", false, true],
      // A room's motion sensors and light level, for what motion does,
      // asked for as someone turns it on.
      ["devices.read:motion", false, false],
      ["devices.read:sensor", false, false],
      ["workflows.manage", false, true],
    ]);
    // Its rooms' schedules are jobs of its own, which need no permission.
    expect(permissionIds(moodsApp.permissions)).not.toContain("jobs.schedule");
  });

  it("brings its moods and what turning each room on brings to the home", () => {
    expect(moodsApp.provides?.entities?.map((type) => type.id)).toEqual([
      "mood",
      "lights.turnOn",
    ]);
  });

  it("offers AI agents its moods and running one, and creating one off to start", () => {
    const manifest = toStaticManifest(moodsApp);
    // Its list of moods is the entity's; previews, deleting and ordering
    // moods, schedules, presses and motion stay the household's, in Moods.
    expect(
      [...manifest.actions, ...manifest.provides.entities].flatMap(
        ({ id, assistant }) =>
          assistant ? [[id, assistant.starts, assistant.needs ?? []]] : [],
      ),
    ).toEqual([
      ["moods.createMood", "off", ["mood", "devices.control:light"]],
      ["moods.runMood", "on", ["mood", "devices.control:light"]],
      ["mood", "on", []],
    ]);
  });

  it("runs the home's moods by their entities' input, for whoever reads them by type", () => {
    expect(
      toStaticManifest(moodsApp).actions.flatMap((action) =>
        action.runs ? [[action.id, action.runs]] : [],
      ),
    ).toEqual([["moods.runMood", "mood"]]);
  });

  it("runs its moods in workflows, and leaves a place's lights to the core's own pieces", () => {
    const ids = moodsApp.actions.map((action) => action.id);
    expect(ids).not.toContain("moods.switchLights");
    expect(ids).not.toContain("moods.lightsAre");
    expect(moodsApp.provides?.conditions).toBeUndefined();
    expect(moodsApp.provides?.steps?.map((step) => step.id)).toEqual([
      "moods.runMood",
      "moods.slotMotion",
    ]);
  });

  it("adds its moods to every room's row as named tiles, run with a tap", () => {
    expect(moodsApp.provides?.roomSections).toEqual([
      {
        id: "moods.room",
        title: { en: "Moods", de: "Stimmungen" },
        entityType: "mood",
        kind: "tiles",
        order: 200,
        press: expect.objectContaining({
          id: "moods.runMood",
          tier: "write",
        }),
        // What its settings page previews: a room's moods, one running.
        preview: [
          {
            icon: "sparkles",
            name: { en: "Aurora", de: "Aurora" },
            active: true,
          },
          {
            icon: "book-open",
            name: { en: "Reading", de: "Lesen" },
            active: false,
          },
          { icon: "moon", name: { en: "Night", de: "Nacht" }, active: false },
        ],
      },
    ]);
  });

  it("says all of it in German too", () => {
    const manifest = toStaticManifest(moodsApp);
    expect(untranslatedWords(manifest, "de")).toEqual([]);
    const german = pickManifest(manifest, "de");
    expect(german.name).toBe("Stimmungen");
    expect(german.provides.devicePages[0]?.title).toBe("Tastendrücke");
    expect(german.provides.steps[0]?.words?.sentence).toBe("{id} starten");
  });
});
