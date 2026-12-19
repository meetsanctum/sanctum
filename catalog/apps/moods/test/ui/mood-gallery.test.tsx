// @vitest-environment jsdom
import { act } from "react";
import { describe, expect, it } from "vitest";

import { smartCatalog, smartDefinitions } from "../../src/moods/smart";
import { MoodPage } from "../../src/ui/mood-editor";
import { lightDevice, aurora, work, putBack } from "./mood-fixtures";
import {
  brighten,
  button,
  choosePreset,
  presetName,
  press,
  typeName,
} from "./mood-controls";
import { moodPageTest } from "./mood-page-support";

const page = moodPageTest();
const { show, calls, report, back } = page;

describe("the mood gallery", () => {
  it("keeps the gallery's preview switch's label and description in its own section", async () => {
    page.data.devices = [];
    await show(MoodPage, { room: "office" });
    await press("Mood gallery");
    const switches = document.querySelectorAll(
      '[role="switch"][aria-label="Preview mood"]',
    );
    expect(switches).toHaveLength(1);
    for (const control of switches) {
      const section = control.closest("section")!;
      const labelId = section.getAttribute("aria-labelledby")!;
      const descriptionId = control.getAttribute("aria-describedby")!;
      for (const id of [labelId, descriptionId]) {
        const targets = [...document.querySelectorAll("[id]")].filter(
          (element) => element.id === id,
        );
        expect(targets).toHaveLength(1);
        expect(section.contains(targets[0]!)).toBe(true);
      }
      expect(document.getElementById(labelId)?.textContent).toBe(
        "Preview mood",
      );
      expect(document.getElementById(descriptionId)?.textContent).toBe(
        "No lights are available to preview this mood.",
      );
    }
  });

  it.each(["Cancel", "Use mood", "Escape"])(
    "returns focus to Mood gallery after %s",
    async (action) => {
      await show(MoodPage, { room: "office" });
      const opener = button("Mood gallery")!;
      opener.focus();
      await press("Mood gallery");
      await press("Aurora");
      button("Aurora")!.focus();
      expect(document.activeElement).not.toBe(opener);
      if (action === "Escape") {
        await act(async () => {
          document.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          );
        });
      } else {
        await press(action);
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(
        document.querySelector('section[aria-label="Mood gallery"]'),
      ).toBeNull();
      // The editor comes back under the bar, its Mood gallery focused.
      expect(document.activeElement).toBe(button("Mood gallery"));
    },
  );

  it("stages presets without turning on the room, and Cancel leaves the draft", async () => {
    await show(MoodPage, { room: "office" });
    expect(
      button("Include lights added later")?.getAttribute("aria-checked"),
    ).toBe("true");
    await press("Include lights added later");
    expect(presetName()).toBeUndefined();
    await press("Mood gallery");
    const gallery = document.querySelector(
      'section[aria-label="Mood gallery"]',
    )!;
    expect(
      gallery.querySelectorAll("button[aria-pressed][data-glow]"),
    ).toHaveLength(smartDefinitions.length);
    expect(gallery.querySelector("canvas")).toBeNull();
    expect(gallery.querySelectorAll("h3")).toHaveLength(smartCatalog.length);
    expect(button("Use mood")?.disabled).toBe(true);
    await press("Aurora");
    expect(button("Aurora")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Use mood")?.disabled).toBe(false);
    // The gallery has the page: its bar has Cancel and Use mood, no Save,
    // and the editor's lights wait under it.
    expect(document.querySelector("h1")?.textContent).toBe("Mood gallery");
    expect(button("Save")).toBeUndefined();
    expect(button("Lamp, 40%")).toBeUndefined();
    await press("Use mood");
    expect(button("Save")?.disabled).toBe(false);
    expect(
      document.querySelector('section[aria-label="Mood gallery"]'),
    ).toBeNull();
    expect(presetName()).toBe("Aurora");
    expect(button("Desk")?.getAttribute("aria-pressed")).toBe("false");
    expect(button("Lamp, 70%")).toBeDefined();
    expect(
      button("Include lights added later")?.getAttribute("aria-checked"),
    ).toBe("false");
    await press("Mood gallery");
    expect(button("Aurora")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Use mood")?.disabled).toBe(true);
    await press("Library");
    await press("Cancel");
    expect(
      document.querySelector('section[aria-label="Mood gallery"]'),
    ).toBeNull();
    expect(presetName()).toBe("Aurora");
    expect(button("Lamp, 70%")).toBeDefined();
    expect(back).not.toHaveBeenCalled();
    expect(calls("moods.previewMood")).toEqual([]);
  });

  it("searches every collection and says when no mood matches", async () => {
    await show(MoodPage, { room: "office" });
    await press("Mood gallery");
    const search = document.querySelector<HTMLInputElement>(
      'section[aria-label="Mood gallery"] input[type="search"]',
    )!;
    expect(search.getAttribute("aria-label")).toBe(
      `Search ${smartDefinitions.length} moods`,
    );
    const type = async (text: string) => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!;
      await act(async () => {
        setValue.call(search, text);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    };
    await type("candle");
    expect(button("Candlelight")).toBeDefined();
    expect(button("Aurora")).toBeUndefined();
    await type("zzz");
    expect(
      document.querySelector(
        'section[aria-label="Mood gallery"] [role="status"]',
      )?.textContent,
    ).toBe("No moods match “zzz”");
    await press("Clear search");
    expect(button("Aurora")).toBeDefined();
    await type("candle");
    search.focus();
    const escape = () =>
      act(async () => {
        search.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        );
      });
    await escape();
    expect(search.value).toBe("");
    expect(document.activeElement).toBe(search);
    expect(
      document.querySelector('section[aria-label="Mood gallery"]'),
    ).not.toBeNull();
    expect(button("Aurora")).toBeDefined();
    await escape();
    expect(
      document.querySelector('section[aria-label="Mood gallery"]'),
    ).toBeNull();
  });
});

describe("presets", () => {
  it("says the mood is based on its preset after a change, and choosing it again puts it back", async () => {
    await show(MoodPage, { room: "office" });
    await choosePreset("Library");
    expect(presetName()).toBe("Library");
    await brighten();
    expect(button("Lamp, 51%")).toBeDefined();
    expect(presetName()).toBe("Based on Library");
    await typeName("Reading");
    await press("Icon");
    await press("moon");
    await press("Mood gallery");
    expect(
      document.querySelector(
        'section[aria-label="Mood gallery"] [aria-pressed="true"]',
      ),
    ).toBeNull();
    expect(button("Use mood")?.disabled).toBe(true);
    await press("Library");
    await press("Use mood");
    expect(presetName()).toBe("Library");
    expect(button("Lamp, 50%")).toBeDefined();
    await press("Save");
    expect(calls("moods.createMood")[0]).toMatchObject({
      name: "Reading",
      icon: "moon",
      preset: "late-night-library-warm-corners",
    });
  });

  it("keeps the chosen preset, and the gallery open to another, after a failed save", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    await choosePreset("Candlelight");
    page.data.refusals["moods.updateMood"] = "conflict";
    await press("Save");
    expect(calls("moods.updateMood")[0]).toMatchObject({
      preset: "candlelight",
    });
    expect(presetName()).toBe("Candlelight");
    expect(button("Mood gallery")?.disabled).toBe(false);
    expect(button("Save")?.disabled).toBe(false);
  });

  it("previews more than one choice in place and keeps preview on through Use mood", async () => {
    await show(MoodPage, { room: "office" });
    await press("Mood gallery");
    await press("Library");
    await press("Preview mood");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: [{ state: { on: false } }, { state: { brightness: 50 } }],
    });
    await press("Candlelight");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: [{ state: { on: false } }, { state: { brightness: 32 } }],
    });
    await press("Use mood");
    expect(calls("moods.previewMood")).toHaveLength(2);
    expect(button("Preview mood")?.getAttribute("aria-checked")).toBe("true");
    expect(calls("moods.createMood")).toEqual([]);
    await press("Save");
    expect(calls("moods.createMood")[0]).toMatchObject({
      name: "Candlelight",
      icon: "flame",
      preset: "candlelight",
      includeNewLights: true,
    });
    expect(calls("moods.previewMood")).toHaveLength(2);
  });

  it("cancels back to the draft that was previewing and then restores the room", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    await press("Preview mood");
    await press("Mood gallery");
    await press("Library");
    await press("Cancel");
    expect(button("Preview mood")?.getAttribute("aria-checked")).toBe("true");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: work.lights,
    });
    expect(button("Save")?.disabled).toBe(true);
    await press("Cancel");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: putBack,
    });
  });

  it("keeps Preview mood off after switching it off in the gallery, with the room restored", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    await press("Preview mood");
    await press("Mood gallery");
    await press("Library");
    // The report for the preview arrives before the one for its restore.
    await report(lightDevice("lamp", "Lamp", { on: true, brightness: 50 }));
    await press("Preview mood");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: putBack,
    });
    await press("Cancel");
    expect(button("Preview mood")?.getAttribute("aria-checked")).toBe("false");
    const sent = calls("moods.previewMood").length;
    await press("Cancel");
    expect(calls("moods.previewMood")).toHaveLength(sent);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("edits a saved assignment in place with the same name, slider and device controls", async () => {
    page.data.moods = [aurora];
    await show(MoodPage, { room: "office", id: "aurora" });
    expect(button("Mood gallery")?.disabled).toBe(false);
    expect(presetName()).toBe("Aurora");
    expect(button("Save")?.disabled).toBe(true);
    await typeName("My sky");
    await press("Lamp");
    await brighten();
    await press("Save");
    expect(calls("moods.updateMood")[0]).toMatchObject({
      id: "aurora",
      name: "My sky",
      preset: "aurora",
      includeNewLights: true,
      lights: [
        { device: "desk", state: { on: true, brightness: 71 } },
        { device: "lamp", state: { on: false } },
      ],
    });
  });
});
