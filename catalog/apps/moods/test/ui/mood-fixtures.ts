import type { DeviceInfo, LightState } from "@meetsanctum/app-sdk";
import type { Mood } from "../../src/ui/mood-draft";
import { light } from "../moods/home";

export function lightDevice(
  id: string,
  name: string,
  state: LightState,
): DeviceInfo {
  return { ...light(id, state).device, name, driverName: name };
}

export const lamp = lightDevice("lamp", "Lamp", { on: true, brightness: 40 });
export const desk = lightDevice("desk", "Desk", { on: false, brightness: 70 });

export const relax: Mood = {
  id: "relax",
  roomId: "office",
  name: "Relax",
  icon: "armchair",
  smart: null,
  lights: [
    { device: "desk", capability: "light", state: { on: false } },
    {
      device: "lamp",
      capability: "light",
      state: { on: true, brightness: 40 },
    },
  ],
};
export const work: Mood = {
  id: "work",
  roomId: "office",
  name: "Work",
  icon: "briefcase",
  smart: null,
  lights: [
    {
      device: "desk",
      capability: "light",
      state: { on: true, brightness: 100 },
    },
    {
      device: "lamp",
      capability: "light",
      state: { on: true, brightness: 100 },
    },
  ],
};

// What puts the office back after a preview: the desk off and coming back
// at 70%, the lamp on at 40%.
export const putBack = [
  {
    device: "desk",
    capability: "light",
    state: { on: false, brightness: 70 },
  },
  { device: "lamp", capability: "light", state: { on: true, brightness: 40 } },
];

export const aurora: Mood = {
  id: "aurora",
  roomId: "office",
  name: "Aurora",
  icon: "sparkles",
  lights: [],
  smart: { definition: "aurora", brightness: 70, off: [] },
};
