import {
  deviceTypes,
  deviceTypeTraits,
  maintenanceOf,
  pressParts,
  type CapabilityInfo,
  type DeviceInfo,
  type Language,
  type Places,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import { homeClock, type HomeClock } from "@meetsanctum/app-sdk/clock";
import {
  buttonLabel,
  lightColour,
  pressLabel,
  pressPhrase,
  type Tile,
} from "@meetsanctum/ui-sdk";

import { appBriefWord, leadingAppWord, type AppBrief } from "./app-status";
import { contactText } from "./contact";
import { deviceTypeIcon } from "./device-type-icons";
import {
  isMedia,
  isPlaying,
  mediaTileText,
  showsPicture,
  type Media,
} from "./media";
import { motionText } from "./motion";
import { readingsOf } from "./readings";
import {
  isThermostat,
  thermostatTile,
  type ThermostatTile,
} from "./thermostat";
import { tileWords } from "./tile-words";

// The home's lights, switches, remotes and sensors as tiles: one tile for
// each light, switch, button, motion sensor, contact sensor, thermostat or
// media player a device has (thermostat.ts builds the thermostat tiles),
// and one for each device with sensors. Each tile shows what the core
// shows: a command waiting for the device as it will be, a colour held
// for a light that is off, a device that did not answer, and one that is
// offline or not paired any more. A remote's
// shows its latest press for a few seconds; a sensor's its readings, in the
// unit the home shows temperatures in; a motion sensor's whether it sees
// motion, or for how long it has not; a contact sensor's whether it is open,
// and for how long; a media player's the picture of what it plays and
// what it is. A remote or sensor on a battery gone quiet says "Not
// heard from" (maintenance.ts), not what it said days ago.

type TileWords = (typeof tileWords)[Language];

export const tileKey = (device: string, capability: string) =>
  `${device}/${capability}`;

// What a tile says under its name. A command on its way shows as it will be,
// with no word for the wait, since most land before a word could be read and
// it would only flash; a device that missed the last command says so until
// it answers; a colour or brightness held for a light that is off waits for
// it to turn on.
function statusOf(words: TileWords, capability: Switchable, onText: string) {
  const on = capability.state?.on === true;
  const shown = on ? onText : words.off;
  switch (capability.sync) {
    case "conflict":
      return words.notResponding;
    case "held": {
      const brightness =
        capability.kind === "light"
          ? capability.desired?.brightness
          : undefined;
      return brightness === undefined
        ? words.heldColour
        : words.heldLevel(brightness);
    }
    default:
      return shown;
  }
}

// What a tile says of a device that doesn't answer: one its network no
// longer has, as after a reset, is not paired any more.
const offline = (words: TileWords, device: DeviceInfo) =>
  device.leftAt === null ? words.offline : words.notPaired;

/**
 * How many of the tiles are on, leaving out what stays on, as a fridge:
 * being on says nothing of it. A machine whose plug measures counts only
 * while it runs.
 */
export function onCount(
  tiles: readonly Tile[],
  devices: readonly DeviceInfo[],
) {
  const alwaysOn = new Set(
    devices
      .filter((device) => deviceTypeTraits(device.type).alwaysOn)
      .map((device) => device.id),
  );
  const machines = new Set(
    devices.filter(canShowCycle).map((device) => device.id),
  );
  return tiles.filter(
    (tile) =>
      tile.on &&
      !alwaysOn.has(tile.deviceId) &&
      (!machines.has(tile.deviceId) || tile.look === "on"),
  ).length;
}

export type DeviceTile = ThermostatTile & {
  driverStatus?: AppBrief;
  groupedButtonStatus?: string;
  powerUnknown?: true;
  commandConflict?: true;
  /** When a washing machine, a dryer or a dishwasher said Finished, for its page. */
  finishedAt?: string;
};

// What a set of tiles says when none answers because the apps that bring
// them aren't running: those apps' word, the furthest along first where they
// differ, as "Updating" over "Restarting". Nothing while any answers, or any
// is simply offline.
export function appWordOf(language: Language, tiles: readonly DeviceTile[]) {
  if (tiles.length === 0 || !tiles.every((tile) => tile.disabled)) return;
  return leadingAppWord(
    language,
    tiles.map((tile) => tile.driverStatus),
  );
}

// A capability a tile switches: a light or a switch.
type Switchable = Extract<CapabilityInfo, { kind: "light" | "switch" }>;

export const isSwitchable = (
  capability: CapabilityInfo,
): capability is Switchable =>
  capability.kind === "light" || capability.kind === "switch";

type LightTile = DeviceTile & {
  supportsBrightness?: boolean;
  supportsColour?: boolean;
  supportsWhite?: boolean;
};

export const supportsBrightness = (tile: LightTile) =>
  tile.supportsBrightness ?? tile.dims;

export const supportsColour = (tile: LightTile) => tile.supportsColour === true;

export const supportsWhite = (tile: LightTile) => tile.supportsWhite === true;

// What a switch's tile takes from what its device is, where that is more
// than a plug or a switch, as an appliance: its icon, and for what a tap
// must not turn off, a tile that opens its page; one that stays on never
// turns White, since being on says nothing of it, and is faded while it is
// off, as an offline tile is: Needs Attention says what to do. The same
// whether its driver says what it is or the household shows a plug as it.
function switchLook(device: DeviceInfo) {
  const { type } = device;
  const own =
    type !== "plug" &&
    type !== "switch" &&
    deviceTypes.find((each) => each.id === type)?.needs.includes("switch") ===
      true;
  if (!own) return { alwaysOn: false };
  const { opensPage, alwaysOn } = deviceTypeTraits(type);
  return {
    alwaysOn,
    tile: {
      icon: deviceTypeIcon(type),
      ...(opensPage && { opensPage: true as const }),
    },
  };
}

// What a washing machine, a dryer or a dishwasher whose plug measures says
// while its plug is on, from the cycle the core tells (cycles.ts): White
// while it runs, with how long, then Finished for 12 hours, and Not
// running otherwise. One whose plug doesn't measure says On as any switch.
export function canShowCycle(device: DeviceInfo) {
  return (
    deviceTypeTraits(device.type).cycle !== null &&
    device.capabilities.filter(isSwitchable).length === 1 &&
    device.capabilities.some((each) => each.kind === "power")
  );
}

function cycleLook(
  words: TileWords,
  device: DeviceInfo,
  now: number,
): { status: string; running: boolean; finishedAt?: string } | null {
  if (!canShowCycle(device)) return null;
  const { cycle } = device;
  if (cycle?.state === "running") {
    const minutes = Math.max(
      0,
      Math.floor((now - Date.parse(cycle.since)) / 60_000),
    );
    return { status: words.running(minutes), running: true };
  }
  if (cycle?.state === "finished") {
    return { status: words.finished, running: false, finishedAt: cycle.since };
  }
  return { status: words.notRunning, running: false };
}

function tileOf(
  words: TileWords,
  device: DeviceInfo,
  capability: Switchable,
  several: boolean,
  roomId: string | null,
  now: number,
): LightTile {
  const appliance =
    capability.kind === "switch" ? switchLook(device) : { alwaysOn: false };
  const base = {
    ...appliance.tile,
    key: tileKey(device.id, capability.id),
    deviceId: device.id,
    capabilityId: capability.id,
    kind: capability.kind,
    roomId,
    // A double switch names each of its switches.
    name: several ? `${device.name} ${capability.id}` : device.name,
    look: "off" as const,
    on: false,
    dims: false,
    ...(capability.kind === "light" && capability.features.brightness
      ? { supportsBrightness: true }
      : {}),
    ...(capability.kind === "light" && capability.features.color
      ? { supportsColour: true }
      : {}),
    ...(capability.kind === "light" && capability.features.colorTemperature
      ? { supportsWhite: true }
      : {}),
    disabled: false,
  };
  if (device.availability === "offline") {
    return { ...base, status: offline(words, device), disabled: true };
  }
  if (!capability.state) {
    return { ...base, status: words.unknown, powerUnknown: true };
  }
  const { on } = capability.state;
  const reported = {
    ...base,
    on,
    ...(capability.sync === "conflict" && { commandConflict: true as const }),
  };
  if (capability.kind === "light") {
    const { brightness } = capability.state;
    const dims = capability.features.brightness && brightness !== undefined;
    return {
      ...reported,
      status: statusOf(
        words,
        capability,
        dims ? words.level(brightness) : words.on,
      ),
      look: on ? "lit" : "off",
      colour: lightColour(capability.state),
      dims,
      brightness: dims ? brightness : undefined,
    };
  }
  const cycle =
    on && capability.sync !== "conflict" && capability.sync !== "held"
      ? cycleLook(words, device, now)
      : null;
  if (cycle) {
    return {
      ...reported,
      status: cycle.status,
      look: cycle.running ? "on" : "off",
      ...(cycle.finishedAt && { finishedAt: cycle.finishedAt }),
    };
  }
  return {
    ...reported,
    status: statusOf(words, capability, words.on),
    look: on && !appliance.alwaysOn ? "on" : "off",
    ...(!on && appliance.alwaysOn && { faded: true as const }),
  };
}

// A remote's tile: idle, or White with its latest press for a moment.
function buttonTile(
  language: Language,
  device: DeviceInfo,
  capabilityId: string,
  several: boolean,
  roomId: string | null,
  pressed: string | undefined,
  isQuiet: boolean,
): DeviceTile {
  const words = tileWords[language];
  const disabled = device.availability === "offline";
  // A grouped tile goes by the remote's name, so its press names the
  // button when the action itself leaves it out.
  const groupedButtonStatus =
    !disabled && several && pressed && pressParts(pressed).button === null
      ? `${buttonLabel(capabilityId, language)}, ${pressPhrase(pressed, language)}`
      : undefined;
  return {
    key: tileKey(device.id, capabilityId),
    deviceId: device.id,
    capabilityId,
    kind: "button",
    roomId,
    // A device with several buttons names each, as a double switch does.
    name: several ? `${device.name} ${capabilityId}` : device.name,
    status: disabled
      ? offline(words, device)
      : pressed
        ? pressLabel(pressed, language)
        : isQuiet
          ? words.quiet
          : words.idle,
    ...(groupedButtonStatus ? { groupedButtonStatus } : {}),
    look: pressed ? "on" : "off",
    on: pressed !== undefined,
    dims: false,
    disabled,
  };
}

// The tile of a device with nothing here to show, which Sanctum cannot
// use: what its driver calls it under its name. It switches nothing, and
// opens the device's page as any tile does.
function unknownTile(
  words: TileWords,
  device: DeviceInfo,
  roomId: string | null,
  isQuiet: boolean,
): Tile {
  return {
    key: tileKey(device.id, ""),
    deviceId: device.id,
    capabilityId: "",
    kind: "unknown",
    roomId,
    name: device.name,
    status:
      device.availability === "offline"
        ? offline(words, device)
        : isQuiet
          ? words.quiet
          : device.driverName,
    look: "off",
    on: false,
    dims: false,
    disabled: device.availability === "offline",
  };
}

type Sensor = Extract<CapabilityInfo, { kind: "sensor" }>;

const isSensor = (capability: CapabilityInfo): capability is Sensor =>
  capability.kind === "sensor";

// A sensor's tile, one for each device whatever it measures: what it reads
// now. Nothing is known of one that is offline, and one that has just
// joined waits for its first reading, which can take a while: sensors on a
// battery say something only every few minutes. A reading it can't have
// shows as a sensor error ahead of those it reads well. Its temperature
// takes its icon's place, as a thermostat's does, and the line under its
// name keeps what else it reads, each after its measure's icon, which
// screen readers hear by the measure's name. A sensor that reads one thing
// it has no temperature for keeps its icon and says it in words.
function sensorTile(
  language: Language,
  device: DeviceInfo,
  sensors: Sensor[],
  roomId: string | null,
  unit: TemperatureUnit,
  isQuiet: boolean,
): Tile {
  const base = {
    key: tileKey(device.id, sensors[0]!.id),
    deviceId: device.id,
    capabilityId: sensors[0]!.id,
    kind: "sensor" as const,
    roomId,
    name: device.name,
    look: "off" as const,
    on: false,
    dims: false,
    disabled: false,
    measures: [...new Set(sensors.map((sensor) => sensor.features.measures))],
    ...(device.inRoomSummaries === false && {
      inRoomSummaries: false as const,
    }),
  };
  const words = tileWords[language];
  if (device.availability === "offline") {
    return { ...base, status: offline(words, device), disabled: true };
  }
  if (isQuiet) return { ...base, status: words.quiet };
  const readings: NonNullable<Tile["readings"]> = {};
  for (const sensor of sensors) {
    readings[sensor.features.measures] ??= sensor.state?.value;
  }
  const wrong = sensors.some(
    (sensor) =>
      sensor.readingError && readings[sensor.features.measures] === undefined,
  );
  const read = readingsOf(language, [readings], unit);
  const status = [
    ...(wrong ? [words.sensorError] : []),
    ...read.map((each) => each.text),
  ].join(" · ");
  if (!status) return { ...base, status: words.waitingForReading };
  const temperature = read.find((each) => each.measure === "temperature");
  if (!temperature && base.measures.length === 1) {
    return { ...base, status, readings };
  }
  return {
    ...base,
    status,
    readings,
    ...(temperature && { temperature: temperature.text }),
    readingLine: {
      ...(wrong && { note: words.sensorError }),
      readings: read
        .filter((each) => each !== temperature)
        .map(({ measure, text }) => ({ measure, text })),
      spoken: [
        ...(wrong ? [words.sensorError] : []),
        ...read.map((each) => `${words.measures[each.measure]} ${each.spoken}`),
      ].join(", "),
    },
  };
}

type Motion = Extract<CapabilityInfo, { kind: "motion" }>;

const isMotion = (capability: CapabilityInfo): capability is Motion =>
  capability.kind === "motion";

// A motion sensor's tile: White while it sees motion, as a remote's after a
// press, otherwise how long it has seen none, by `now`.
function motionTile(
  words: TileWords,
  device: DeviceInfo,
  capability: Motion,
  several: boolean,
  roomId: string | null,
  clock: HomeClock,
  now: number,
  isQuiet: boolean,
): Tile {
  const base = {
    key: tileKey(device.id, capability.id),
    deviceId: device.id,
    capabilityId: capability.id,
    kind: "motion" as const,
    roomId,
    // A device that senses in several places names each.
    name: several ? `${device.name} ${capability.id}` : device.name,
    look: "off" as const,
    on: false,
    dims: false,
    disabled: false,
  };
  if (device.availability === "offline") {
    return { ...base, status: offline(words, device), disabled: true };
  }
  if (isQuiet) return { ...base, status: words.quiet };
  if (!capability.state) {
    return { ...base, status: words.waitingForReading };
  }
  const { motion } = capability.state;
  return {
    ...base,
    status: motionText(clock, motion, capability.changedAt, now),
    on: motion,
    look: motion ? "on" : "off",
    motion: { motion, changedAt: capability.changedAt },
  };
}

// A media player's tile: what the device is while nothing plays, and the
// picture of what plays, with what plays under its name, while it plays or
// is paused.
function mediaTile(
  language: Language,
  device: DeviceInfo,
  capability: Media,
  several: boolean,
  roomId: string | null,
): Tile {
  const base = {
    key: tileKey(device.id, capability.id),
    deviceId: device.id,
    capabilityId: capability.id,
    kind: "media" as const,
    roomId,
    // A device with several players names each.
    name: several ? `${device.name} ${capability.id}` : device.name,
    look: "off" as const,
    on: false,
    dims: false,
    disabled: false,
  };
  if (device.availability === "offline") {
    return {
      ...base,
      status: offline(tileWords[language], device),
      disabled: true,
      media: { playing: false, showsPicture: false, type: device.type },
    };
  }
  const playing = isPlaying(capability);
  const { text: status, ...subtitle } = mediaTileText(language, capability);
  const artwork = capability.state?.media?.artwork;
  return {
    ...base,
    status,
    on: playing,
    media: {
      playing,
      showsPicture: showsPicture(capability),
      ...(artwork && { artwork }),
      type: device.type,
      ...subtitle,
    },
  };
}

type Contact = Extract<CapabilityInfo, { kind: "contact" }>;

const isContact = (capability: CapabilityInfo): capability is Contact =>
  capability.kind === "contact";

// A contact sensor's tile: White while it is open, saying for how long by
// `now`, with the glyph of the door or window the household shows it as.
// One that is offline, has gone quiet or has said nothing yet is not
// known, which its tile never shows as closed.
function contactTile(
  words: TileWords,
  device: DeviceInfo,
  capability: Contact,
  several: boolean,
  roomId: string | null,
  clock: HomeClock,
  now: number,
  isQuiet: boolean,
): Tile {
  const base = {
    key: tileKey(device.id, capability.id),
    deviceId: device.id,
    capabilityId: capability.id,
    kind: "contact" as const,
    ...((device.shownAs === "door" || device.shownAs === "window") && {
      shownAs: device.shownAs,
    }),
    roomId,
    // A device with several contacts names each.
    name: several ? `${device.name} ${capability.id}` : device.name,
    look: "off" as const,
    on: false,
    dims: false,
    disabled: false,
  };
  if (device.availability === "offline") {
    return { ...base, status: offline(words, device), disabled: true };
  }
  if (isQuiet) return { ...base, status: words.quiet };
  if (!capability.state) {
    return { ...base, status: words.waitingForReading };
  }
  const { open } = capability.state;
  return {
    ...base,
    status: contactText(clock, open, capability.changedAt, now),
    on: open,
    look: open ? "on" : "off",
    contact: { open, changedAt: capability.changedAt },
  };
}

/**
 * Every light, switch, button, sensor, motion sensor, contact sensor,
 * media player and thermostat the devices have, as tiles, and one for each device with none of them,
 * with each button's press of the last few seconds by its tile's key, and
 * how long motion sensors have been quiet and contact sensors open by
 * `now` on the home clock, which also says which devices on a battery have
 * gone quiet. A device whose app isn't running doesn't answer, and says
 * that app's word from `appWords`.
 */
export function tilesOf(
  language: Language,
  devices: DeviceInfo[],
  places: Places | undefined,
  pressed: ReadonlyMap<string, string> = new Map(),
  now = Date.now(),
  // What each app that isn't running is doing, by its id (app-status.tsx).
  appWords: ReadonlyMap<string, AppBrief> = new Map(),
) {
  const words = tileWords[language];
  const rooms = new Set((places?.rooms ?? []).map((room) => room.id));
  const unit = places?.home.temperatureUnit ?? "celsius";
  const clock = homeClock({
    language,
    timeZone: places?.home.timeZone,
    hourCycle: places?.home.hourCycle,
  });
  return devices.flatMap<DeviceTile>((reported) => {
    // A device whose app isn't running can't answer, whatever it said last,
    // and the core waits a little before calling it offline, so that a
    // restart that fixes itself never shows: it's drawn as one that doesn't
    // answer, with that app's word, as "Restarting", rather than "Offline".
    const driverStatus =
      reported.leftAt === null ? appWords.get(reported.driver) : undefined;
    const device: DeviceInfo = driverStatus
      ? { ...reported, availability: "offline" }
      : reported;
    const roomId =
      device.roomId && rooms.has(device.roomId) ? device.roomId : null;
    const isQuiet = maintenanceOf(device, now) === "quiet";
    const controls = device.capabilities.filter(isSwitchable);
    const buttons = device.capabilities.filter(
      (each) => each.kind === "button",
    );
    const sensors = device.capabilities.filter(isSensor);
    const motion = device.capabilities.filter(isMotion);
    const contacts = device.capabilities.filter(isContact);
    const players = device.capabilities.filter(isMedia);
    const thermostats = device.capabilities.filter(isThermostat);
    const tiles = [
      ...controls.map((capability) =>
        tileOf(words, device, capability, controls.length > 1, roomId, now),
      ),
      ...buttons.map((button) =>
        buttonTile(
          language,
          device,
          button.id,
          buttons.length > 1,
          roomId,
          pressed.get(tileKey(device.id, button.id)),
          isQuiet,
        ),
      ),
      // A motion sensor that measures has both tiles, its motion's first.
      ...motion.map((capability) =>
        motionTile(
          words,
          device,
          capability,
          motion.length > 1,
          roomId,
          clock,
          now,
          isQuiet,
        ),
      ),
      ...contacts.map((capability) =>
        contactTile(
          words,
          device,
          capability,
          contacts.length > 1,
          roomId,
          clock,
          now,
          isQuiet,
        ),
      ),
      ...players.map((capability) =>
        mediaTile(language, device, capability, players.length > 1, roomId),
      ),
      ...thermostats.map((capability) =>
        thermostatTile(
          language,
          device,
          capability,
          {
            key: tileKey(device.id, capability.id),
            deviceId: device.id,
            capabilityId: capability.id,
            roomId,
            // A device with several thermostats names each.
            name:
              thermostats.length > 1
                ? `${device.name} ${capability.id}`
                : device.name,
          },
          unit,
          { offline: offline(words, device), isQuiet },
        ),
      ),
      ...(sensors.length > 0
        ? [sensorTile(language, device, sensors, roomId, unit, isQuiet)]
        : []),
    ];
    // A device none of whose parts has a tile still has one of its own.
    const all =
      tiles.length > 0 ? tiles : [unknownTile(words, device, roomId, isQuiet)];
    return driverStatus
      ? all.map((tile) =>
          tile.disabled && tile.status === offline(words, device)
            ? {
                ...tile,
                driverStatus,
                status: appBriefWord(language, driverStatus),
              }
            : tile,
        )
      : all;
  });
}
