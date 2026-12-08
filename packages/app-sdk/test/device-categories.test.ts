import { describe, expect, it } from "vitest";

import {
  capabilityKinds,
  deviceCategories,
  deviceCategoryOf,
  deviceCategoryOfType,
  deviceCategoryTitle,
  deviceTypes,
  languageIds,
  partKinds,
} from "../src/index.js";

// Where a device's parts show: the list the shell's sidebar, room pages and
// status read.

describe("the device categories", () => {
  it("have an id each, and a title in each language, neither twice", () => {
    const ids = deviceCategories.map((category) => category.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const language of languageIds) {
      const titles = deviceCategories.map((category) =>
        deviceCategoryTitle(language, category.id),
      );
      expect(new Set(titles).size, language).toBe(titles.length);
      for (const title of titles) {
        expect(title, language).toMatch(/^\p{Lu}\p{Ll}+( \p{Ll}+)*$/u);
      }
    }
    expect(deviceCategoryTitle("en", "lights")).toBe("Lights");
    expect(deviceCategoryTitle("de", "lights")).toBe("Licht");
  });

  it("hold every capability kind, each in one category, but a part", () => {
    expect(deviceCategoryOf("power")).toBeUndefined();
    for (const kind of capabilityKinds) {
      if (partKinds.includes(kind)) continue;
      const holding = deviceCategories.filter((category) =>
        category.holds.some((each) => each.kind === kind),
      );
      expect(holding, kind).toHaveLength(1);
      expect(deviceCategoryOf(kind)).toBe(holding[0]);
    }
  });

  it("have none for a kind they do not know", () => {
    expect(deviceCategoryOf("curtain")).toBeUndefined();
  });

  it("put a device of each type in one category, by what its type needs", () => {
    for (const type of deviceTypes) {
      const category = deviceCategoryOfType(type.id);
      if (type.id === "unknown") expect(category).toBeUndefined();
      else expect(category, type.id).toBe(deviceCategoryOf(type.needs[0]!));
    }
    expect(deviceCategoryOfType("motion")?.id).toBe("security");
    expect(deviceCategoryOfType("plug")?.id).toBe("switches");
    expect(deviceCategoryOfType("window")?.id).toBe("security");
    expect(deviceCategoryOfType("smart-speaker")?.id).toBe("media");
  });
});
