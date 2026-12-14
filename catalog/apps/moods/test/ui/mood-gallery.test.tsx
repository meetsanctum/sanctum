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
  inDialog,
  presetName,
  pressInDialog,
  press,
  typeName,
} from "./mood-controls";
import { moodPageTest } from "./mood-page-support";

const page = moodPageTest();
const { show, calls, report, back } = page;

describe("the mood gallery", () => {
  it("keeps each preview switch's label and description in its own section", async () => {
    page.data.devices = [];
    await show(MoodPage, { room: "office" });
    await press("Mood gallery");
    const switches = document.querySelectorAll(
      '[role="switch"][aria-label="Preview mood"]',
    );
    expect(switches).toHaveLength(2);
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
      await pressInDialog("Aurora");
      inDialog("Aurora")!.focus();
      expect(document.activeElement).not.toBe(opener);
      if (action === "Escape") {
        await act(async () => {
          document.activeElement!.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
          );
        });
      } else {
        await pressInDialog(action);
      }
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(opener);
    },
  );

  it("stages illustrated presets without turning on the room, and Cancel leaves the draft", async () => {
    await show(MoodPage, { room: "office" });
    expect(
      button("Include lights added later")?.getAttribute("aria-checked"),
    ).toBe("true");
    await press("Include lights added later");
    expect(presetName()).toBeUndefined();
    await press("Mood gallery");
    const gallery = document.querySelector('[role="dialog"]')!;
    expect(
      gallery.querySelectorAll("button[aria-pressed] canvas"),
    ).toHaveLength(smartDefinitions.length);
    expect(gallery.querySelectorAll("h3")).toHaveLength(smartCatalog.length);
    expect(inDialog("Use mood")?.disabled).toBe(true);
    await pressInDialog("Aurora");
    expect(inDialog("Aurora")?.getAttribute("aria-pressed")).toBe("true");
    expect(inDialog("Use mood")?.disabled).toBe(false);
    expect(button("Lamp, 40%")).toBeDefined();
    // The gallery answers for itself: the page's Cancel and Save wait.
    expect(button("Save")?.disabled).toBe(true);
    expect(button("Cancel")?.disabled).toBe(true);
    await pressInDialog("Use mood");
    expect(button("Save")?.disabled).toBe(false);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(presetName()).toBe("Aurora");
    expect(button("Desk")?.getAttribute("aria-pressed")).toBe("false");
    expect(button("Lamp, 70%")).toBeDefined();
    expect(
      button("Include lights added later")?.getAttribute("aria-checked"),
    ).toBe("false");
    await press("Mood gallery");
    expect(inDialog("Aurora")?.getAttribute("aria-pressed")).toBe("true");
    expect(inDialog("Use mood")?.disabled).toBe(true);
    await pressInDialog("Library");
    await pressInDialog("Cancel");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(presetName()).toBe("Aurora");
    expect(button("Lamp, 70%")).toBeDefined();
    expect(back).not.toHaveBeenCalled();
    expect(calls("moods.previewMood")).toEqual([]);
  });

  it("searches every collection and says when no mood matches", async () => {
    await show(MoodPage, { room: "office" });
    await press("Mood gallery");
    const search = document.querySelector<HTMLInputElement>(
      '[role="dialog"] input[type="search"]',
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
    expect(inDialog("Candlelight")).toBeDefined();
    expect(inDialog("Aurora")).toBeUndefined();
    await type("zzz");
    expect(
      document.querySelector('[role="dialog"] [role="status"]')?.textContent,
    ).toBe("No moods match “zzz”");
    await pressInDialog("Clear search");
    expect(inDialog("Aurora")).toBeDefined();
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
      document.querySelector('[role="dialog"] [aria-pressed="true"]'),
    ).toBeNull();
    expect(inDialog("Use mood")?.disabled).toBe(true);
    await pressInDialog("Library");
    await pressInDialog("Use mood");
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
    await pressInDialog("Library");
    await pressInDialog("Preview mood");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: [{ state: { on: false } }, { state: { brightness: 50 } }],
    });
    await pressInDialog("Candlelight");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: [{ state: { on: false } }, { state: { brightness: 32 } }],
    });
    await pressInDialog("Use mood");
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
    await pressInDialog("Library");
    await pressInDialog("Cancel");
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
    await pressInDialog("Library");
    // The report for the preview arrives before the one for its restore.
    await report(lightDevice("lamp", "Lamp", { on: true, brightness: 50 }));
    await pressInDialog("Preview mood");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: putBack,
    });
    await pressInDialog("Cancel");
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
