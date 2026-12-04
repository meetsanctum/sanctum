import type { DeviceInfo, Places } from "@meetsanctum/app-sdk";
import { compare, number } from "@meetsanctum/ui-sdk";

import type { PressPlace } from "../presses/presses.js";
import type { Said } from "../words";

// The lights a press can be for, on its Which lights page: offered by
// room, each by name as the screen's language orders names, with a choice
// of them kept each once and in a stable order.

export type ChosenLight = { device: string; capability: string };

/** A light as the picker lists it. */
export type LightOption = ChosenLight & {
  name: string;
  /** How it is now, such as "On · 80%", "Off" or "Offline". */
  detail: string;
  /** Whether it can dim, which brightening and dimming need. */
  canDim: boolean;
};

export type LightGroup = { id: string; name: string; lights: LightOption[] };

export const lightKey = (light: ChosenLight) =>
  `${light.device}/${light.capability}`;

/** Chosen lights each once, in a stable order. */
export function chosenLights(lights: Iterable<ChosenLight>): ChosenLight[] {
  const byKey = new Map<string, ChosenLight>();
  for (const light of lights) {
    byKey.set(lightKey(light), {
      device: light.device,
      capability: light.capability,
    });
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, light]) => light);
}

function detailOf(
  { language, words }: Said,
  device: DeviceInfo,
  state: unknown,
  canDim: boolean,
) {
  if (device.availability === "offline") return words.offline;
  const shown = state as { on?: boolean; brightness?: number } | null;
  const now =
    shown?.on === true
      ? canDim && shown.brightness !== undefined
        ? words.onAt(
            number(language, shown.brightness / 100, { style: "percent" }),
          )
        : words.on
      : words.off;
  return canDim ? now : words.cantDim(now);
}

// Every light Moods sees, by its device and capability.
const lightsIn = (devices: readonly DeviceInfo[]) =>
  devices.flatMap((device) =>
    device.capabilities
      .filter((capability) => capability.kind === "light")
      .map((capability) => ({ device, capability })),
  );

/** Every light Moods sees, each with how it is now. */
export function lightOptions(
  said: Said,
  devices: readonly DeviceInfo[],
): LightOption[] {
  return lightsIn(devices).map(({ device, capability }) => {
    const canDim = capability.features.brightness;
    const several =
      device.capabilities.filter((each) => each.kind === "light").length > 1;
    return {
      device: device.id,
      capability: capability.id,
      name: several ? `${device.name} ${capability.id}` : device.name,
      detail: detailOf(said, device, capability.state, canDim),
      canDim,
    };
  });
}

/**
 * The lights by room, each by name: the remote's room first, then the
 * home's other rooms in order, then those in no room.
 */
export function lightGroups(
  said: Said,
  devices: readonly DeviceInfo[],
  places: Places | undefined,
  firstRoomId: string | null,
): LightGroup[] {
  const { language, words } = said;
  const compareNames = compare(language);
  const roomOf = new Map(devices.map((device) => [device.id, device.roomId]));
  const rooms = [...(places?.rooms ?? [])].sort(
    (a, b) => Number(b.id === firstRoomId) - Number(a.id === firstRoomId),
  );
  const options = lightOptions(said, devices).sort((a, b) =>
    compareNames(a.name, b.name),
  );
  const groups = rooms.map((room) => ({
    id: room.id,
    name: room.name,
    lights: options.filter((light) => roomOf.get(light.device) === room.id),
  }));
  const known = new Set(rooms.map((room) => room.id));
  groups.push({
    id: "none",
    name: words.noRoom,
    lights: options.filter((light) => {
      const room = roomOf.get(light.device);
      return room === null || room === undefined || !known.has(room);
    }),
  });
  return groups.filter((group) => group.lights.length > 0);
}

/** The lights a place has, as Some lights starts from it. */
export function lightsOf(
  place: PressPlace,
  devices: readonly DeviceInfo[],
  places: Places | undefined,
): ChosenLight[] {
  if (place.kind === "lights") return chosenLights(place.lights);
  const rooms =
    place.kind === "home"
      ? null
      : new Set(
          place.kind === "room"
            ? [place.id]
            : place.kind === "floor"
              ? (places?.rooms ?? [])
                  .filter((room) => room.floorId === place.id)
                  .map((room) => room.id)
              : (places?.zones.find((zone) => zone.id === place.id)?.roomIds ??
                []),
        );
  return chosenLights(
    lightsIn(
      devices.filter(
        (device) =>
          !rooms || (device.roomId !== null && rooms.has(device.roomId)),
      ),
    ).map(({ device, capability }) => ({
      device: device.id,
      capability: capability.id,
    })),
  );
}
