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
} from "../../src/moods/actions.js";
import { activeMood } from "../../src/moods/light-states.js";
import { lightsInRoom } from "../../src/targets.js";
import { MoodPage } from "../../src/ui/mood-editor";
import { MoodsProvider } from "../../src/ui/state";
import { startableHome } from "../moods/core.js";
import { light } from "../moods/home.js";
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

async function editor() {
  const home = startableHome({
    devices: [light("desk", { on: true, brightness: 40 }).device],
  });
  const mood = await home.call(createMood, {
    roomId: "office",
    name: "Reading",
    lights: [
      {
        device: "desk",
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
      default:
        throw new Error(`Unexpected action ${action}`);
    }
  });
  const back = vi.fn();
  await act(async () => {
    root.render(
      <AppScope client={client}>
        <MoodsProvider>
          <MoodPage
            params={{ room: "office", id: mood.id }}
            open={() => {}}
            back={back}
            openSettings={() => {}}
            openDevice={() => {}}
            openHousehold={() => {}}
            openAiModels={() => {}}
            addDevices={() => {}}
          />
        </MoodsProvider>
      </AppScope>,
    );
  });
  const save = async () => {
    const button = [...container.querySelectorAll("button")].find(
      (button) => button.textContent === "Save",
    )!;
    expect(button.disabled).toBe(false);
    await act(async () => button.click());
    expect(back).toHaveBeenCalledTimes(1);
    return (await home.call(listMoods, {}))[0]!;
  };
  return { ...home, mood, save };
}

it("keeps a legacy mood's new-light behavior after renaming it", async () => {
  const { call, state, save, addDevice } = await editor();
  const name = container.querySelector<HTMLInputElement>("#mood-name")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(name, "Evening reading");
    name.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const saved = await save();
  expect(saved.name).toBe("Evening reading");
  expect(saved.includeNewLights).toBeUndefined();
  await addDevice(light("added", { on: true, brightness: 70 }).device);
  expect(activeMood([saved], lightsInRoom(state.devices, "office"))).toBeNull();
  state.commands.length = 0;
  await call(runMood, { id: saved.id });
  expect(state.commands).toContainEqual(
    expect.objectContaining({
      device: "added",
      command: { on: false },
    }),
  );
});

it.each([true, false])(
  "saves an explicit new-light preference of %s",
  async (include) => {
    const { call, state, save, addDevice } = await editor();
    const toggle = container.querySelector<HTMLButtonElement>(
      '[role="switch"][aria-label="Include lights added later"]',
    )!;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    await act(async () => toggle.click());
    if (!include) await act(async () => toggle.click());
    const saved = await save();
    expect(saved.includeNewLights).toBe(include);
    await addDevice(light("added", { on: true, brightness: 70 }).device);
    state.commands.length = 0;
    await call(runMood, { id: saved.id });
    const command = state.commands.find(({ device }) => device === "added");
    if (include) expect(command?.command).toEqual({ on: true, brightness: 40 });
    else expect(command).toBeUndefined();
  },
);
