import {
  deviceCategoryTitle,
  type Language,
  type LightCommand,
  type LightsResult,
  type LightsSwitch,
} from "@meetsanctum/app-sdk";
import {
  DeviceTile,
  icons,
  lightColour,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { appWordOf, supportsBrightness } from "./device-tiles";
import { roomsOn } from "./floor-groups";
import { placeWords } from "./place-words";
import { sameData } from "./same-data";
import { tileWords } from "./tile-words";
import type { Devices } from "./use-devices";

// A room's Lights tile: every light in the room as one, first among the
// room's lights wherever they show: first under Devices on Home, first under
// Lights on its page and first among its lights on Lights' page. It is drawn
// as a light's tile with the power symbol, lit while any light is on, in
// their colour when they share one and warm white otherwise, its lit part
// the level of those that are on. Its round icon turns them all off while
// any is on, and the room on by its rule while none is; a drag across sets
// every light that is on to its level, or brings the room up at it; the rest
// opens its detail (place-lights-detail.tsx), where a colour or a white
// brings every light in the room to it, those that are off too. It says how many are on and at
// what level ("3 on · 60%", "2 of 3 on · 80%"), and is disabled while every
// light is offline, as their tiles are. A press that reaches no light shows
// its failure on it, as a light's own does.
//
// A floor's lights are one too, with no tile of their own: its heading
// opens the same detail for every light on the floor (floor-groups.tsx).

const roomPrefix = "room-lights:";
const floorPrefix = "floor-lights:";

/** A place whose lights show and open as one: a room's or a floor's. */
export type LightsGroup = { kind: "room" | "floor"; id: string };

/** The key of a room's Lights tile, which opens its detail too. */
export const roomLightsKey = (roomId: string) => `${roomPrefix}${roomId}`;

/** The key that opens a floor's lights from its heading. */
export const floorLightsKey = (floorId: string) => `${floorPrefix}${floorId}`;

/** The key of a place's lights. */
export const lightsKeyOf = (place: LightsGroup) =>
  place.kind === "room" ? roomLightsKey(place.id) : floorLightsKey(place.id);

/** The place whose lights this key opens, or null for any other tile's. */
export function placeOfLightsKey(key: string | null): LightsGroup | null {
  if (key?.startsWith(roomPrefix)) {
    return { kind: "room", id: key.slice(roomPrefix.length) };
  }
  if (key?.startsWith(floorPrefix)) {
    return { kind: "floor", id: key.slice(floorPrefix.length) };
  }
  return null;
}

/** What screen readers call a room's Lights tile and its detail. */
export const roomLightsLabel = (language: Language, roomName: string) =>
  placeWords[language].lightsIn(roomName);

/** What screen readers call a place's lights' detail. */
export const lightsLabelOf = (
  language: Language,
  kind: LightsGroup["kind"],
  name: string,
) =>
  kind === "room"
    ? placeWords[language].lightsIn(name)
    : placeWords[language].lightsOn(name);

/** A place's lights among the home's tiles, a floor's in all its rooms. */
export function lightsOf(
  devices: Pick<Devices, "tiles" | "places">,
  place: LightsGroup,
) {
  let rooms = new Set([place.id]);
  if (place.kind === "floor") {
    const floor = devices.places?.floors.find((each) => each.id === place.id);
    if (!floor) return [];
    rooms = roomsOn(devices.places, floor);
  }
  return devices.tiles.filter(
    (tile) =>
      tile.kind === "light" && tile.roomId !== null && rooms.has(tile.roomId),
  );
}

// The level of the lights that are on and dim, on average.
function levelOf(lit: readonly Tile[]) {
  const levels = lit.flatMap((tile) =>
    tile.dims && tile.brightness !== undefined ? [tile.brightness] : [],
  );
  return levels.length > 0
    ? Math.round(levels.reduce((sum, level) => sum + level, 0) / levels.length)
    : undefined;
}

// What it says: how many are on, of how many, and at what level.
function statusOf(
  language: Language,
  reachable: readonly Tile[],
  lit: readonly Tile[],
  level: number | undefined,
) {
  const words = placeWords[language];
  const tile = tileWords[language];
  if (reachable.length === 0) return tile.offline;
  if (lit.length === 0) return tile.off;
  if (reachable.length === 1) {
    return level === undefined ? tile.on : words.level(level);
  }
  const all = lit.length === reachable.length;
  if (level === undefined) {
    return all
      ? words.allOn(lit.length)
      : words.someOn(lit.length, reachable.length);
  }
  return all
    ? words.allOnAt(lit.length, level)
    : words.someOnAt(lit.length, reachable.length, level);
}

/** A room's Lights tile, or none for a room without lights. */
export const roomLightsTile = (
  language: Language,
  lights: readonly Tile[],
  roomId: string,
  failures?: number,
) => lightsTileOf(language, lights, { kind: "room", id: roomId }, failures);

/**
 * A floor's lights as one, what its heading says and opens, or none for a
 * floor without lights.
 */
export const floorLightsTile = (
  language: Language,
  lights: readonly Tile[],
  floorId: string,
  failures?: number,
) => lightsTileOf(language, lights, { kind: "floor", id: floorId }, failures);

function lightsTileOf(
  language: Language,
  lights: readonly Tile[],
  place: LightsGroup,
  failures?: number,
): Tile | undefined {
  if (lights.length === 0) return undefined;
  const reachable = lights.filter((tile) => !tile.disabled);
  const lit = reachable.filter((tile) => tile.on);
  const level = levelOf(lit);
  const colours = new Set(lit.map((tile) => tile.colour));
  const isOn = lit.length > 0;
  return {
    key: lightsKeyOf(place),
    deviceId: "",
    capabilityId: "",
    kind: "light",
    roomId: place.kind === "room" ? place.id : null,
    name: deviceCategoryTitle(language, "lights"),
    status:
      appWordOf(language, lights) ?? statusOf(language, reachable, lit, level),
    on: isOn,
    look: isOn ? "lit" : "off",
    ...(isOn
      ? {
          colour:
            colours.size === 1 && lit[0]!.colour
              ? lit[0]!.colour
              : lightColour({ on: true }),
        }
      : {}),
    dims: (isOn ? lit : reachable).some(supportsBrightness),
    ...(level !== undefined ? { brightness: level } : {}),
    disabled: reachable.length === 0,
    ...(failures ? { failures } : {}),
  };
}

type RoomLightsDevices = Pick<
  Devices,
  "tiles" | "places" | "switchLights" | "setLights"
>;

/**
 * What a room's Lights tile and a place's lights' detail ask of its lights,
 * the same functions each time, reading the latest lights when they are
 * called. A press that reaches no light, or fails as a whole, fails the
 * tile, or the floor's lights.
 */
export function useRoomLights(devices: RoomLightsDevices) {
  const latest = useRef(devices);
  useLayoutEffect(() => {
    latest.current = devices;
  });

  const command = useCallback((place: LightsGroup, asked: LightCommand) => {
    const { switchLights, setLights } = latest.current;
    const lights = lightsOf(latest.current, place);
    const key = lightsKeyOf(place);
    // A colour or a white goes with any on it carries; a level on its own.
    const sending =
      asked.hue !== undefined && asked.saturation !== undefined
        ? setLights(
            place,
            lights,
            {
              hue: asked.hue,
              saturation: asked.saturation,
            },
            key,
          )
        : asked.colorTemperature !== undefined
          ? setLights(
              place,
              lights,
              {
                colorTemperature: asked.colorTemperature,
              },
              key,
            )
          : asked.brightness !== undefined
            ? setLights(place, lights, { brightness: asked.brightness }, key)
            : switchLights(
                place,
                lights,
                asked.on === false ? "off" : "on",
                key,
              );
    void sending.catch(() => undefined);
  }, []);

  // The tile's round icon, which shows its own failures (useLightsPress).
  const switchRoom = useCallback(
    (roomId: string, to: Exclude<LightsSwitch, "toggle">) => {
      const { tiles, switchLights } = latest.current;
      return switchLights(
        { kind: "room", id: roomId },
        tiles.filter((tile) => tile.kind === "light" && tile.roomId === roomId),
        to,
      );
    },
    [],
  );
  const onDim = useCallback(
    (tile: Tile, brightness: number) =>
      command({ kind: "room", id: tile.roomId! }, { brightness }),
    [command],
  );
  return useMemo(
    () => ({ command, switchRoom, onDim }),
    [command, switchRoom, onDim],
  );
}

export type RoomLights = ReturnType<typeof useRoomLights>;

/** How long a press may hold the tile on while waiting for its lights. */
const turningOnMs = 5_000;

// A press on the tile's round icon, off while any light is on and on
// otherwise. It sends the core the way it shows, off or on, and no toggle,
// so a screen a moment behind never does the opposite. Turning off shows at
// once, as the lights' tiles do. Turning on shows at once on the tile alone:
// a room's turn-on rule may leave some lights off, so their tiles wait for
// what the core says, but once any light is on the room shows on, so it
// shows on from the press. The lights take over once the core has answered
// the press and a light shows on, when the press fails or switches none, or
// when time runs out.
export function useLightsPress(lights: {
  isOn: boolean;
  switchLights: (to: Exclude<LightsSwitch, "toggle">) => Promise<LightsResult>;
}) {
  const [failures, setFailures] = useState(0);
  const showFailure = () => setFailures((count) => count + 1);
  // The press turning the lights on, and whether the core has answered it:
  // a light that shows on before then may still be on from before an
  // earlier off press, whose request goes first.
  const [turningOn, setTurningOn] = useState<{
    press: object;
    answered: boolean;
  }>();
  const pressing = turningOn?.press;
  useEffect(() => {
    if (!pressing) return;
    const timer = setTimeout(
      () =>
        setTurningOn((current) =>
          current?.press === pressing ? undefined : current,
        ),
      turningOnMs,
    );
    return () => clearTimeout(timer);
  }, [pressing]);
  if (turningOn?.answered && lights.isOn) setTurningOn(undefined);
  const isOn = lights.isOn || turningOn !== undefined;

  const press = () => {
    const to = isOn ? "off" : "on";
    const pressed = {};
    setTurningOn(to === "on" ? { press: pressed, answered: false } : undefined);
    const settle = (keep: boolean) =>
      setTurningOn((current) =>
        current?.press !== pressed
          ? current
          : keep
            ? { press: pressed, answered: true }
            : undefined,
      );
    // Individual failures also show on the affected devices' tiles.
    void lights.switchLights(to).then(
      ({ switched, failed }) => {
        settle(switched > 0);
        if (switched === 0 && failed.length > 0) showFailure();
      },
      () => {
        settle(false);
        showFailure();
      },
    );
  };
  return { isOn, failures, press };
}

export type LightsPress = ReturnType<typeof useLightsPress>;

type RoomLightsTileProps = {
  tile: Tile;
  roomName: string;
  lights: RoomLights;
  onOpen: (tile: Tile) => void;
};

/**
 * A room's Lights tile, on the grid as a light's tile is. Turning on, its
 * round icon is lit from the press until a light is on (useLightsPress). It
 * keeps its tile while what it says is the same, so a change to one of the
 * room's other tiles doesn't draw it again.
 */
export function RoomLightsTile(
  props: RoomLightsTileProps & { pressing?: LightsPress },
) {
  return props.pressing ? (
    <PressedRoomLightsTile {...props} pressing={props.pressing} />
  ) : (
    <RoomLightsTileWithPress {...props} />
  );
}

function RoomLightsTileWithPress(props: RoomLightsTileProps) {
  const { roomId } = props.tile;
  const { switchRoom } = props.lights;
  const pressing = useLightsPress({
    isOn: props.tile.on,
    switchLights: (to) => switchRoom(roomId!, to),
  });
  return <PressedRoomLightsTile {...props} pressing={pressing} />;
}

function PressedRoomLightsTile(
  props: RoomLightsTileProps & { pressing: LightsPress },
) {
  const { pressing } = props;
  const { language, words } = useWords(tileWords);
  const latestPress = useRef(pressing.press);
  useLayoutEffect(() => {
    latestPress.current = pressing.press;
  });
  const onToggle = useCallback(() => latestPress.current(), []);
  let tile = props.tile;
  if (pressing.isOn && !tile.on) {
    tile = {
      ...tile,
      on: true,
      look: "lit",
      colour: lightColour({ on: true }),
      status: words.on,
    };
  }
  if (pressing.failures > 0) {
    tile = { ...tile, failures: (tile.failures ?? 0) + pressing.failures };
  }
  const kept = useRef(tile);
  if (kept.current !== tile && !sameData(kept.current, tile)) {
    kept.current = tile;
  }
  return (
    <DeviceTile
      tile={kept.current}
      icon={icons.Power}
      label={roomLightsLabel(language, props.roomName)}
      onToggle={onToggle}
      onDim={props.lights.onDim}
      onOpen={props.onOpen}
    />
  );
}

// A room's Lights tile, as its lights stand.
export function LightsTileOf(props: {
  lights: readonly Tile[];
  room: { id: string; name: string };
  devices: Pick<Devices, "failures">;
  roomLights: RoomLights;
  pressing?: LightsPress;
  onOpen: (tile: Tile) => void;
}) {
  const { room } = props;
  const { language } = useWords(placeWords);
  const tile = roomLightsTile(
    language,
    props.lights,
    room.id,
    props.devices.failures.get(roomLightsKey(room.id)),
  );
  return tile ? (
    <RoomLightsTile
      key={tile.key}
      tile={tile}
      roomName={room.name}
      lights={props.roomLights}
      pressing={props.pressing}
      onOpen={props.onOpen}
    />
  ) : null;
}
