import { useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { useEffect } from "react";

import { Overlay } from "./overlay";
import { placeWords } from "./place-words";
import { unitOf } from "./readings";
import { roomLine } from "./room-line";
import { RoomLineList } from "./room-line-view";
import type { Devices } from "./use-devices";

// What the symbols at the end of a room page's top bar say, in words: the
// room's line as a list, one piece a row, as a wider line would say it,
// and nothing more. It closes once the room or its line has gone.

const statusPrefix = "room-status:";

/** The key that opens a room's line as a list. */
export const roomStatusKey = (roomId: string) => `${statusPrefix}${roomId}`;

/** The room whose line this key opens, or null for any other key. */
export const roomOfStatusKey = (key: string | null) =>
  key?.startsWith(statusPrefix) ? key.slice(statusPrefix.length) : null;

export function RoomStatusDetail(props: {
  container: HTMLElement | null;
  roomId: string;
  open: boolean;
  onClose: () => void;
  onCovering: (covering: boolean) => void;
  devices: Devices;
}) {
  const { devices, onClose } = props;
  const clock = useHomeClock();
  const { language } = useWords(placeWords);
  const room = devices.places?.rooms.find((each) => each.id === props.roomId);
  const line =
    room &&
    roomLine(
      language,
      clock,
      devices.tiles.filter((tile) => tile.roomId === room.id),
      unitOf(devices),
      Date.now(),
    );
  const gone = props.open && devices.places !== undefined && (!room || !line);
  useEffect(() => {
    if (gone) onClose();
  }, [gone, onClose]);

  return (
    <Overlay
      container={props.container}
      open={props.open && !!room && !!line}
      onClose={props.onClose}
      onCovering={props.onCovering}
      title={room?.name ?? ""}
      isDonePrimary
    >
      <div
        data-slot="overlay-content"
        className="flex min-h-0 justify-center overflow-y-auto ps-[calc(24px+env(safe-area-inset-left))] pe-[calc(24px+env(safe-area-inset-right))] pt-2 pb-[calc(24px+env(safe-area-inset-bottom))]"
      >
        {line && <RoomLineList line={line} />}
      </div>
    </Overlay>
  );
}
