import type { Tile } from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from "react";

import { DeviceDetail } from "./device-detail";
import { useHomeDevices } from "./home-devices";
import { tileKey } from "./device-tiles";
import { PlaceLightsDetail } from "./place-lights-detail";
import { placeOfLightsKey } from "./room-lights";
import {
  roomOfStatusKey,
  RoomStatusDetail,
  roomStatusKey,
} from "./room-status-detail";

type Opened = {
  /** The tile whose detail is open, kept while it closes. */
  key: string | null;
  open: boolean;
  /** A room's tile opens on the device's first page. */
  openFirstPage: boolean;
};

// Grouped tiles keep their key even when they show a different capability.
// A room's or a floor's Lights stand for no device and open by their own key.
const detailKey = (tile: Tile) =>
  placeOfLightsKey(tile.key)
    ? tile.key
    : tileKey(tile.deviceId, tile.capabilityId);

// Which device's detail is open, or which room's or floor's lights'
// (place-lights-detail.tsx), or which room's line as a list
// (room-status-detail.tsx), kept apart from Home's own state: opening or
// closing a detail then draws only the detail, not the whole shell under it.
function createOpenDevice() {
  let opened: Opened = { key: null, open: false, openFirstPage: false };
  const listeners = new Set<() => void>();
  const set = (next: Opened) => {
    opened = next;
    for (const listener of listeners) listener();
  };
  const openFromRoom = (tile: Tile) =>
    set({ key: detailKey(tile), open: true, openFirstPage: true });
  return {
    open: (tile: Tile) =>
      set({ key: detailKey(tile), open: true, openFirstPage: false }),
    openFromRoom,
    openFromApp(tile: Tile) {
      if (!opened.open) openFromRoom(tile);
    },
    /**
     * A device's detail by its id, as from Settings → Devices: on its first
     * page, as its room's tile opens it. Every device has a tile, one of its
     * own where none of its parts has one, so its first stands for it.
     */
    openById(tiles: readonly Tile[], deviceId: string) {
      const tile = tiles.find((each) => each.deviceId === deviceId);
      if (tile) openFromRoom(tile);
    },
    /** A room's line as a list, from the symbols in its page's top bar. */
    openRoomStatus: (roomId: string) =>
      set({ key: roomStatusKey(roomId), open: true, openFirstPage: false }),
    close: () => {
      if (opened.open) set({ ...opened, open: false });
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    read: () => opened,
  };
}

export type OpenDevice = ReturnType<typeof createOpenDevice>;

export function useOpenDevice() {
  return useMemo(createOpenDevice, []);
}

type DetailProps = Omit<
  ComponentProps<typeof DeviceDetail>,
  "tileKey" | "openFirstPage" | "open" | "onClose" | "devices" | "isCovering"
>;

/**
 * The open device's detail, the only part that draws as it opens or closes.
 * It is there from when one opens until it has gone, its fade out ended, and
 * only then reads the devices: a closed detail drew again with each change.
 */
export function OpenDeviceDetail(props: DetailProps & { opened: OpenDevice }) {
  const { opened, onCovering, ...detail } = props;
  const current = useSyncExternalStore(opened.subscribe, opened.read);
  const [isCovering, setIsCovering] = useState(false);
  const covering = useCallback(
    (covers: boolean) => {
      setIsCovering(covers);
      onCovering(covers);
    },
    [onCovering],
  );
  if (!current.open && !isCovering) return null;
  return (
    <ShownDetail
      {...detail}
      onCovering={covering}
      tileKey={current.key}
      openFirstPage={current.openFirstPage}
      open={current.open}
      isCovering={isCovering}
      onClose={opened.close}
    />
  );
}

function ShownDetail(
  props: Omit<ComponentProps<typeof DeviceDetail>, "devices">,
) {
  const devices = useHomeDevices();
  const place = placeOfLightsKey(props.tileKey);
  const room = roomOfStatusKey(props.tileKey);
  if (room !== null) {
    return (
      <RoomStatusDetail
        container={props.container}
        roomId={room}
        open={props.open}
        onClose={props.onClose}
        onCovering={props.onCovering}
        devices={devices}
      />
    );
  }
  return place ? (
    <PlaceLightsDetail
      container={props.container}
      place={place}
      open={props.open}
      onClose={props.onClose}
      onCovering={props.onCovering}
      devices={devices}
    />
  ) : (
    <DeviceDetail {...props} devices={devices} />
  );
}
