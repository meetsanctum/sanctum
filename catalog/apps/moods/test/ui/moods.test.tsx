// @vitest-environment jsdom
import type { DeviceInfo, Language, LiveMessage } from "@meetsanctum/app-sdk";
import {
  AppScope,
  LanguageProvider,
  type PageProps,
} from "@meetsanctum/ui-sdk";
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { smartCatalog, smartDefinitions } from "../../src/moods/smart";
import { MoodPage } from "../../src/ui/mood-editor";
import type { Mood } from "../../src/ui/mood-draft";
import { MainPage } from "../../src/ui/pages";
import { RoomMoodsPage } from "../../src/ui/room-moods";
import type { RoomSchedule } from "../../src/ui/schedules";
import { MoodsProvider } from "../../src/ui/state";
import { places as home } from "../moods/home";
import {
  lightDevice,
  lamp,
  desk,
  aurora,
  relax,
  work,
  putBack,
} from "./mood-fixtures";
import {
  brighten,
  button,
  choosePreset,
  inDialog,
  presetName,
  pressInDialog,
  press,
  pressTile,
  typeName,
} from "./mood-controls";
import { fakeClient } from "./support";

// Moods' page for a room's moods, which its main page opens, and the mood
// editor it opens. The moods in a room's row, which run them, are the
// shell's (apps/client).

const places = {
  ...home,
  rooms: home.rooms.filter((room) => room.id === "office"),
};

let root: Root;
let container: HTMLDivElement;
let client: ReturnType<typeof fakeClient>;
const openDevice = vi.fn<PageProps["openDevice"]>();
let moods: Mood[];
// The devices the core answers with.
let devices: DeviceInfo[];
const officeSchedule: RoomSchedule = {
  roomId: "office",
  scheduled: [],
  turnOn: "followSchedule",
  snapshot: null,
};
let refusals: Record<string, string>;
const open = vi.fn();
const back = vi.fn();

function answer(action: string, input: { id?: string }) {
  if (refusals[action]) {
    return Promise.reject(
      Object.assign(new Error("refused"), { code: refusals[action] }),
    );
  }
  switch (action) {
    case "moods.moods":
      return Promise.resolve(moods);
    case "moods.schedules":
      return Promise.resolve([officeSchedule]);
    case "moods.motion":
      return Promise.resolve([]);
    case "moods.deleteMood":
      moods = moods.filter((mood) => mood.id !== input.id);
      return Promise.resolve({ id: input.id });
    case "moods.createMood":
      return Promise.resolve({ ...input, id: "new" });
    case "moods.updateMood":
      return Promise.resolve({ ...input, roomId: "office", smart: null });
    case "moods.orderMoods":
      return Promise.resolve({ moodIds: [] });
    default:
      return Promise.resolve({ switched: 1, failed: [] });
  }
}

async function show(
  Page: ComponentType<PageProps>,
  params: PageProps["params"],
) {
  client = fakeClient();
  client.devices.mockResolvedValue(devices);
  client.places.mockResolvedValue(places);
  client.call.mockImplementation(answer);
  const render = (language: Language) =>
    act(async () => {
      root.render(
        <LanguageProvider language={language}>
          <AppScope client={client}>
            <MoodsProvider>
              <Page
                params={params}
                open={open}
                back={back}
                openSettings={() => {}}
                openDevice={openDevice}
                openHousehold={() => {}}
                openAiModels={() => {}}
                addDevices={() => {}}
              />
            </MoodsProvider>
          </AppScope>
        </LanguageProvider>,
      );
    });
  await render("en");
  return render;
}

const calls = (action: string) =>
  client.call.mock.calls
    .filter(([id]) => id === action)
    .map(([, input]) => input);

async function report(device: DeviceInfo) {
  const listener = client.subscribe.mock.calls.at(-1) as unknown as [
    { message: (message: LiveMessage) => void },
  ];
  await act(async () => {
    listener[0].message({ type: "device", id: device.id, device });
  });
}

beforeEach(() => {
  // Radix's slider measures itself.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  moods = [relax, work];
  devices = [desk, lamp];
  refusals = {};
  openDevice.mockReset();
  open.mockReset();
  back.mockReset();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  vi.unstubAllGlobals();
});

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
    expect(container.querySelector("h1")?.textContent).toBe("Office moods");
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
    moods = [];
    await show(RoomMoodsPage, { placeId: "office" });
    expect(button("New mood")).toBeDefined();
  });

  it("offer none in a room without lights, and say why", async () => {
    moods = [];
    devices = [];
    await show(RoomMoodsPage, { placeId: "office" });
    expect(button("New mood")).toBeUndefined();
    expect(container.textContent).toContain("it has none yet");
  });

  it("leave for a room that went", async () => {
    await show(RoomMoodsPage, { placeId: "attic" });
    expect(back).toHaveBeenCalledTimes(1);
  });
});

describe("the mood editor", () => {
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

  it("edits a tile's colour in the draft and preserves its brightness", async () => {
    const rgb = lightDevice("lamp", "Lamp", { on: true, brightness: 40 });
    const light = rgb.capabilities[0]!;
    if (light.kind === "light") light.features.color = true;
    devices = [rgb];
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
    devices = [...devices, light];
    places.rooms.push(suite);
    try {
      await show(MoodPage, {});
      await typeName("Midnight");
      await press("Icon");
      await press("moon");
      const select = container.querySelector("select")!;
      await act(async () => {
        select.value = suite.id;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await press("Bed");
      await press("Mood gallery");
      await pressInDialog("Cancel");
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
      places.rooms.pop();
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
    expect(container.querySelector('[role="radiogroup"]')).toBeNull();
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
    const bar = [...container.querySelectorAll("header button")].map(
      (each) => each.textContent,
    );
    expect(bar).toEqual(["Cancel", "Save"]);
    const buttons = [...container.querySelectorAll("button")].map(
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
      refusals[action] = "conflict";
      await show(MoodPage, { room: "office", ...(id && { id }) });
      await typeName("Reading");
      await press("Save");

      const alert = container.querySelector('header + [role="alert"]');
      expect(alert?.querySelector("[data-slot=alert-title]")?.textContent).toBe(
        `Couldn't confirm that ${label} was saved`,
      );
      expect(alert?.textContent).toContain(
        "check the room's moods before trying again",
      );
      expect(calls(action)).toHaveLength(1);
      expect(
        container.querySelector<HTMLInputElement>("#mood-name")?.value,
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
    const deskTile = [...container.querySelectorAll("button")].find((each) =>
      each.textContent?.startsWith("Desk"),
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
    expect(container.textContent).toContain("No lights are available");
    await report(lamp);
    expect(toggle.disabled).toBe(false);
  });

  it("reports a partial preview by the switch until the next successful edit", async () => {
    await show(MoodPage, { room: "office", id: "work" });
    client.call.mockResolvedValueOnce({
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
    refusals["moods.previewMood"] = "conflict";
    const render = await show(MoodPage, { room: "office", id: "work" });
    await press("Preview mood");

    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "The lights didn't show the mood",
    );

    await render("de");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Die Lichter haben die Stimmung nicht gezeigt",
    );
    expect(calls("moods.previewMood")).toEqual([
      { roomId: "office", onlyListed: true, lights: work.lights },
    ]);
  });

  it.each(["Preview mood", "Cancel", "Delete"])(
    "keeps a failed restore visible after pressing %s",
    async (action) => {
      await show(MoodPage, { room: "office", id: "work" });
      await press("Preview mood");
      refusals["moods.previewMood"] = "conflict";
      if (action === "Delete") await press("Delete mood");
      await press(action);
      expect(back).not.toHaveBeenCalled();
      expect(calls("moods.deleteMood")).toEqual([]);
      expect(container.querySelector('[role="alert"]')?.textContent).toContain(
        "Couldn't restore the previous light settings",
      );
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
      root.render(null);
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
    client.call.mockReturnValueOnce(pending);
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
      root.render(null);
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
    refusals["moods.deleteMood"] = "conflict";
    await show(MoodPage, { room: "office", id: "relax" });
    await press("Delete mood");
    await press("Delete");
    expect(
      [
        ...container.querySelectorAll(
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
    refusals["moods.updateMood"] = "conflict";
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
    moods = [aurora];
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
