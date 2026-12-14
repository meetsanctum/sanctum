import type {
  AppInfo,
  CapabilityInfo,
  DeviceInfo,
  DeviceType,
  EntityInfo,
  MediaFeatures,
  MediaState,
  Places,
  RoomSectionInfo,
} from "@meetsanctum/app-sdk";

export function copyWithoutScreenReaderText(element: Element) {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(".sr-only").forEach((hidden) => hidden.remove());
  return copy;
}

/**
 * A room's line at the end of its page's top bar, as a screen reader says
 * each part: a button by its name, the temperature alone by its words. Null
 * while the room has no line.
 */
export function roomStatusSaid(container: Element) {
  const status = container.querySelector("[data-slot=room-status]");
  if (!status) return null;
  return [...status.children].map((part) =>
    part instanceof HTMLButtonElement
      ? part.getAttribute("aria-label")
      : part.textContent,
  );
}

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
  zones: [],
  rooms: [
    { id: "office", name: "Office", floorId: null },
    { id: "hall", name: "Hall", floorId: null },
    { id: "attic", name: "Attic", floorId: null },
  ],
};

export function light(
  id: string,
  name: string,
  roomId: string | null,
  on: boolean | null,
): DeviceInfo {
  const state = on === null ? null : { on, brightness: 40 };
  return {
    id,
    name,
    driverName: name,
    type: "light",
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId,
    availability: "online",
    lastSeenAt: null,
    firmware: null,
    probe: false,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    ownType: "light",
    leftAt: null,
    problem: null,
    capabilities: [
      {
        id: "light",
        kind: "light",
        features: { brightness: true, colorTemperature: null, color: false },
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
export const plugOn = (on: boolean | null): DeviceInfo => ({
  ...light("plug", "Kettle", "office", on),
  type: "switch",
  capabilities: [
    {
      id: "power",
      kind: "switch",
      features: {},
      state: on === null ? null : { on },
      observed: on === null ? null : { on },
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    },
  ],
});
export const plug = plugOn(true);
export const lamp = light("lamp", "Lamp", "office", true);
export const hallLight = light("hall-light", "Ceiling", "hall", false);
export const loose = light("loose", "Loose", null, false);

const moodsSection: RoomSectionInfo = {
  id: "moods.room",
  title: "Moods",
  entityType: "mood",
  kind: "tiles",
  order: 200,
  press: { action: "moods.runMood" },
};
const app = (id: string, name: string, section: RoomSectionInfo): AppInfo => ({
  id,
  name,
  version: "0.1.0",
  icon: { glyph: "sparkles", color: "ember" },
  pages: ["room"],
  permissions: [],
  requests: [],
  state: "running",
  settings: null,
  provides: {
    entities: [],
    widgets: [],
    roomSections: [section],
    devicePages: [],
  },
});
export const moods = app("sanctum.moods", "Moods", moodsSection);
// More apps' sections, whose tiles come after Moods' in the row by their
// weight, ties by app id.
export const spots = app("test.spots", "Spots", {
  ...moodsSection,
  id: "spots.room",
  title: "Spots",
  entityType: "spots.spot",
  order: 400,
  press: { action: "spots.use" },
});
export const alarms = app("test.alarms", "Alarms", {
  ...spots.provides.roomSections[0]!,
  id: "alarms.room",
  title: "Alarms",
  entityType: "alarms.alarm",
  order: 500,
  press: { action: "alarms.arm" },
});
export const awnings = app("test.awnings", "Awnings", {
  ...alarms.provides.roomSections[0]!,
  id: "awnings.room",
  title: "Awnings",
  entityType: "awnings.awning",
});

export const entity = (
  appId: string,
  type: string,
  key: string,
  state: Record<string, unknown>,
): EntityInfo => ({
  app: appId,
  key,
  type,
  name: String(state.name),
  state: { icon: "sun", order: 0, active: false, input: { id: key }, ...state },
  updatedAt: "2026-10-29T10:00:00.000Z",
});
export const relax = entity("sanctum.moods", "mood", "relax", {
  placeId: "office",
  name: "Relax",
  icon: "armchair",
  order: 0,
  active: true,
});
export const work = entity("sanctum.moods", "mood", "work", {
  placeId: "office",
  name: "Work",
  icon: "briefcase",
  order: 1,
});

// A climate sensor in a room, as Zigbee brings one: a reading for each
// measure.
export function sensor(
  id: string,
  roomId: string | null,
  temperature: number,
  // Null for one that reads only a temperature, such as one on a pipe.
  humidity: number | null,
  availability: DeviceInfo["availability"] = "online",
): DeviceInfo {
  const reading = (measure: "temperature" | "humidity", value: number) => ({
    id: measure,
    kind: "sensor" as const,
    features: { measures: measure },
    state: { value },
    observed: { value },
    desired: null,
    sync: "synced" as const,
    setBy: null,
    changedAt: null,
    readingError: false,
  });
  return {
    ...light(id, `${id} sensor`, roomId, false),
    type: "sensor",
    availability,
    battery: 87,
    capabilities: [
      reading("temperature", temperature),
      ...(humidity === null ? [] : [reading("humidity", humidity)]),
    ],
  };
}

// A contact sensor in a room: open, closed, or yet to say (null), and when
// that last changed.
export function contactSensor(
  id: string,
  name: string,
  roomId: string | null,
  open: boolean | null,
  changedAt: string | null = null,
): DeviceInfo {
  const state = open === null ? null : { open };
  return {
    ...light(id, name, roomId, false),
    type: "contact",
    ownType: "contact",
    battery: 95,
    capabilities: [
      {
        id: "contact",
        kind: "contact",
        features: {},
        state,
        observed: state,
        desired: null,
        sync: "synced",
        setBy: null,
        changedAt,
        readingError: false,
      },
    ],
  };
}

export const capability = (
  id: string,
  kind: "sensor" | "motion",
  features: object,
  state: object | null,
  changedAt: string | null = null,
) =>
  ({
    id,
    kind,
    features,
    state,
    observed: state,
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt,
    readingError: false,
  }) as CapabilityInfo;

// A Hue motion sensor: motion, temperature and light level.
export function motionSensor(
  id: string,
  roomId: string | null,
  motion: { motion: boolean; minutesAgo: number } | null,
  readings: { temperature?: number; illuminance?: number } = {},
  availability: DeviceInfo["availability"] = "online",
): DeviceInfo {
  return {
    id,
    name: `${id} motion sensor`,
    driverName: "SML001",
    type: "motion",
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId,
    availability,
    lastSeenAt: null,
    firmware: null,
    probe: false,
    identify: false,
    battery: 87,
    batteryLow: null,
    shownAs: null,
    ownType: "motion",
    leftAt: null,
    problem: null,
    capabilities: [
      capability(
        "occupancy",
        "motion",
        {
          sensitivity: null,
          clearAfter: null,
          indicator: false,
        },
        motion && { motion: motion.motion },
        motion &&
          new Date(Date.now() - motion.minutesAgo * 60_000).toISOString(),
      ),
      ...Object.entries(readings).map(([measure, value]) =>
        capability(measure, "sensor", { measures: measure }, { value }),
      ),
    ],
  };
}

export function climate(
  id: string,
  roomId: string,
  temperature: number,
  humidity: number,
) {
  return {
    ...motionSensor(id, roomId, null),
    name: `${id} sensor`,
    capabilities: [
      capability(
        "temperature",
        "sensor",
        { measures: "temperature" },
        { value: temperature },
      ),
      capability(
        "humidity",
        "sensor",
        { measures: "humidity" },
        { value: humidity },
      ),
    ],
  };
}

/** A media player with what it can do and what it is doing, as the core shows it. */
export function mediaPlayer(
  id: string,
  name: string,
  roomId: string | null,
  state: MediaState | null,
  features: Partial<MediaFeatures> = {},
  type: DeviceType = "media-player",
): DeviceInfo {
  return {
    ...light(id, name, roomId, false),
    type,
    capabilities: [
      {
        id: "player",
        kind: "media",
        features: {
          power: true,
          playback: ["play", "pause", "stop", "next", "previous", "seek"],
          volume: "steps",
          mute: false,
          ...features,
        },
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
