import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";

import type { Mood } from "../../src/ui/mood-draft";

export const places: Places = {
  home: {
    name: "Home",
    timeZone: "UTC",
    temperatureUnit: "celsius",
    currency: "CHF",
    hourCycle: "24h",
    language: "en",
  },
  floors: [],
  rooms: [{ id: "office", name: "Office", floorId: null }],
  zones: [{ id: "upstairs", name: "Upstairs", roomIds: ["office"] }],
};

export const remote: DeviceInfo = {
  id: "remote",
  name: "Office button",
  driverName: "Wireless mini switch",
  type: "button",
  driver: "sanctum.zigbee",
  manufacturer: "Aqara",
  model: "WXKG11LM",
  roomId: "office",
  availability: "online",
  lastSeenAt: null,
  firmware: null,
  probe: false,
  identify: false,
  battery: null,
  batteryLow: null,
  shownAs: null,
  ownType: "button",
  leftAt: null,
  problem: null,
  capabilities: [
    {
      id: "button",
      kind: "button",
      features: { actions: ["single", "double", "hold"], holds: ["hold"] },
      state: null,
      observed: null,
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ],
};

export const evening: Mood = {
  id: "evening",
  roomId: "office",
  name: "Evening",
  icon: "armchair",
  smart: null,
  lights: [],
};

// An office dimmer, a Hue dimmer switch gen 1, and the lights it can
// choose from: two in the office, one that cannot dim, and one in the
// living room.
export const dimmer: DeviceInfo = {
  ...remote,
  id: "dimmer",
  name: "Office dimmer",
  driverName: "Hue dimmer switch",
  model: "RWL021",
  capabilities: [
    {
      id: "button",
      kind: "button",
      features: {
        actions: ["on", "up", "down", "off"].flatMap((each) => [
          `${each}_press`,
          `${each}_hold`,
        ]),
        holds: ["on_hold", "up_hold", "down_hold", "off_hold"],
      },
      state: null,
      observed: null,
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ],
};

function light(
  id: string,
  name: string,
  roomId: string,
  state: { on: boolean; brightness?: number },
  brightness = true,
): DeviceInfo {
  return {
    ...remote,
    id,
    name,
    roomId,
    capabilities: [
      {
        id: "light",
        kind: "light",
        features: { brightness, colorTemperature: null, color: false },
        state,
        observed: state,
        desired: null,
        sync: "synced",
        setBy: null,
        changedAt: null,
        readingError: false,
      },
    ],
  };
}

export const lights = [
  light("desk", "Desk lamp", "office", { on: true, brightness: 45 }),
  light("ceiling", "Office light", "office", { on: true, brightness: 80 }),
  light("shelf", "Shelf", "office", { on: false }, false),
  light("floor", "Floor lamp", "living", { on: false, brightness: 100 }),
];
export const home: Places = {
  ...places,
  rooms: [
    { id: "living", name: "Living room", floorId: null },
    ...places.rooms,
  ],
};
