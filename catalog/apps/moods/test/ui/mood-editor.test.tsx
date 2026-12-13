// @vitest-environment jsdom
import { AppScope } from "@meetsanctum/ui-sdk";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  createMood,
  listMoods,
  runMood,
  updateMood,
} from "../../src/moods/actions";
import { assignSmartMood } from "../../src/moods/smart-actions";
import { MoodPage } from "../../src/ui/mood-editor";
import { MoodsProvider } from "../../src/ui/state";
import { startableHome } from "../moods/core";
import { light } from "../moods/home";
import { brighten, button, press, typeName } from "./mood-controls";
import { fakeClient } from "./support";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function editor(smart = false, copy = false) {
  const home = startableHome({
    devices: [
      light("desk", { on: true, brightness: 80 }).device,
      light("lamp", { on: true, brightness: 40 }).device,
    ],
  });
  const mood = smart
    ? await home.call(assignSmartMood, {
        roomId: "office",
        definitionId: "aurora",
        off: [
          { device: "lamp", capability: "light" },
          { device: "away", capability: "light" },
        ],
      })
    : await home.call(createMood, {
        roomId: "office",
        name: "Reading",
        lights: [
          {
            device: "desk",
            capability: "light",
            state: { on: true, brightness: 80 },
          },
          {
            device: "lamp",
            capability: "light",
            state: { on: true, brightness: 40 },
          },
        ],
      });
  const client = fakeClient();
  client.places.mockResolvedValue(home.state.places);
  client.devices.mockResolvedValue(home.state.devices);
  client.call.mockImplementation(async (action, input) => {
    switch (action) {
      case "moods.moods":
        return home.call(listMoods, {});
      case "moods.schedules":
      case "moods.motion":
        return [];
      case "moods.updateMood":
        return home.call(updateMood, input);
      case "moods.createMood":
        return home.call(createMood, input);
      case "moods.previewMood":
        return { switched: 2, failed: [] };
      default:
        throw new Error(`Unexpected action ${action}`);
    }
  });
  await act(async () =>
    root.render(
      <AppScope client={client}>
        <MoodsProvider>
          <MoodPage
            params={{
              room: "office",
              ...(copy ? { copy: mood.id } : { id: mood.id }),
            }}
            open={() => {}}
            back={() => {}}
            openSettings={() => {}}
            openDevice={() => {}}
            openHousehold={() => {}}
            openAiModels={() => {}}
            addDevices={() => {}}
          />
        </MoodsProvider>
      </AppScope>,
    ),
  );
  const previews = () =>
    client.call.mock.calls
      .filter(([action]) => action === "moods.previewMood")
      .map(([, input]) => input);
  return { ...home, mood, previews };
}

it.each([false, true])(
  "keeps absent smart exclusions when saving a mood (copy: %s)",
  async (copy) => {
    const home = await editor(true, copy);
    await typeName("My sky");
    await press("Save");
    const saved = (await home.call(listMoods, {})).find(
      (m) => m.name === "My sky",
    )!;
    expect(saved.smart).toBeNull();
    expect(saved.includeNewLights).toBe(true);
    for (const device of ["lamp", "away"]) {
      expect(saved.lights.filter((l) => l.device === device)).toEqual([
        { device, capability: "light", state: { on: false } },
      ]);
    }
    await home.addDevice(light("away", { on: true, brightness: 100 }).device);
    home.state.commands.length = 0;
    await home.call(runMood, { id: saved.id });
    expect(home.state.commands).toContainEqual(
      expect.objectContaining({
        device: "away",
        command: { on: false },
      }),
    );
  },
);

function slider() {
  const slider = container.querySelector<HTMLElement>('[data-slot="slider"]')!;
  vi.spyOn(slider, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: 99,
    height: 20,
    right: 99,
    bottom: 20,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  let captured = false;
  slider.setPointerCapture = () => {
    captured = true;
  };
  slider.hasPointerCapture = () => captured;
  slider.releasePointerCapture = () => {
    captured = false;
  };
  return slider;
}

async function pointer(
  target: HTMLElement,
  type: string,
  value: number,
  pointerType: string,
) {
  await act(async () => {
    const event = new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: value - 1,
      button: 0,
    });
    Object.assign(event, { pointerId: 1, pointerType });
    target.dispatchEvent(event);
  });
}

it.each(["mouse", "touch"])(
  "commits a %s brightness drag with light ratios and previews only on release",
  async (pointerType) => {
    const home = await editor();
    await press("Preview mood");
    expect(home.previews()).toHaveLength(1);
    const track = slider();
    const level = () =>
      container.querySelector('[role="slider"]')?.getAttribute("aria-valuenow");
    await pointer(track, "pointerdown", 80, pointerType);
    await pointer(track, "pointermove", 40, pointerType);
    expect(level()).toBe("40");
    expect(button("desk, 40%")).toBeDefined();
    expect(button("lamp, 20%")).toBeDefined();
    expect(home.previews()).toHaveLength(1);
    expect(button("Save")?.disabled).toBe(true);
    await pointer(track, "pointermove", 60, pointerType);
    expect(level()).toBe("60");
    expect(button("lamp, 30%")).toBeDefined();
    expect(home.previews()).toHaveLength(1);
    await pointer(track, "pointerup", 60, pointerType);
    expect(level()).toBe("60");
    expect(home.previews()).toHaveLength(2);
    expect(home.previews().at(-1)).toMatchObject({
      lights: [
        { device: "desk", state: { on: true, brightness: 60 } },
        { device: "lamp", state: { on: true, brightness: 30 } },
      ],
    });
    await press("Save");
    expect((await home.call(listMoods, {}))[0]?.lights).toMatchObject([
      { device: "desk", state: { on: true, brightness: 60 } },
      { device: "lamp", state: { on: true, brightness: 30 } },
    ]);
  },
);

it("discards a cancelled drag and accepts the next keyboard change", async () => {
  const home = await editor();
  await press("Preview mood");
  const track = slider();
  await pointer(track, "pointerdown", 80, "touch");
  await pointer(track, "pointermove", 40, "touch");
  expect(button("desk, 40%")).toBeDefined();
  await pointer(track, "pointercancel", 40, "touch");
  track.releasePointerCapture(1);
  expect(button("desk, 80%")).toBeDefined();
  expect(button("lamp, 40%")).toBeDefined();
  expect(button("Save")?.disabled).toBe(true);
  expect(home.previews()).toHaveLength(1);
  await brighten();
  expect(button("desk, 81%")).toBeDefined();
  expect(home.previews()).toHaveLength(2);
});
