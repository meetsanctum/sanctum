import type { Floor, Places } from "@meetsanctum/app-sdk";
import { Button, icons, useWords, type Tile } from "@meetsanctum/ui-sdk";
import type { ReactNode } from "react";

import { placeWords } from "./place-words";
import { placesSettingsWords } from "./places-settings-words";

// Rooms under their floors, as Home and the category pages show them once
// the home has floors: each floor in the household's order, then the rooms
// on none under "Other rooms". A floor's heading is one row: the layers
// mark and its name. On Home and Lights' page the name of a floor with
// lights is a button, which opens the detail of all its lights at once, as
// a room's Lights tile opens its room's (place-lights-detail.tsx). It looks
// like the heading it is until a pointer is on it, as a room's heading
// does, and says no more than the name: what its lights are doing is in its
// description, for a screen reader. It has no chevron, which opens a page,
// as a room's heading opens its room. Wider
// than a phone, the mark hangs at the leading edge, out of the reading
// line, and everything of the floor aligns with its name, as
// the sidebar indents rooms under their floor. The rooms and the Other
// rooms heading share an inset equal to the mark's width plus its gap.
// On a phone, the mark leads the heading's line, and the rooms and the
// Other rooms heading start at the page's edge. A home with no floors
// shows its rooms with no floor headings or indent.

/** What a floor's group holds: the floor, or none for the rooms on no floor. */
export type FloorGroup<T> = { floor: Floor | null; items: T[] };

/**
 * Items by the floor of their room, the floors in the household's order,
 * then those on no floor, in no room or in a room the home no longer has;
 * none while the home has no floors. Groups with nothing in them go.
 */
export function byFloor<T>(
  places: Places | undefined,
  items: readonly T[],
  roomOf: (item: T) => string | null,
): FloorGroup<T>[] | null {
  if (!places || places.floors.length === 0) return null;
  const floorOf = new Map(places.rooms.map((room) => [room.id, room.floorId]));
  const known = new Set(places.floors.map((floor) => floor.id));
  const on = (item: T) => {
    const roomId = roomOf(item);
    const floorId = roomId === null ? null : (floorOf.get(roomId) ?? null);
    return floorId !== null && known.has(floorId) ? floorId : null;
  };
  return [
    ...places.floors.map((floor) => ({
      floor,
      items: items.filter((item) => on(item) === floor.id),
    })),
    { floor: null, items: items.filter((item) => on(item) === null) },
  ].filter((group) => group.items.length > 0);
}

/** The rooms on a floor, by id. */
export const roomsOn = (places: Places | undefined, floor: Floor) =>
  new Set(
    (places?.rooms ?? [])
      .filter((room) => room.floorId === floor.id)
      .map((room) => room.id),
  );

export function FloorSection(props: {
  floor: Floor | null;
  /** Its heading's id, unique on the page. */
  id: string;
  /** Its lights as one (room-lights.tsx), and what opens their detail. */
  lights?: { tile: Tile; onOpen: (tile: Tile) => void };
  children: ReactNode;
}) {
  const { floor, lights } = props;
  const { language, words } = useWords(placesSettingsWords);
  const { language: lightsLanguage, words: lightsWords } = useWords(placeWords);
  const describedBy = `${props.id}-lights`;
  return (
    <section
      aria-labelledby={props.id}
      className="flex shrink-0 flex-col gap-5"
    >
      <div className={`flex items-center gap-2${floor ? "" : " sm:ps-6.5"}`}>
        {floor && (
          <icons.Layers aria-hidden="true" className="size-4.5 shrink-0" />
        )}
        <h2
          id={props.id}
          lang={floor ? undefined : language}
          className="m-0 min-w-0 text-[17px] leading-[22px] font-semibold"
        >
          {floor && lights ? (
            <Button
              variant="ghost"
              size="heading"
              type="button"
              aria-haspopup="dialog"
              aria-describedby={describedBy}
              onClick={() => lights.onOpen(lights.tile)}
            >
              {floor.name}
            </Button>
          ) : (
            (floor?.name ?? words.otherRooms)
          )}
        </h2>
        {floor && lights && (
          <span id={describedBy} lang={lightsLanguage} hidden>
            {lightsWords.statusLabel(lights.tile.name, lights.tile.status)}
          </span>
        )}
      </div>
      <div className="flex min-w-0 flex-col gap-8 sm:ps-6.5">
        {props.children}
      </div>
    </section>
  );
}
