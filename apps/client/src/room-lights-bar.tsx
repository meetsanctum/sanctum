import {
  Button,
  icons,
  useShowFailed,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";
import { useLayoutEffect, useRef } from "react";

import { EdgeVeil } from "./edge-veil";
import { placeWords } from "./place-words";
import type { LightsPress } from "./room-lights";

// A room's lights' switch pinned to the foot of its page on a small screen
// (room-lights-bar.css), where the Lights tile's round is too small to find
// without looking: a hand coming in through the door reaches the bottom
// edge, and nothing there moves as the page scrolls or the room's row
// grows. It says what a press does, Turn on lights or Turn off lights, and
// is White while any light is on. It switches as the tile's round does,
// off while any light is on and the room on by its rule while none is
// (useLightsPress), and is disabled while every light is offline. The
// Lights tile stays, for dimming and the detail.
//
// It lies on an edge veil (edge-veil.tsx), so lit tiles under it don't
// compete with its words. It marks the screen while it is there, so the
// notification bar's tab rises above it: an attribute on the screen, not a
// :has() over it, which would have the browser check the whole screen's
// styles again for each element a page puts in it.
export function RoomLightsBar(props: {
  tile: Tile;
  roomName: string;
  pressing: LightsPress;
}) {
  const { pressing } = props;
  const { words } = useWords(placeWords);
  const { surface, wash } = useShowFailed(pressing.failures);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const screen = bar.current?.closest<HTMLElement>(".home-screen");
    if (!screen) return;
    screen.dataset.lightsBar = "";
    return () => {
      delete screen.dataset.lightsBar;
    };
  }, []);
  const { isOn } = pressing;
  return (
    <div ref={bar} className="room-lights-bar">
      <EdgeVeil className="room-lights-bar-veil" fade={48} />
      <Button
        ref={surface}
        variant="lights-bar"
        size="lights-bar"
        className="relative"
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
        <icons.Power aria-hidden="true" className="relative" />
        <span className="relative">
          {isOn ? words.turnOffLights : words.turnOnLights}
        </span>
      </Button>
    </div>
  );
}
