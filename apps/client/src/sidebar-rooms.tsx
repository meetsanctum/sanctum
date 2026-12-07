import type { Places } from "@meetsanctum/app-sdk";
import { Button, icons, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { getShell } from "./shell";
import { SidebarHeading, SidebarItem } from "./sidebar-item";
import { sidebarWords } from "./sidebar-words";
import { tileWords } from "./tile-words";
import { useKeyedHandlers } from "./keyed-handlers";

// The sidebar's rooms. In a home without floors they sit under a Rooms
// heading. Once the home has floors, each floor is a heading of its own in
// its order, its name and a chevron that is always there, with its rooms
// under it in the same column as every other place, so the sidebar reads as
// one list in groups; the rooms on no floor and No room follow under Other
// rooms. A floor's heading only folds its rooms away and back, and a folded
// one says how many it holds. One folded over the page on show keeps that
// room's row under it, since nothing should unfold by itself and the
// sidebar still shows where you are. Each device keeps what it folded, as
// it keeps the sidebar collapsed or not. The rows open pages and fold; none
// switches a light.

const preferenceKey = "sidebar.folded-floors";

function useFolded() {
  const [state, setState] = useState({
    folded: new Set<string>(),
    changed: new Set<string>(),
    isLoaded: false,
  });
  useEffect(() => {
    let isStopped = false;
    async function load() {
      let folded = new Set<string>();
      try {
        const kept = await getShell().preferences.get(preferenceKey);
        const ids: unknown = kept ? JSON.parse(kept) : [];
        if (Array.isArray(ids)) {
          folded = new Set(
            ids.filter((id): id is string => typeof id === "string"),
          );
        }
      } catch {
        // Unreadable preferences leave every floor open.
      }
      if (isStopped) return;
      setState((was) => {
        const next = new Set(folded);
        // A choice made while reading takes precedence for that floor.
        for (const id of was.changed) {
          if (was.folded.has(id)) next.add(id);
          else next.delete(id);
        }
        return { ...was, folded: next, isLoaded: true };
      });
    }
    void load();
    return () => {
      isStopped = true;
    };
  }, []);
  useEffect(() => {
    if (!state.isLoaded || state.changed.size === 0) return;
    // Read before saving so an early choice keeps the other saved folds.
    // Where it cannot be kept, it is remembered until the app restarts.
    void getShell()
      .preferences.set(preferenceKey, JSON.stringify([...state.folded]))
      .catch(() => undefined);
  }, [state]);
  const toggle = (id: string) =>
    setState((was) => {
      const next = new Set(was.folded);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return {
        ...was,
        folded: next,
        changed: new Set(was.changed).add(id),
      };
    });
  return { folded: state.folded, toggle };
}

export function SidebarRooms(props: {
  places: Places | undefined;
  /** The room whose page is on show, if one is. */
  currentRoom: string | null;
  hasNoRoom: boolean;
  isNoRoomCurrent: boolean;
  openRoom: (id: string) => void;
  openNoRoom: () => void;
}) {
  const { folded, toggle } = useFolded();
  const { words } = useWords(sidebarWords);
  const { words: tile } = useWords(tileWords);
  const rooms = props.places?.rooms ?? [];
  const openRoom = useKeyedHandlers(
    props.openRoom,
    rooms.map(({ id }) => id),
  );
  const floors = props.places?.floors ?? [];
  if (rooms.length === 0 && !props.hasNoRoom) return null;
  const known = new Set(floors.map((floor) => floor.id));
  const roomItem = (room: { id: string; name: string }) => (
    <SidebarItem
      key={room.id}
      icon={icons.DoorOpen}
      name={room.name}
      current={props.currentRoom === room.id}
      onSelect={openRoom(room.id)}
    />
  );
  const unfloored = rooms.filter(
    (room) => room.floorId === null || !known.has(room.floorId),
  );
  return (
    <>
      {floors.length === 0 && <SidebarHeading>{words.rooms}</SidebarHeading>}
      {floors.map((floor) => {
        const onIt = rooms.filter((room) => room.floorId === floor.id);
        const isFolded = folded.has(floor.id);
        const shown = isFolded
          ? onIt.filter((room) => room.id === props.currentRoom)
          : onIt;
        const Chevron = isFolded ? icons.ChevronRight : icons.ChevronDown;
        return (
          <div key={floor.id} className="flex flex-col">
            <h2 className="mt-3">
              <Button
                variant="ghost"
                size="fold"
                aria-expanded={!isFolded}
                onClick={() => toggle(floor.id)}
              >
                <span className="min-w-0 truncate text-foreground/65">
                  {floor.name}
                </span>
                <Chevron aria-hidden="true" className="text-foreground/65" />
                {isFolded && onIt.length > 0 && (
                  <span className="ms-auto shrink-0 font-normal text-foreground/65">
                    {onIt.length}
                  </span>
                )}
              </Button>
            </h2>
            {shown.length > 0 && (
              <div
                role="group"
                aria-label={floor.name}
                className="flex flex-col gap-0.5"
              >
                {shown.map(roomItem)}
              </div>
            )}
          </div>
        );
      })}
      {floors.length > 0 && (unfloored.length > 0 || props.hasNoRoom) && (
        <SidebarHeading>{words.otherRooms}</SidebarHeading>
      )}
      {unfloored.map(roomItem)}
      {props.hasNoRoom && (
        <SidebarItem
          icon={icons.SquareDashed}
          name={tile.noRoom}
          current={props.isNoRoomCurrent}
          onSelect={props.openNoRoom}
        />
      )}
    </>
  );
}
