import {
  deviceCategoryTitle,
  type CapabilityInfo,
  type LightState,
} from "@meetsanctum/app-sdk";
import {
  icons,
  LightControls,
  PowerButton,
  useWords,
  type SwipePage,
  type Tile,
} from "@meetsanctum/ui-sdk";
import { useEffect } from "react";

import { tileKey } from "./device-tiles";
import { Overlay } from "./overlay";
import { placeWords } from "./place-words";
import {
  floorLightsTile,
  lightsKeyOf,
  lightsLabelOf,
  lightsOf,
  roomLightsTile,
  useRoomLights,
  type LightsGroup,
} from "./room-lights";
import type { Devices } from "./use-devices";

// A place's lights' detail: a light's detail for all of a room's lights at
// once, opened from its Lights tile as a light's is from its own, or for all
// of a floor's, opened from the floor's heading (floor-groups.tsx). Its
// header says "Lights" and the place with how many are on, beside Done. Its
// pages show Colour and White according to what the reachable lights
// support, with disabled controls for the place's lights when they are all
// offline. Brightness follows the lit lights while any are on and the
// reachable lights when the place is off. A place whose lights only dim has
// the power button as a page of its own after Brightness. It shows the
// average level and first reported colour and white of the lights that are
// on. It sets them through the core for the place, as a room's Lights tile
// does. Colour and White also reach lights that are off. Brightness adjusts
// lit lights or brings up a dark place, each room by its rule. It has no
// history or activity of its own, which each light's detail keeps. A place
// removed meanwhile, or left without lights, closes it.

type Light = Extract<CapabilityInfo, { kind: "light" }>;

// The whites from the warmest to the coolest any light takes, and colour
// where any light has it.
function appearanceOf(lights: readonly Light[]) {
  const ranges = lights.flatMap((light) =>
    light.features.colorTemperature ? [light.features.colorTemperature] : [],
  );
  return {
    colorTemperature:
      ranges.length > 0
        ? {
            min: Math.min(...ranges.map((range) => range.min)),
            max: Math.max(...ranges.map((range) => range.max)),
          }
        : null,
    color: lights.some((light) => light.features.color),
  };
}

// The first reported colour and white among the lights shown in the controls.
function stateOf(lights: readonly Light[], tile: Tile | undefined) {
  let colorMode: LightState["colorMode"];
  let colorTemperature: number | undefined;
  let hue: number | undefined;
  let saturation: number | undefined;
  for (const { state, features } of lights) {
    if (!state) continue;
    if (
      hue === undefined &&
      features.color &&
      state.colorMode !== "temperature" &&
      state.hue !== undefined &&
      state.saturation !== undefined
    ) {
      ({ hue, saturation } = state);
      colorMode ??= "color";
    }
    if (
      colorTemperature === undefined &&
      features.colorTemperature &&
      state.colorMode !== "color"
    ) {
      colorTemperature = state.colorTemperature;
      if (colorTemperature !== undefined) colorMode ??= "temperature";
    }
  }
  return {
    on: tile?.on ?? false,
    brightness: tile?.brightness,
    ...(colorMode ? { colorMode } : {}),
    ...(colorTemperature !== undefined ? { colorTemperature } : {}),
    ...(hue !== undefined && saturation !== undefined
      ? { hue, saturation }
      : {}),
  } satisfies LightState;
}

export function PlaceLightsDetail(props: {
  container: HTMLElement | null;
  place: LightsGroup;
  open: boolean;
  onClose: () => void;
  onCovering: (covering: boolean) => void;
  devices: Devices;
}) {
  const { devices, place, onClose } = props;
  const { command } = useRoomLights(devices);
  const { language, words } = useWords(placeWords);
  const found = (
    place.kind === "room" ? devices.places?.rooms : devices.places?.floors
  )?.find((each) => each.id === place.id);
  const tiles = lightsOf(devices, place);
  const tile = (place.kind === "room" ? roomLightsTile : floorLightsTile)(
    language,
    tiles,
    place.id,
    devices.failures.get(lightsKeyOf(place)),
  );
  // The lights a colour or a white reaches: every one a command can, or,
  // while all are offline, every one, so their controls show disabled.
  const reachable = new Map<string, Tile>();
  const deviceIds = new Set<string>();
  for (const each of tiles) {
    if (!tile?.disabled && each.disabled) continue;
    reachable.set(each.key, each);
    deviceIds.add(each.deviceId);
  }
  const lights: Light[] = [];
  const lit: Light[] = [];
  for (const device of devices.devices) {
    if (!deviceIds.has(device.id)) continue;
    for (const capability of device.capabilities) {
      if (capability.kind !== "light") continue;
      const lightTile = reachable.get(tileKey(device.id, capability.id));
      if (!lightTile) continue;
      lights.push(capability);
      if (lightTile.on) lit.push(capability);
    }
  }
  const features = {
    ...appearanceOf(lights),
    brightness: tile?.disabled
      ? lights.some((light) => light.features.brightness)
      : (tile?.dims ?? false),
  };
  const state = stateOf(tile?.on ? lit : lights, tile);
  // A place removed meanwhile, or without lights now, closes its detail.
  const gone = props.open && devices.places !== undefined && (!found || !tile);
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  const name = lightsLabelOf(language, place.kind, found?.name ?? "");
  const disabled = tile?.disabled ?? true;
  // A light with a colour or a white turns on and off on that page; one
  // that only dims has nothing but its level, so the place's lights get
  // their power button as a page of its own.
  const power: SwipePage[] =
    features.brightness && !features.color && !features.colorTemperature
      ? [
          {
            id: "power",
            label: words.power,
            labelLang: language,
            icon: icons.Power,
            muted: disabled,
            content: (
              <PowerButton
                name={name}
                on={state.on}
                disabled={disabled}
                onToggle={() => command(place, { on: !state.on })}
              />
            ),
          },
        ]
      : [];
  return (
    <Overlay
      container={props.container}
      open={props.open && found !== undefined && tile !== undefined}
      onClose={onClose}
      onCovering={props.onCovering}
      title={deviceCategoryTitle(language, "lights")}
      subtitle={
        found &&
        tile && <span lang={language}>{`${found.name} · ${tile.status}`}</span>
      }
    >
      {found && tile && (
        <LightControls
          key={lightsKeyOf(place)}
          name={name}
          features={features}
          state={state}
          mixedAppearance
          disabled={disabled}
          failures={tile.failures}
          onCommand={(asked) => command(place, asked)}
          pages={power}
        />
      )}
    </Overlay>
  );
}
