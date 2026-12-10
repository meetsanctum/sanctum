import {
  Button,
  icons,
  useShowFailed,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";

import { placeWords } from "./place-words";
import type { LightsPress } from "./room-lights";

// A room's lights' switch on a small screen, where the Lights tile's round
// is too small to find without looking: one big tile in the room's row
// (RoomRow), the second column's first four places, with the room's looks
// down the first column and on beneath it. It is in the same place and of
// the same size in every room, however many looks the room has, so a hand
// finds it without looking, and it scrolls with the page as the row does.
// It says what a press does, Turn on lights or Turn off lights, and is
// White while any light is on, as an active tile is. It switches as the
// tile's round does, off while any light is on and the room on by its rule
// while none is (useLightsPress), and is dimmed in its place while every
// light is offline. The Lights tile stays, for dimming and the detail. On a
// wider screen the round is big enough, so it isn't there.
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
      className="relative col-span-3 col-start-4 row-span-4 row-start-1 sm:hidden"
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
