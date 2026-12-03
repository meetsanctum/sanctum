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
import { roomOfLightsKey } from "./room-lights";
import { RoomLightsDetail } from "./room-lights-detail";

type Opened = {
  /** The tile whose detail is open, kept while it closes. */
  key: string | null;
  open: boolean;
  /** A room's tile opens on the device's first page. */
  openFirstPage: boolean;
};

// Grouped tiles keep their key even when they show a different capability.
// A room's Lights tile stands for no device and opens by its own key.
const detailKey = (tile: Tile) =>
  roomOfLightsKey(tile.key)
    ? tile.key
    : tileKey(tile.deviceId, tile.capabilityId);

// Which device's detail is open, or which room's Lights tile's
// (room-lights-detail.tsx), kept apart from Home's own state: opening or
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
  const roomId = roomOfLightsKey(props.tileKey);
  return roomId ? (
    <RoomLightsDetail
      container={props.container}
      roomId={roomId}
      open={props.open}
      onClose={props.onClose}
      onCovering={props.onCovering}
      devices={devices}
    />
  ) : (
    <DeviceDetail {...props} devices={devices} />
  );
}
