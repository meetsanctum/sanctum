import {
  editLightState,
  type LightDraft,
  type Tile,
} from "@meetsanctum/ui-sdk";
import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ComponentProps,
} from "react";

import { DeviceDetail } from "./device-detail";
import { oneTilePerDevice } from "./device-tile-sections";
import type { LightEdit } from "./frames/bridge";
import { useHomeDevices } from "./home-devices";
import { tileKey } from "./device-tiles";
import { PlaceLightsDetail } from "./place-lights-detail";
import { placeOfLightsKey } from "./room-lights";
import type { Devices } from "./use-devices";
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
  /** A row in Settings → Devices opens it on its Settings. */
  openPage?: "settings";
  draft?: LightDraft & { roomId: Tile["roomId"] };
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
  let editing: LightEdit | undefined;
  const set = (next: Opened) => {
    opened = next;
    if (editing && (!opened.open || !opened.draft)) {
      editing.signal.removeEventListener("abort", close);
      editing.finish();
      editing = undefined;
    }
    for (const listener of listeners) listener();
  };
  const close = () => {
    if (opened.open) set({ ...opened, open: false });
  };
  // Keep drawing the draft while the detail fades out, without retaining
  // the frame or accepting changes once it has closed.
  const editLight =
    (signal: AbortSignal): LightDraft["onCommand"] =>
    (command) => {
      const { draft } = opened;
      if (editing?.signal !== signal || !draft) return;
      editing.onCommand(command);
      set({
        ...opened,
        draft: { ...draft, state: editLightState(draft.state, command) },
      });
    };
  const openFromRoom = (tile: Tile) =>
    set({ key: detailKey(tile), open: true, openFirstPage: true });
  return {
    open: (tile: Tile) =>
      set({ key: detailKey(tile), open: true, openFirstPage: false }),
    openFromRoom,
    openFromApp(tile: Tile, edit?: LightEdit) {
      if (opened.open) return edit?.finish();
      if (!edit) return openFromRoom(tile);
      if (
        edit.signal.aborted ||
        tile.disabled ||
        tile.kind !== "light" ||
        tile.capabilityId !== edit.capability
      ) {
        return edit.finish();
      }
      editing = edit;
      edit.signal.addEventListener("abort", close);
      set({
        key: detailKey(tile),
        open: true,
        openFirstPage: true,
        draft: {
          roomId: tile.roomId,
          capability: edit.capability,
          state: edit.state,
          onCommand: editLight(edit.signal),
        },
      });
    },
    /**
     * A device's detail by its id, as from Settings → Devices: on its
     * Settings, from the tile that stands for it on its room's page.
     */
    openSettings(
      devices: Pick<Devices, "tiles" | "devices">,
      deviceId: string,
    ) {
      const tile = oneTilePerDevice(devices.tiles, devices.devices).find(
        (each) => each.tile.deviceId === deviceId,
      )?.tile;
      if (tile)
        set({
          key: detailKey(tile),
          open: true,
          openFirstPage: true,
          openPage: "settings",
        });
    },
    /** A room's line as a list, from the symbols in its page's top bar. */
    openRoomStatus: (roomId: string) =>
      set({ key: roomStatusKey(roomId), open: true, openFirstPage: false }),
    close,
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
  | "tileKey"
  | "draft"
  | "openFirstPage"
  | "openPage"
  | "open"
  | "onClose"
  | "devices"
  | "isCovering"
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
      draft={current.draft}
      openFirstPage={current.openFirstPage}
      openPage={current.openPage}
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
