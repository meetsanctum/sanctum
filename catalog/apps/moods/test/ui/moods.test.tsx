// @vitest-environment jsdom
import { glowOf } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { describe, expect, it } from "vitest";

import { MoodPage } from "../../src/ui/mood-editor";
import { MainPage } from "../../src/ui/pages";
import { RoomMoodsPage } from "../../src/ui/room-moods";
import { lightDevice, lamp, desk, relax, work, putBack } from "./mood-fixtures";
import {
  button,
  pressInDialog,
  press,
  pressTile,
  typeName,
} from "./mood-controls";
import { moodPageTest } from "./mood-page-support";

// Moods' page for a room's moods, which its main page opens, and the mood
// editor it opens. The moods in a room's row, which run them, are the
// shell's (apps/client).
const page = moodPageTest();
const { show, calls, report, openDevice, open, back } = page;

describe("a room's moods", () => {
  it("shows only the mood name while exposing the active state", async () => {
    await show(MainPage, {});
    const active = button("Run Relax in Office")!;
    expect(active.getAttribute("aria-pressed")).toBe("true");
    expect(active.textContent).toBe("Relax");
    expect(active.querySelectorAll("svg")).toHaveLength(1);
  });

  it("are put in order with the arrow keys, and a tap opens the editor", async () => {
    await show(RoomMoodsPage, { placeId: "office" });
    expect(page.container.querySelector("h1")?.textContent).toBe(
      "Office moods",
    );
    await press("New mood");
    expect(open).toHaveBeenLastCalledWith("mood", { room: "office" });

    await act(async () => {
      button("Edit Relax")!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    expect(calls("moods.orderMoods")).toEqual([
      { roomId: "office", moodIds: ["work", "relax"] },
    ]);

    await press("Edit Work");
    expect(open).toHaveBeenLastCalledWith("mood", {
      room: "office",
      id: "work",
    });
    expect(calls("moods.runMood")).toEqual([]);
  });

  it("end with Done beside the title, their way out", async () => {
    await show(RoomMoodsPage, { placeId: "office" });
    await press("Done");
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("offer a first mood in a room with lights", async () => {
    page.data.moods = [];
    await show(RoomMoodsPage, { placeId: "office" });
    expect(button("New mood")).toBeDefined();
  });

  it("offer none in a room without lights, and say why", async () => {
    page.data.moods = [];
    page.data.devices = [];
    await show(RoomMoodsPage, { placeId: "office" });
    expect(button("New mood")).toBeUndefined();
    expect(page.container.textContent).toContain("it has none yet");
  });

  it("leave for a room that went", async () => {
    await show(RoomMoodsPage, { placeId: "attic" });
    expect(back).toHaveBeenCalledTimes(1);
  });
});

describe("the mood editor", () => {
  it("updates the name tile's glow as draft lights change colour, dim and turn off", async () => {
    const rgb = lightDevice("lamp", "Lamp", { on: true, brightness: 40 });
    const light = rgb.capabilities[0]!;
    if (light.kind === "light") light.features.color = true;
    page.data.devices = [rgb];
    await show(MoodPage, { room: "office" });
    const tile = document.querySelector("#mood-name")!.parentElement!;
    const glow = () => tile.style.getPropertyValue("--glow");
    expect(tile.hasAttribute("data-glow")).toBe(true);
    expect(glow()).toBe(glowOf([{ colorTemperature: 370 }]));
    const initial = glow();

    await pressTile("Lamp");
    const [, draft] = openDevice.mock.lastCall!;
    await act(async () =>
      draft!.onCommand({ on: true, hue: 220, saturation: 100 }),
    );
    const colour = [{ hue: 220, saturation: 100 }];
    expect(glow()).toBe(glowOf(colour));
    expect(glow()).not.toBe(initial);
    const bright = glow();

    await act(async () => draft!.onCommand({ brightness: 19 }));
    expect(glow()).toBe(glowOf(colour, true));
    expect(glow()).not.toBe(bright);

    await press("Lamp");
    expect(glow()).toBe("");
    expect(tile.hasAttribute("data-glow")).toBe(false);
    expect(calls("moods.previewMood")).toEqual([]);
  });

  it("edits a tile's colour in the draft and preserves its brightness", async () => {
    const rgb = lightDevice("lamp", "Lamp", { on: true, brightness: 40 });
    const light = rgb.capabilities[0]!;
    if (light.kind === "light") light.features.color = true;
    page.data.devices = [rgb];
    await show(MoodPage, { room: "office" });
    await typeName("Blue hour");
    await pressTile("Lamp");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    const [device, draft] = openDevice.mock.lastCall!;
    expect(device).toBe("lamp");
    expect(draft).toMatchObject({
      capability: "light",
      state: { on: true, brightness: 40 },
    });
    await act(async () =>
      draft!.onCommand({ on: true, hue: 220, saturation: 100 }),
    );
    expect(button("Lamp, 40%")?.getAttribute("data-look")).toBe("lit");
    expect(calls("moods.previewMood")).toEqual([]);
    await press("Save");
    expect(calls("moods.createMood")[0]).toMatchObject({
      lights: [
        { state: { on: true, brightness: 40, hue: 220, saturation: 100 } },
      ],
    });
  });

  it("keeps the name and icon across rooms and the draft when browsing", async () => {
    const suite = { id: "suite", name: "Suite", floorId: null };
    const light = {
      ...lightDevice("bed", "Bed", { on: true, brightness: 55 }),
      roomId: suite.id,
    };
    page.data.devices = [...page.data.devices, light];
    page.places.rooms.push(suite);
    try {
      await show(MoodPage, {});
      await typeName("Midnight");
      await press("Icon");
      await press("moon");
      const select = page.container.querySelector("select")!;
      await act(async () => {
        select.value = suite.id;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await press("Bed");
      await press("Mood gallery");
      await press("Cancel");
      expect(back).not.toHaveBeenCalled();
      await press("Save");
      expect(calls("moods.createMood")).toEqual([
        {
          name: "Midnight",
          preset: null,
          includeNewLights: true,
          icon: "moon",
          roomId: suite.id,
          lights: [
            { device: "bed", capability: "light", state: { on: false } },
          ],
        },
      ]);
    } finally {
      page.places.rooms.pop();
    }
  });

  it("keeps the captured draft when live lights change before the first edit", async () => {
    await show(MoodPage, { room: "office" });
    expect(button("Copy room lighting")).toBeUndefined();
    expect(button("Lamp, 40%")).toBeDefined();
    await report(lightDevice("lamp", "Lamp", { on: true, brightness: 90 }));
    await typeName("Reading");
    await press("Save");
    expect(calls("moods.createMood")[0]).toMatchObject({
      lights: relax.lights,
    });
  });

  it("keeps a saved mood's lighting when the room changes", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    expect(button("Copy room lighting")).toBeUndefined();
    expect(button("Lamp, 100%")).toBeDefined();
    await report(lightDevice("lamp", "Lamp", { on: true, brightness: 20 }));
    expect(button("Lamp, 100%")).toBeDefined();
    expect(button("Undo")).toBeUndefined();
    expect(button("Save")?.disabled).toBe(true);
    expect(calls("moods.previewMood")).toEqual([]);
  });

  it("restores lights that arrive during a preview to their arrival state", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    await press("Preview mood");
    await report(lightDevice("extra", "Extra", { on: true, brightness: 65 }));
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: expect.arrayContaining([
        { device: "extra", capability: "light", state: { on: false } },
      ]),
    });
    await press("Cancel");
    expect(calls("moods.previewMood").at(-1)).toMatchObject({
      lights: expect.arrayContaining([
        {
          device: "extra",
          capability: "light",
          state: { on: true, brightness: 65 },
        },
      ]),
    });
  });

  it("cancels the icon picker with Escape and returns focus without changing the icon", async () => {
    await show(MoodPage, { room: "office" });
    const opener = button("Icon")!;
    const icon = opener.getAttribute("aria-description");
    opener.focus();
    await press("Icon");
    const selected = document.querySelector<HTMLElement>(
      '[role="dialog"] [aria-checked="true"]',
    )!;
    expect(document.activeElement).toBe(selected);
    await act(async () => {
      selected.dispatchEvent(
        new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
      );
    });
    await act(async () => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(opener.getAttribute("aria-description")).toBe(icon);
    expect(document.activeElement).toBe(opener);
  });

  it("captures a new mood from the room's lights as they are", async () => {
    await show(MoodPage, { room: "office" });
    expect(button("Save")?.disabled).toBe(true);
    await typeName(" Reading ");
    expect(page.container.querySelector('[role="radiogroup"]')).toBeNull();
    await press("Icon");
    await press("moon");
    expect(button("Icon")?.getAttribute("aria-description")).toBe("moon");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await press("Save");
    expect(calls("moods.createMood")).toEqual([
      {
        roomId: "office",
        name: "Reading",
        preset: null,
        includeNewLights: true,
        icon: "moon",
        lights: [
          { device: "desk", capability: "light", state: { on: false } },
          {
            device: "lamp",
            capability: "light",
            state: { on: true, brightness: 40 },
          },
        ],
      },
    ]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("has Cancel and Save beside its title, its way out, and Delete at its foot", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    const bar = [...page.container.querySelectorAll("header button")].map(
      (each) => each.textContent,
    );
    expect(bar).toEqual(["Cancel", "Save"]);
    const buttons = [...page.container.querySelectorAll("button")].map(
      (each) => each.textContent,
    );
    expect(buttons.at(-1)).toBe("Delete mood");
  });

  it.each([
    { id: undefined, action: "moods.createMood", label: "the mood" },
    { id: "relax", action: "moods.updateMood", label: "Relax" },
  ])(
    "keeps the draft and explains when $action fails",
    async ({ id, action, label }) => {
      page.data.refusals[action] = "conflict";
      await show(MoodPage, { room: "office", ...(id && { id }) });
      await typeName("Reading");
      await press("Save");

      const alert = page.container.querySelector('header + [role="alert"]');
      expect(alert?.querySelector("[data-slot=alert-title]")?.textContent).toBe(
        `Couldn't confirm that ${label} was saved`,
      );
      expect(alert?.textContent).toContain(
        "check the room's moods before trying again",
      );
      expect(calls(action)).toHaveLength(1);
      expect(
        page.container.querySelector<HTMLInputElement>("#mood-name")?.value,
      ).toBe("Reading");
      expect(button("Save")?.disabled).toBe(false);
      expect(back).not.toHaveBeenCalled();
    },
  );

  it("leaves a new mood's first step on Cancel, adding nothing", async () => {
    await show(MoodPage, { room: "office" });
    await press("Cancel");
    expect(back).toHaveBeenCalledTimes(1);
    expect(calls("moods.createMood")).toEqual([]);
    expect(calls("moods.previewMood")).toEqual([]);
  });

  it("previews the draft on the lights as it changes, and puts them back on cancel", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    expect(button("Save")?.disabled).toBe(true);
    await press("Preview mood");
    expect(calls("moods.previewMood")).toEqual([
      { roomId: "office", onlyListed: true, lights: work.lights },
    ]);

    // Desk off in the draft, and on the lights.
    const deskTile = [...page.container.querySelectorAll("button")].find(
      (each) => each.textContent?.startsWith("Desk"),
    )!;
    expect(deskTile.textContent).toBe("Desk100%");
    await press("Desk");
    expect(calls("moods.previewMood").at(-1)).toEqual({
      roomId: "office",
      onlyListed: true,
      lights: [
        { device: "desk", capability: "light", state: { on: false } },
        {
          device: "lamp",
          capability: "light",
          state: { on: true, brightness: 100 },
        },
      ],
    });
    expect(button("Save")?.disabled).toBe(false);

    await press("Cancel");
    // As the lights were when the preview began, the desk off and coming
    // back at 70%, not as the preview left it.
    expect(calls("moods.previewMood").at(-1)).toEqual({
      roomId: "office",
      onlyListed: true,
      lights: putBack,
    });
    expect(calls("moods.updateMood")).toEqual([]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("keeps preview reversible if every light goes offline", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    const toggle = button("Preview mood")!;
    expect(toggle.getAttribute("role")).toBe("switch");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => toggle.closest("label")!.click());
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await report({ ...lamp, availability: "offline" });
    await report({ ...desk, availability: "offline" });
    expect(toggle.disabled).toBe(false);
    await press("Preview mood");
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(toggle.disabled).toBe(true);
    expect(page.container.textContent).toContain("No lights are available");
    await report(lamp);
    expect(toggle.disabled).toBe(false);
  });

  it("reports a partial preview by the switch until the next successful edit", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    page.client.call.mockResolvedValueOnce({
      switched: 1,
      failed: [{ device: "lamp", capability: "light" }],
    });
    await press("Preview mood");
    const section = button("Preview mood")!.closest("section")!;
    const alert = section.querySelector('[data-slot="alert"][role="alert"]');
    expect(
      alert?.querySelector('[data-slot="alert-title"]')?.textContent,
    ).toContain("Some lights");
    expect(
      alert?.querySelector('[data-slot="alert-description"]')?.textContent,
    ).toContain("Check");
    expect(alert?.querySelector("button")).toBeNull();
    await press("Desk");
    expect(section.querySelector('[role="alert"]')).toBeNull();
  });

  it("says when the preview request fails", async () => {
    page.data.refusals["moods.previewMood"] = "conflict";
    const render = await show(MoodPage, { room: "office", id: "work" });
    await press("Preview mood");

    expect(
      page.container.querySelector('[role="alert"]')?.textContent,
    ).toContain("The lights didn't show the mood");

    await render("de");
    expect(
      page.container.querySelector('[role="alert"]')?.textContent,
    ).toContain("Die Lichter haben die Stimmung nicht gezeigt");
    expect(calls("moods.previewMood")).toEqual([
      { roomId: "office", onlyListed: true, lights: work.lights },
    ]);
  });

  it.each(["Preview mood", "Cancel", "Delete"])(
    "keeps a failed restore visible after pressing %s",
    async (action) => {
      await show(MoodPage, { room: "office", id: "work" });
      await press("Preview mood");
      page.data.refusals["moods.previewMood"] = "conflict";
      if (action === "Delete") {
        await press("Delete mood");
        expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
        await pressInDialog("Delete");
      } else {
        await press(action);
      }
      expect(back).not.toHaveBeenCalled();
      expect(calls("moods.deleteMood")).toEqual([]);
      expect(document.querySelector('[role="alertdialog"]')).toBeNull();
      const alert = page.container.querySelector('[role="alert"]')!;
      expect(alert).not.toBeNull();
      expect(alert.closest('[aria-hidden="true"], [inert]')).toBeNull();
      expect(alert.textContent).toContain(
        "Couldn't restore the previous light settings",
      );
      expect(button("Cancel")?.disabled).toBe(false);
      await press("Cancel");
      expect(back).toHaveBeenCalledTimes(1);
      expect(calls("moods.previewMood").slice(1)).toEqual([
        { roomId: "office", onlyListed: true, lights: putBack },
      ]);
    },
  );

  it("puts the lights back when the page goes mid-preview", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    await press("Preview mood");
    await act(async () => {
      page.root.render(null);
    });
    expect(calls("moods.previewMood")).toEqual([
      { roomId: "office", onlyListed: true, lights: work.lights },
      { roomId: "office", onlyListed: true, lights: putBack },
    ]);
  });

  it("cancels queued draft changes before restoring after an in-flight preview", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    let finish!: () => void;
    const pending = new Promise<{ switched: number; failed: never[] }>(
      (resolve) => {
        finish = () => resolve({ switched: 2, failed: [] });
      },
    );
    page.client.call.mockReturnValueOnce(pending);
    await press("Preview mood");
    await press("Desk");
    await press("Cancel");
    expect(back).not.toHaveBeenCalled();
    expect(calls("moods.previewMood")).toHaveLength(1);
    await act(async () => {
      finish();
    });
    expect(calls("moods.previewMood")).toEqual([
      { roomId: "office", onlyListed: true, lights: work.lights },
      { roomId: "office", onlyListed: true, lights: putBack },
    ]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("keeps a saved preview when the editor unmounts", async () => {
    await show(MoodPage, { room: "office" });
    await typeName("Reading");
    await press("Preview mood");
    await press("Save");
    await act(async () => {
      page.root.render(null);
    });
    expect(calls("moods.previewMood")).toEqual([
      { roomId: "office", onlyListed: true, lights: relax.lights },
    ]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("deletes a mood once asked twice, and leaves once", async () => {
    await show(MoodPage, { room: "office", id: "relax" });
    await press("Delete mood");
    expect(calls("moods.deleteMood")).toEqual([]);
    await press("Delete");
    expect(calls("moods.deleteMood")).toEqual([{ id: "relax" }]);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("says when deleting fails, and stays", async () => {
    page.data.refusals["moods.deleteMood"] = "conflict";
    await show(MoodPage, { room: "office", id: "relax" });
    await press("Delete mood");
    await press("Delete");
    expect(
      [
        ...page.container.querySelectorAll(
          '[role="alert"] [data-slot=alert-title], [role="alert"] [data-slot=alert-description]',
        ),
      ].map((line) => line.textContent),
    ).toEqual([
      "Couldn't confirm that Relax was deleted",
      "Close Moods and reopen it to check the room's moods before trying again.",
    ]);
    expect(back).not.toHaveBeenCalled();
  });
});
