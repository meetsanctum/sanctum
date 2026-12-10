import { describe, expect, it } from "vitest";

import {
  capabilityKinds,
  declaredTypes,
  type DeclaredType,
  deviceTypeOf,
  deviceTypeTraits,
  deviceTypes,
  fitsType,
  ownTypeOf,
  partKinds,
  showAsChoices,
  shownAsOf,
  shownType,
} from "../src/index.js";

// What a device is: the list every driver says its devices' types from.

describe("the device types", () => {
  it("have an id each, neither twice", () => {
    const ids = deviceTypes.map((type) => type.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("end with the one that needs nothing, so every device is one of them", () => {
    const needsNothing = deviceTypes.filter((type) => type.needs.length === 0);
    expect(needsNothing).toEqual([deviceTypes.at(-1)]);
    expect(deviceTypeOf([])).toBe("unknown");
  });

  it("have a type for a device of each capability kind alone", () => {
    for (const kind of capabilityKinds) {
      if (partKinds.includes(kind)) continue;
      expect(deviceTypeOf([kind]), kind).not.toBe("unknown");
    }
  });

  it("leave a device with only what it draws unknown, which it fits", () => {
    expect(deviceTypeOf(["power"])).toBe("unknown");
    expect(fitsType("unknown", new Set(["power"]))).toBe(true);
    expect(fitsType("unknown", new Set(["power", "switch"]))).toBe(false);
    expect(deviceTypeOf(["switch", "power"])).toBe("switch");
  });

  it("follow a type the kinds do not tell with one they do", () => {
    for (const [at, type] of deviceTypes.entries()) {
      if (!type.declaredOnly) continue;
      const next = deviceTypes.slice(at + 1).find((each) => !each.declaredOnly);
      expect(next?.needs, type.id).toEqual(type.needs);
    }
  });
});

describe("what a device with some kinds is", () => {
  it("is the first type whose kinds it has", () => {
    expect(deviceTypeOf(["sensor", "light"])).toBe("light");
    expect(deviceTypeOf(["sensor", "switch"])).toBe("switch");
    expect(deviceTypeOf(["sensor", "button"])).toBe("button");
    expect(deviceTypeOf(["sensor", "motion"])).toBe("motion");
    expect(deviceTypeOf(["sensor", "sensor"])).toBe("sensor");
  });

  it.each(["switch", "button", "motion", "contact"] as const)(
    "infers media player for media and %s",
    (kind) => {
      expect(deviceTypeOf([kind, "media"])).toBe("media-player");
    },
  );

  it("defaults to a light when it also plays media", () => {
    expect(deviceTypeOf(["media", "light"])).toBe("light");
  });

  it("is never a plug or a type the household chooses, for any kinds", () => {
    // Every set of the kinds there are.
    const sets = capabilityKinds.reduce<(typeof capabilityKinds)[number][][]>(
      (all, kind) => [...all, ...all.map((set) => [...set, kind])],
      [[]],
    );
    expect(sets).toHaveLength(2 ** capabilityKinds.length);
    for (const kinds of sets) {
      const type = deviceTypeOf(kinds);
      expect(["plug", "door", "window"], kinds.join()).not.toContain(type);
      // And it is a type the device fits.
      expect(fitsType(type, new Set(kinds)), kinds.join()).toBe(true);
    }
  });
});

describe("what a driver may say a device is", () => {
  it("is any type but those only the household chooses, from the build on", () => {
    // @ts-expect-error A door is the household's to choose.
    const door: DeclaredType = "door";
    // @ts-expect-error So is a window.
    const window: DeclaredType = "window";
    const plug: DeclaredType = "plug";
    expect([door, window, plug]).toHaveLength(3);
    expect(declaredTypes).toEqual(
      deviceTypes.filter((type) => !type.chosenOnly).map((type) => type.id),
    );
    expect(declaredTypes).not.toContain("door");
    expect(declaredTypes).not.toContain("window");
    expect(declaredTypes).toContain("plug");
  });

  it("fits a device that has every kind the type needs, whatever else it has", () => {
    expect(fitsType("plug", new Set(["switch"]))).toBe(true);
    expect(fitsType("switch", new Set(["light", "switch"]))).toBe(true);
    expect(fitsType("sensor", new Set(["light", "sensor"]))).toBe(true);
    expect(fitsType("light", new Set(["contact"]))).toBe(false);
    expect(fitsType("plug", new Set(["sensor"]))).toBe(false);
  });

  it("is unknown only for a device with no capability Sanctum uses", () => {
    expect(fitsType("unknown", new Set())).toBe(true);
    expect(fitsType("unknown", new Set(["light"]))).toBe(false);
  });
});

describe("what a device may be shown as", () => {
  it("is a door or a window for a contact sensor, a TV or a speaker for a media player, a light or an appliance for a plug or a switch, and nothing else for the rest", () => {
    expect(shownAsOf("contact")).toEqual(["door", "window"]);
    expect(shownAsOf("media-player")).toEqual(["tv", "speaker"]);
    const powered = [
      "light",
      "air-purifier",
      "coffee-machine",
      "dehumidifier",
      "fan",
      "heater",
      "dishwasher",
      "dryer",
      "washing-machine",
      "freezer",
      "fridge",
      "router",
      "other-appliance",
      "other-stays-on",
    ];
    expect(shownAsOf("plug")).toEqual(powered);
    expect(shownAsOf("switch")).toEqual(powered);
    const offering = ["contact", "media-player", "plug", "switch"];
    for (const type of deviceTypes) {
      if (!offering.includes(type.id)) {
        expect(shownAsOf(type.id), type.id).toEqual([]);
      }
    }
  });

  it("is a type made of what the device's own type has, or a light the core serves a switch as", () => {
    for (const type of deviceTypes) {
      for (const id of type.showAs ?? []) {
        const shown = deviceTypes.find((each) => each.id === id);
        if (id === "light") {
          expect(type.needs, type.id).toEqual(["switch"]);
          continue;
        }
        // So what it shows and does stays the device's own.
        expect(shown?.needs, id).toEqual(type.needs);
      }
    }
    // And a type only the household chooses is offered by some type.
    for (const type of deviceTypes.filter((each) => each.chosenOnly)) {
      expect(
        deviceTypes.some((each) => each.showAs?.includes(type.id)),
        type.id,
      ).toBe(true);
    }
  });

  it("is an appliance a driver may say too, but for the two the household names", () => {
    expect(declaredTypes).toContain("fan");
    expect(declaredTypes).toContain("washing-machine");
    expect(declaredTypes).toContain("fridge");
    expect(declaredTypes).not.toContain("other-appliance");
    expect(declaredTypes).not.toContain("other-stays-on");
    // No kind tells an appliance from a switch, so none is given by kinds.
    expect(deviceTypeOf(["switch"])).toBe("switch");
  });

  it("acts by its type, whatever brings it", () => {
    expect(deviceTypeTraits("fan")).toEqual({
      opensPage: false,
      alwaysOn: false,
      named: false,
      cycle: null,
    });
    expect(deviceTypeTraits("washing-machine")).toEqual({
      opensPage: true,
      alwaysOn: false,
      named: false,
      cycle: {
        startWatts: 10,
        startForMs: 60_000,
        finishWatts: 5,
        finishForMs: 5 * 60_000,
      },
    });
    expect(deviceTypeTraits("fridge")).toEqual({
      opensPage: true,
      alwaysOn: true,
      named: false,
      cycle: null,
    });
    expect(deviceTypeTraits("other-appliance")).toEqual({
      opensPage: false,
      alwaysOn: false,
      named: true,
      cycle: null,
    });
    expect(deviceTypeTraits("other-stays-on")).toEqual({
      opensPage: true,
      alwaysOn: true,
      named: true,
      cycle: null,
    });
    // One this version doesn't know acts as a plain switch.
    expect(deviceTypeTraits("hot-tub")).toEqual({
      opensPage: false,
      alwaysOn: false,
      named: false,
      cycle: null,
    });
  });

  it("is never what a device is by its kinds, whatever says so", () => {
    expect(deviceTypeOf(["contact"])).toBe("contact");
    expect(deviceTypeOf(["contact", "sensor"])).toBe("contact");
  });

  it("is the choice while the device's own type lists it, and its own type otherwise", () => {
    expect(shownType("contact", "door")).toBe("door");
    expect(shownType("contact", "window")).toBe("window");
    expect(shownType("contact", null)).toBe("contact");
    expect(shownType("contact", undefined)).toBe("contact");
    // A choice that does not fit, and one this version does not know.
    expect(shownType("contact", "light")).toBe("contact");
    expect(shownType("contact", "gate")).toBe("contact");
    expect(shownType("unknown", "door")).toBe("unknown");
    expect(shownType("light", "door")).toBe("light");
    expect(shownType("plug", "light")).toBe("light");
    expect(shownType("switch", "light")).toBe("light");
    expect(shownType("light", "light")).toBe("light");
  });

  it("has its own type found again from what it is shown as", () => {
    expect(ownTypeOf("contact", null)).toBe("contact");
    expect(ownTypeOf("door", "door")).toBe("contact");
    expect(ownTypeOf("window", "window")).toBe("contact");
    expect(ownTypeOf("light", null)).toBe("light");
  });

  it("offers a device's own type first, then what it lists, and nothing where it lists none", () => {
    expect(showAsChoices({ type: "contact", shownAs: null })).toEqual([
      "contact",
      "door",
      "window",
    ]);
    expect(showAsChoices({ type: "window", shownAs: "window" })).toEqual([
      "contact",
      "door",
      "window",
    ]);
    expect(showAsChoices({ type: "light", shownAs: null })).toEqual([]);
    expect(showAsChoices({ type: "unknown", shownAs: null })).toEqual([]);
  });

  it("goes by the device's own type where it has one, as a light is offered by a plug and a switch", () => {
    expect(
      showAsChoices({ type: "light", shownAs: "light", ownType: "switch" }),
    ).toEqual(["switch", ...shownAsOf("switch")]);
    expect(
      showAsChoices({ type: "light", shownAs: "light", ownType: "plug" }),
    ).toEqual(["plug", ...shownAsOf("plug")]);
    expect(
      showAsChoices({ type: "light", shownAs: null, ownType: "light" }),
    ).toEqual([]);
    // A fan whose driver says so is a fan, with nothing to show it as.
    expect(
      showAsChoices({ type: "fan", shownAs: null, ownType: "fan" }),
    ).toEqual([]);
    expect(
      showAsChoices({ type: "fan", shownAs: "fan", ownType: "plug" }),
    ).toEqual(["plug", ...shownAsOf("plug")]);
  });
});
