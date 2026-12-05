import {
  deviceCategories,
  deviceCategoryOf,
  deviceCategoryTitle,
  deviceTypes,
  maintenanceOf,
  pressParts,
  type CapabilityInfo,
  type DeviceCategory,
  type DeviceInfo,
  type DeviceType,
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
  type TileSection,
} from "@meetsanctum/ui-sdk";
import { compare } from "@meetsanctum/app-sdk/words";

import { appBriefWord, leadingAppWord, type AppBrief } from "./app-status";
import { contactText } from "./contact";
import {
  canPlayPause,
  isMedia,
  isPlaying,
  mediaTileText,
  type Media,
} from "./media";
import { motionText } from "./motion";
import { readingsText } from "./readings";
import {
  isThermostat,
  thermostatTile,
  type ThermostatTile,
} from "./thermostat";
import { tileWords } from "./tile-words";

// The home's lights, switches, remotes and sensors as tiles: one tile for
// each light, switch, button, motion sensor, contact sensor, thermostat or
// media player a device has (a thermostat's is thermostat.ts'),
// and one for each device with sensors, grouped in sections by room or by
// category; a room's page and Home join a device's into one
// (oneTilePerDevice). Each
// tile shows what the core shows: a command waiting for the device as it
// will be, a colour held for a light that is off, a device that did not
// answer, and one that is offline or not paired any more. A remote's
// shows its latest press for a few seconds; a sensor's its readings, in the
// unit the home shows temperatures in; a motion sensor's whether it sees
// motion, or for how long it has not; a contact sensor's whether it is open,
// and for how long; a media player's what it is playing, White while it
// plays. A remote or sensor on a battery gone quiet says "Not
// heard from" (maintenance.ts), not what it said days ago.

type TileWords = (typeof tileWords)[Language];

export const tileKey = (device: string, capability: string) =>
  `${device}/${capability}`;

/** The tiles a category holds: those of the kinds of capability it does. */
export const tilesIn = <T extends Tile>(
  category: (typeof deviceCategories)[number],
  tiles: readonly T[],
) =>
  tiles.filter((tile) =>
    category.holds.some((each) => each.kind === tile.kind),
  );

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

export type DeviceTile = ThermostatTile & {
  driverStatus?: AppBrief;
  groupedButtonStatus?: string;
  powerUnknown?: true;
  commandConflict?: true;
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

function tileOf(
  words: TileWords,
  device: DeviceInfo,
  capability: Switchable,
  several: boolean,
  roomId: string | null,
): LightTile {
  const base = {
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
  return {
    ...reported,
    status: statusOf(words, capability, words.on),
    look: on ? "on" : "off",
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
// battery say something only every few minutes.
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
  const status = readingsText(language, [readings], unit);
  return status
    ? { ...base, status, readings }
    : { ...base, status: words.waitingForReading };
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

// A media player's tile: what it is playing, White while it plays, and its
// round button plays or pauses it where it can now.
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
      media: { playing: false, canPlayPause: false },
    };
  }
  const playing = isPlaying(capability);
  const { text: status, ...subtitle } = mediaTileText(language, capability);
  return {
    ...base,
    status,
    on: playing,
    look: playing ? "on" : "off",
    media: { playing, canPlayPause: canPlayPause(capability), ...subtitle },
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
        tileOf(words, device, capability, controls.length > 1, roomId),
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

// Tiles by name, as the language orders names, thermostats before the
// rest: under Environment, what heats a room comes before what reads it.
const byNameIn = (language: Language) => {
  const compareNames = compare(language);
  const rank = (tile: Tile) => (tile.kind === "thermostat" ? 0 : 1);
  return (a: Tile, b: Tile) =>
    rank(a) - rank(b) || compareNames(a.name, b.name);
};

/** Tiles in a section for each room, in the order of the home's rooms; those without a room come last. */
/** The id of the section of tiles in no room, among rooms' sections. */
export const noRoomSection = "no-room";

export function sectionsByRoom(
  language: Language,
  tiles: Tile[],
  places: Places | undefined,
): TileSection[] {
  const byName = byNameIn(language);
  return [
    ...(places?.rooms ?? []).map((room) => ({
      id: room.id,
      title: room.name,
      tiles: tiles.filter((tile) => tile.roomId === room.id),
    })),
    {
      id: noRoomSection,
      title: tileWords[language].noRoom,
      tiles: tiles.filter((tile) => tile.roomId === null),
    },
  ]
    .filter((section) => section.tiles.length > 0)
    .map((section) => ({ ...section, tiles: section.tiles.sort(byName) }));
}

// The kind of the capability that says what a device of a type is: a
// light's light, a plug's switch, a motion sensor's motion.
// A smart speaker's microphones have no tile: its room's tile is its media
// player's.
export const primaryKindOf = (type: DeviceType) =>
  type === "smart-speaker"
    ? "media"
    : deviceTypes.find((each) => each.id === type)?.needs[0];

const isControlTile = (tile: Tile) =>
  tile.kind === "light" || tile.kind === "switch";

/** A device's tile, and the category whose section it is in on a room's page: none for a device Sanctum cannot use. */
type PerDeviceTile = { tile: Tile; category: DeviceCategory | undefined };

/**
 * The devices among some tiles as a room's page and Home show them: one
 * tile for all a device does, built from its tiles, so a smart speaker's
 * button has no tile beside its player's. It says the device's main state,
 * from its type, and sits in its type's category: a motion sensor that
 * measures says whether it sees motion, under Security. It switches and
 * dims the device's light or switch of its type's kind, a light's first
 * light even where a switch comes before it, and otherwise its first light
 * or switch, with that tile's key, so a command waiting or failed shows on
 * it, and pressing it opens the detail on its first page. A further light
 * or switch keeps a tile of its own. A media device keeps its first
 * player's controls and any lights or switches get their own tiles. A press
 * flashes only a remote's: a light with a button goes on showing whether it
 * is on.
 */
export function oneTilePerDevice(
  tiles: readonly DeviceTile[],
  devices: readonly DeviceInfo[],
): PerDeviceTile[] {
  const byDevice = new Map<string, DeviceTile[]>();
  const devicesById = new Map(devices.map((device) => [device.id, device]));
  for (const tile of tiles) {
    const own = byDevice.get(tile.deviceId);
    if (own) own.push(tile);
    else byDevice.set(tile.deviceId, [tile]);
  }
  return [...byDevice].flatMap(([id, own]) => {
    const device = devicesById.get(id);
    const kind = device && primaryKindOf(device.type);
    const ofKind = own.filter((tile) => tile.kind === kind);
    const first = ofKind[0] ?? own[0]!;
    const controls = own.filter(isControlTile);
    if (first.kind === "media") {
      return [
        {
          tile: { ...first, name: device?.name ?? first.name },
          category: "media",
        },
        ...controls.map((tile) => ({
          tile,
          category: deviceCategoryOf(tile.kind)?.id,
        })),
      ];
    }
    // Keep the tile's key stable but open the part whose state it shows.
    const active = isControlTile(first)
      ? first
      : (ofKind.find((tile) => tile.on) ?? first);
    const control = isControlTile(active) ? active : controls[0];
    const status = active.groupedButtonStatus ?? active.status;
    const one: Tile = control
      ? {
          ...control,
          status: control.commandConflict ? control.status : status,
          look: active.kind === "button" && active.on ? "on" : control.look,
        }
      : // A device with several motions or contacts goes by its own name.
        {
          ...active,
          key: first.key,
          name: device?.name ?? active.name,
          status,
        };
    return [
      { tile: one, category: deviceCategoryOf(active.kind)?.id },
      ...controls
        .filter((tile) => tile.key !== control?.key)
        .map((tile) => ({
          tile,
          category: deviceCategoryOf(tile.kind)?.id,
        })),
    ];
  });
}

/**
 * A room's devices as its page shows them, a tile for each
 * (oneTilePerDevice):
 * a section for each category, then the devices Sanctum cannot use, which
 * no category holds.
 */
export function sectionsOfRoom(
  language: Language,
  tiles: readonly Tile[],
  devices: readonly DeviceInfo[],
  // The group Lights tile can have the section to itself.
  includeLights = false,
): TileSection[] {
  const byName = byNameIn(language);
  const placed = oneTilePerDevice(tiles, devices);
  const of = (category: DeviceCategory | undefined) =>
    placed
      .filter((each) => each.category === category)
      .map((each) => each.tile)
      .sort(byName);
  const unknown = of(undefined);
  return [
    ...deviceCategories
      .map((category) => ({
        id: category.id,
        title: deviceCategoryTitle(language, category.id),
        tiles: of(category.id),
      }))
      .filter(
        (section) =>
          section.tiles.length > 0 ||
          (includeLights && section.id === "lights"),
      ),
    ...(unknown.length > 0
      ? [
          {
            id: "unknown",
            title: tileWords[language].unknownDevices,
            tiles: unknown,
          },
        ]
      : []),
  ];
}

/** A category's or a group's status: "3 on", "Off", or nothing for no tiles. */
export function onMeta(language: Language, tiles: readonly Tile[]) {
  const words = tileWords[language];
  const on = tiles.filter((tile) => tile.on).length;
  return on ? words.onCount(on) : tiles.length ? words.off : "";
}

// The types a switch is shown as, in the order Switches' summary lists
// them. A switch on a device of any other type counts with the switches.
const switchSummaryTypes = [
  "plug",
  "switch",
] as const satisfies readonly DeviceType[];

/**
 * Switches' summary: for each type the home's switches are shown as, how
 * many are on, or "Off" while none is, as Home's status tile says.
 */
export function switchesSummary(
  language: Language,
  tiles: readonly Tile[],
  devices: readonly DeviceInfo[],
): { type: "plug" | "switch"; title: string; status: string }[] {
  const typeOf = new Map(devices.map((device) => [device.id, device.type]));
  return switchSummaryTypes.flatMap((type) => {
    const title = tileWords[language].switchTypes[type];
    const own = tiles.filter(
      (tile) =>
        tile.kind === "switch" &&
        (typeOf.get(tile.deviceId) === "plug") === (type === "plug"),
    );
    return own.length > 0
      ? [{ type, title, status: onMeta(language, own) }]
      : [];
  });
}
