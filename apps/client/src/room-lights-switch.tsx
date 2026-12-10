import {
  Button,
  icons,
  useShowFailed,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";

import { placeWords } from "./place-words";
import type { LightsPress } from "./room-lights";

// A room's lights' big switch, on a device whose big lights switch is on
// (Settings → Linked Devices → its Details), for a screen where the Lights
// tile's round is too small to find without looking: one big tile in the
// room's row (RoomRow), the row's last three columns' first four places,
// with the room's looks filling the columns before it and on beneath it.
// It is at the row's end and of the same size in every room, however many
// looks the room has, so a hand finds it without looking, and it scrolls
// with the page as the row does.
// It says what a press does, Turn on lights or Turn off lights, and is
// White while any light is on, as an active tile is. It switches as the
// tile's round does, off while any light is on and the room on by its rule
// while none is (useLightsPress), and is dimmed in its place while every
// light is offline. The Lights tile stays, for dimming and the detail, and
// on every other device.
export function RoomLightsSwitch(props: {
  tile: Tile;
  roomName: string;
  pressing: LightsPress;
}) {
  const { pressing } = props;
  const { words } = useWords(placeWords);
  const { surface, wash } = useShowFailed(pressing.failures);
  const { isOn } = pressing;
  return (
    <Button
      ref={surface}
      variant="lights-switch"
      size="lights-switch"
      className="relative col-start-[-4] col-end-[-1] row-span-4 row-start-1"
      data-on={isOn ? "" : undefined}
      disabled={props.tile.disabled}
      aria-label={
        isOn
          ? words.turnOffLightsIn(props.roomName)
          : words.turnOnLightsIn(props.roomName)
      }
      onClick={pressing.press}
    >
      <span
        ref={wash}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-(--danger) opacity-0"
      />
      <span
        aria-hidden="true"
        className="relative grid size-21 place-items-center rounded-full bg-(--tile-chip) in-data-on:bg-(--tile-on-ink)/8"
      >
        <icons.Power />
      </span>
      <span className="relative">
        {isOn ? words.turnOffLights : words.turnOnLights}
      </span>
    </Button>
  );
}
