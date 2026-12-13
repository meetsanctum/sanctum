import type { LightCommand } from "@meetsanctum/app-sdk";
import { DeviceTile, type PageProps, type Tile } from "@meetsanctum/ui-sdk";

import { draftLightState, type Draft } from "./mood-draft";

// The tile and the shell's detail both edit the draft. Only the editor's
// preview can send it to the lights.
export function DraftLights(props: {
  tiles: readonly Tile[];
  draft: Draft;
  openDevice: PageProps["openDevice"];
  update: (key: string, command: LightCommand) => void;
}) {
  const open = (tile: Tile) => {
    const lamp = props.draft.get(tile.key);
    if (!lamp || tile.disabled) return;
    props.openDevice(tile.deviceId, {
      capability: tile.capabilityId,
      state: draftLightState(lamp),
      onCommand: (command) => props.update(tile.key, command),
    });
  };
  return (
    <div className="grid auto-rows-[max(var(--cell),4rem)] grid-cols-3 gap-(--cell-gap) @[19rem]:grid-cols-6">
      {props.tiles.map((tile) => (
        <DeviceTile
          key={tile.key}
          tile={tile}
          onToggle={(target) => props.update(target.key, { on: !target.on })}
          onDim={(target, brightness) =>
            props.update(target.key, { brightness })
          }
          onOpen={tile.disabled ? undefined : open}
        />
      ))}
    </div>
  );
}
