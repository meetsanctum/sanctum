import {
  deviceCategories,
  deviceCategoryOf,
  deviceCategoryTitle,
  deviceTypes,
  type DeviceCategory,
  type DeviceInfo,
  type DeviceType,
  type Language,
  type Places,
} from "@meetsanctum/app-sdk";
import { compare } from "@meetsanctum/app-sdk/words";
import type { Tile, TileSection } from "@meetsanctum/ui-sdk";

import { onCount, type DeviceTile } from "./device-tiles";
import { tileWords } from "./tile-words";

// The home's tiles (device-tiles.ts) grouped for its pages: in a section
// for each room, in the home's order, or for each category, each by name
// with a room's thermostats before its sensors; one tile per device, the
// one for its type, for a room's page and Home, and for a category's page
// among that category's; and what Switches' page says of its plugs and
// switches.

/** The tiles a category holds: those of the kinds of capability it does. */
export const tilesIn = <T extends Tile>(
  category: (typeof deviceCategories)[number],
  tiles: readonly T[],
) =>
  tiles.filter((tile) =>
    category.holds.some((each) => each.kind === tile.kind),
  );

// Tiles by name, as the language orders names, thermostats before the
// rest: under Environment, what heats a room comes before what reads it.
const byNameIn = (language: Language) => {
  const compareNames = compare(language);
  const rank = (tile: Tile) => (tile.kind === "thermostat" ? 0 : 1);
  return (a: Tile, b: Tile) =>
    rank(a) - rank(b) || compareNames(a.name, b.name);
};

/** The id of the section of tiles in no room, among rooms' sections. */
export const noRoomSection = "no-room";

/** Tiles in a section for each room, in the home's order, with no room last. */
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

/**
 * A category's tiles as its page shows them, one for each device: where a
 * device has its type's tile in the category, its tiles of other kinds
 * there go, so a thermostat that measures shows only its thermostat's
 * tile under Environment, as on its room's page. A device's further tiles
 * of its type's kind stay, as does a motion sensor's readings tile, its
 * motion's being under Security.
 */
export function onePerDeviceIn<T extends DeviceTile>(
  tiles: readonly T[],
  devices: readonly DeviceInfo[],
): T[] {
  const kindOf = new Map(
    devices.map((device) => [device.id, primaryKindOf(device.type)]),
  );
  const withOwn = new Set(
    tiles
      .filter((tile) => tile.kind === kindOf.get(tile.deviceId))
      .map((tile) => tile.deviceId),
  );
  return tiles.filter(
    (tile) =>
      !withOwn.has(tile.deviceId) || tile.kind === kindOf.get(tile.deviceId),
  );
}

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
 * or switch keeps a tile of its own. A media device or thermostat keeps
 * its main capability's tile, with any lights or switches on their own. A press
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
    if (first.kind === "media" || first.kind === "thermostat") {
      return [
        {
          tile: { ...first, name: device?.name ?? first.name },
          category: deviceCategoryOf(first.kind)?.id,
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

/**
 * A category's or a group's status: "3 on", "Off", or nothing for no
 * tiles. What stays on, as a fridge, is never counted on.
 */
function onMeta(
  language: Language,
  tiles: readonly Tile[],
  devices: readonly DeviceInfo[],
) {
  const words = tileWords[language];
  const on = onCount(tiles, devices);
  return on ? words.onCount(on) : tiles.length ? words.off : "";
}

// The types a switch's device is of itself, in the order Switches' summary
// lists them: a plug shown as a fan still counts with the plugs. A switch on
// a device of any other type counts with the switches.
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
  const typeOf = new Map(
    devices.map((device) => [device.id, device.ownType ?? device.type]),
  );
  return switchSummaryTypes.flatMap((type) => {
    const title = tileWords[language].switchTypes[type];
    const own = tiles.filter(
      (tile) =>
        tile.kind === "switch" &&
        (typeOf.get(tile.deviceId) === "plug") === (type === "plug"),
    );
    return own.length > 0
      ? [{ type, title, status: onMeta(language, own, devices) }]
      : [];
  });
}
