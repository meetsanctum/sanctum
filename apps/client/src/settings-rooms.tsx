import type {
  DeviceInfo,
  Floor,
  Language,
  Places,
  Room,
  RoomRemoval,
  RoomArtwork,
} from "@meetsanctum/app-sdk";
import { roomArtworks } from "@meetsanctum/app-sdk";
import {
  artworkOf,
  RoomIllustration,
  Button,
  Input,
  Problem,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import {
  Check,
  ChevronUp,
  Image,
  DoorOpen,
  EllipsisVertical,
  Layers,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { list } from "@meetsanctum/app-sdk/words";

import { Row, Section } from "./components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { coreDevices } from "./core-devices";
import { CoreError, coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { placesSettingsWords, placesWordsIn } from "./places-settings-words";
import {
  EditFloor,
  FloorsSection,
  inOrder,
  type FloorEditing,
} from "./settings-floors";

// Settings → Rooms: the home's floors (settings-floors.tsx), then its rooms,
// which the core keeps, with their floor and how many devices are in each,
// for every client, a shared one too, to add, rename and remove them and put
// each on a floor from its menu. Removing one first says what goes with it,
// which the core works out.

/** A room's line: its floor, then how many devices are in it. */
export function roomDetail(
  language: Language,
  room: Room,
  floors: readonly Floor[],
  devices: readonly DeviceInfo[],
): string {
  const count = devices.filter((device) => device.roomId === room.id).length;
  return [
    floors.find((floor) => floor.id === room.floorId)?.name ?? null,
    placesWordsIn(language).roomDevices(count),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What removing a room takes with it, a sentence each; none when nothing does. */
export function removalWarning(
  language: Language,
  removal: RoomRemoval,
): string[] {
  const words = placesWordsIn(language);
  const lines: string[] = [];
  const [device, ...others] = removal.devices;
  if (device) {
    lines.push(
      others.length === 0
        ? words.deviceMoves(device.name)
        : words.devicesMove(removal.devices.length),
    );
  }
  if (removal.entities.length > 0) {
    const total = removal.entities.reduce((sum, each) => sum + each.count, 0);
    const listed = list(
      language,
      removal.entities.map((each) => words.entityCount(each.count, each.title)),
    );
    lines.push(words.entitiesGo(listed, total));
  }
  if (removal.workflows.length > 0) {
    const names = list(
      language,
      removal.workflows.map((each) => words.quoted(each.name)),
    );
    lines.push(words.roomWorkflows(names, removal.workflows.length));
  }
  return lines;
}

type Editing =
  { action: "add" } | { action: "rename" | "artwork" | "remove"; room: Room };

type Change<T> = (current: T) => T;

export function RoomsSection(props: {
  live: LiveFeed;
  // Opens with Add room, as the dashboard's setup does.
  adding?: boolean;
}) {
  const [places, setPlaces] = useState<Places>();
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [editing, setEditing] = useState<Editing | undefined>(() =>
    props.adding ? { action: "add" } : undefined,
  );
  const [floorEditing, setFloorEditing] = useState<FloorEditing>();
  const { language, words } = useWords(placesSettingsWords);

  // What changed while a refresh was on its way is newer than its answer,
  // so it is applied on top of it, as Devices does.
  const pending = useRef<{
    places: Change<Places>[];
    devices: Change<DeviceInfo[]>[];
  }>(undefined);
  const changePlaces = useCallback((change: Change<Places>) => {
    pending.current?.places.push(change);
    setPlaces((current) => current && change(current));
  }, []);
  const changeDevices = useCallback((change: Change<DeviceInfo[]>) => {
    pending.current?.devices.push(change);
    setDevices(change);
  }, []);

  const refresh = useCallback(async () => {
    const request = {
      places: [] as Change<Places>[],
      devices: [] as Change<DeviceInfo[]>[],
    };
    pending.current = request;
    try {
      const [nextPlaces, nextDevices] = await Promise.all([
        coreJson<Places>("/api/places"),
        coreDevices(),
      ]);
      if (pending.current !== request) return;
      setPlaces(
        request.places.reduce((current, change) => change(current), nextPlaces),
      );
      setDevices(
        request.devices.reduce(
          (current, change) => change(current),
          nextDevices,
        ),
      );
    } finally {
      if (pending.current === request) pending.current = undefined;
    }
  }, []);

  useEffect(() => {
    void refresh().catch(() => undefined);
    return props.live.subscribe({
      message(message) {
        if (message.type === "places") {
          pending.current?.places.push(() => message.places);
          setPlaces(message.places);
        } else if (message.type === "device") {
          changeDevices((current) => {
            const others = current.filter((each) => each.id !== message.id);
            return message.device ? [...others, message.device] : others;
          });
        }
      },
      refresh: () => void refresh().catch(() => undefined),
    });
  }, [refresh, changeDevices, props.live]);

  // Read again rather than apply a saved room: another client may have
  // changed it since, and its live message may have come first, as
  // dashboards.ts does. A removed room cannot come back, so it goes at once,
  // and its devices with it to No room.
  const saved = () => void refresh().catch(() => undefined);
  const removed = (id: string) => {
    changePlaces((current) => ({
      ...current,
      rooms: current.rooms.filter((each) => each.id !== id),
    }));
    changeDevices((current) =>
      current.map((device) =>
        device.roomId === id ? { ...device, roomId: null } : device,
      ),
    );
  };

  // A floor removed takes its rooms off it; they stay, on no floor.
  const floorRemoved = (id: string) =>
    changePlaces((current) => ({
      ...current,
      floors: current.floors.filter((each) => each.id !== id),
      rooms: current.rooms.map((room) =>
        room.floorId === id ? { ...room, floorId: null } : room,
      ),
    }));
  // The new order shows at once, and the core's answer comes live.
  const ordered = (ids: string[]) => {
    changePlaces((current) => inOrder(current, ids));
    void coreJson("/api/places/floors/order", {
      method: "POST",
      json: { ids },
    }).catch(saved);
  };
  const putOnFloor = (room: Room, floorId: string | null) => {
    changePlaces((current) => ({
      ...current,
      rooms: current.rooms.map((each) =>
        each.id === room.id ? { ...each, floorId } : each,
      ),
    }));
    void coreJson("/api/places/rooms/update", {
      method: "POST",
      json: { id: room.id, floorId },
    }).catch(saved);
  };

  return (
    <div lang={language} className="contents">
      {places && (
        <FloorsSection
          places={places}
          onEdit={setFloorEditing}
          onOrder={ordered}
        />
      )}
      <EditFloor
        editing={floorEditing}
        places={places}
        onClose={() => setFloorEditing(undefined)}
        onSaved={saved}
        onRemoved={floorRemoved}
      />
      <Section
        id="settings-rooms"
        title={words.rooms}
        action={
          <Button size="sm" onClick={() => setEditing({ action: "add" })}>
            {words.addRoom}
          </Button>
        }
      >
        {places &&
          (places.rooms.length === 0 ? (
            <p className="m-0 text-[13px] font-medium text-muted-foreground">
              {words.noRooms}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {places.rooms.map((room) => (
                <li key={room.id} className="flex items-center gap-3">
                  <span
                    aria-hidden="true"
                    className="flex size-8 shrink-0 items-center justify-center"
                  >
                    <DoorOpen className="size-4" />
                  </span>
                  <Row
                    title={room.name}
                    detail={roomDetail(language, room, places.floors, devices)}
                  />
                  <RoomMenu
                    room={room}
                    floors={places.floors}
                    onEdit={(action) => setEditing({ action, room })}
                    onFloor={(floorId) => putOnFloor(room, floorId)}
                    onNewFloor={() =>
                      setFloorEditing({ action: "add", roomId: room.id })
                    }
                  />
                </li>
              ))}
            </ul>
          ))}
        <EditRoom
          editing={editing}
          onClose={() => setEditing(undefined)}
          onSaved={saved}
          onRemoved={removed}
        />
      </Section>
    </div>
  );
}

// Not a floor's id, which the core makes as a UUID.
const noFloor = "no-floor";

// A room's ⋮ menu: Rename, its floor, which shows before the home has any
// so a household finds floors where it gives a room its place, and Remove.
function RoomMenu(props: {
  room: Room;
  floors: readonly Floor[];
  onEdit: (action: "rename" | "artwork" | "remove") => void;
  onFloor: (floorId: string | null) => void;
  onNewFloor: () => void;
}) {
  const { language, words } = useWords(placesSettingsWords);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={words.more(props.room.name)}
          className="ms-auto"
        >
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent lang={language} align="end" className="w-44">
        <DropdownMenuItem onSelect={() => props.onEdit("rename")}>
          <Pencil />
          {words.rename}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => props.onEdit("artwork")}>
          <Image />
          {words.artwork}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Layers />
            {words.floor}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent lang={language} className="w-44">
            <DropdownMenuRadioGroup
              value={props.room.floorId ?? noFloor}
              onValueChange={(value) =>
                props.onFloor(value === noFloor ? null : value)
              }
            >
              {props.floors.map((floor) => (
                <DropdownMenuRadioItem key={floor.id} value={floor.id}>
                  {floor.name}
                </DropdownMenuRadioItem>
              ))}
              <DropdownMenuRadioItem value={noFloor}>
                {words.noFloor}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuItem onSelect={props.onNewFloor} className="mt-1">
              <Plus />
              {words.newFloorItem}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => props.onEdit("remove")}
        >
          <Trash2 />
          {words.remove}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Adding or renaming a room, or removing it once the core has said what
// goes with it.
function EditRoom(props: {
  editing?: Editing;
  onClose: () => void;
  onSaved: () => void;
  onRemoved: (id: string) => void;
}) {
  const { language, words } = useWords(placesSettingsWords);
  // What the dialog showed stays while it closes. `current` is what it
  // shows once committed, so an answer for an earlier room is dropped;
  // render writes no refs.
  const [editing, setEditing] = useState(props.editing);
  if (props.editing && props.editing !== editing) setEditing(props.editing);
  const current = useRef<Editing>(undefined);
  useEffect(() => {
    current.current = props.editing;
    return () => {
      current.current = undefined;
    };
  }, [props.editing]);
  const [name, setName] = useState("");
  const [artwork, setArtwork] = useState<RoomArtwork>();
  const [expanded, setExpanded] = useState(false);
  const selected = artwork ?? artworkOf({ name });
  const [removal, setRemoval] = useState<RoomRemoval>();
  // What failed, said in the dialog; `retry` when what goes with a room
  // couldn't be worked out and can be asked again.
  const [problem, setProblem] = useState<{
    title: string;
    reason: string;
    retry?: boolean;
  }>();
  const [working, setWorking] = useState(false);

  const check = (opened: Extract<Editing, { room: Room }>) => {
    setProblem(undefined);
    coreJson<RoomRemoval>(
      `/api/places/rooms/removal?id=${encodeURIComponent(opened.room.id)}`,
    ).then(
      (answer) => {
        if (current.current === opened) setRemoval(answer);
      },
      (error: unknown) => {
        if (current.current === opened)
          setProblem({
            title: words.checkFailed(opened.room.name),
            reason: problemReason(language, error),
            // Gone already: there is nothing to check again.
            retry: !(error instanceof CoreError && error.code === "not_found"),
          });
      },
    );
  };

  useEffect(() => {
    const opened = props.editing;
    setName(opened && opened.action !== "add" ? opened.room.name : "");
    setArtwork(
      opened?.action === "artwork" ? artworkOf(opened.room) : undefined,
    );
    setExpanded(opened?.action === "artwork");
    setRemoval(undefined);
    setProblem(undefined);
    setWorking(false);
    if (opened?.action === "remove") check(opened);
    // Only when it opens: check is new on every render.
  }, [props.editing]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing || working || current.current !== editing) return;
    if (editing.action === "remove" && !removal) return;
    setWorking(true);
    setProblem(undefined);
    try {
      if (editing.action === "add") {
        await coreJson("/api/places/rooms/add", {
          method: "POST",
          json: { name: name.trim(), artwork: selected },
        });
        props.onSaved();
      } else if (editing.action === "artwork") {
        await coreJson("/api/places/rooms/update", {
          method: "POST",
          json: { id: editing.room.id, artwork: selected },
        });
        props.onSaved();
      } else if (editing.action === "rename") {
        await coreJson("/api/places/rooms/update", {
          method: "POST",
          json: { id: editing.room.id, name: name.trim() },
        });
        props.onSaved();
      } else {
        await coreJson("/api/places/rooms/remove", {
          method: "POST",
          json: { id: editing.room.id },
        });
        props.onRemoved(editing.room.id);
      }
      if (current.current === editing) props.onClose();
    } catch (error) {
      if (current.current !== editing) return;
      setWorking(false);
      setProblem({
        title:
          editing.action === "add"
            ? words.addFailed(name.trim())
            : editing.action === "artwork"
              ? words.artworkFailed
              : editing.action === "rename"
                ? words.notRenamed(editing.room.name)
                : words.notRemoved(editing.room.name),
        reason: problemReason(language, error),
      });
    }
  };

  const warning = removal && removalWarning(language, removal);
  const title =
    editing?.action === "artwork"
      ? words.artwork
      : editing?.action === "add"
        ? words.addRoomTitle
        : editing?.action === "rename"
          ? words.renameRoomTitle
          : words.removeTitle(editing?.room.name ?? "");
  const description =
    editing?.action === "artwork"
      ? words.artworkAbout
      : editing?.action === "add"
        ? words.addRoomAbout
        : editing?.action === "rename"
          ? words.renameRoomAbout
          : !removal && !problem
            ? words.lookingAtRemoval
            : words.roomRemovalAbout;

  return (
    <Dialog
      open={!!props.editing}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        lang={language}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <form
          onSubmit={submit}
          className={
            expanded
              ? "flex max-h-[calc(100dvh-5rem)] flex-col gap-3 sm:gap-5"
              : "flex flex-col gap-5"
          }
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription
              className={
                expanded && editing?.action === "add" ? "sr-only" : undefined
              }
            >
              {description}
            </DialogDescription>
          </DialogHeader>
          {editing?.action === "remove"
            ? warning &&
              warning.length > 0 && (
                <ul className="m-0 flex list-disc flex-col gap-1.5 ps-5 text-sm">
                  {warning.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )
            : editing &&
              editing.action !== "artwork" && (
                <Input
                  aria-label={words.name}
                  value={name}
                  maxLength={60}
                  onChange={(event) => setName(event.target.value)}
                  autoFocus
                />
              )}
          {editing?.action === "add" && (
            <Button
              type="button"
              variant="row"
              size="row"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              {!expanded && (
                <span className="relative h-11 w-20 shrink-0 overflow-hidden rounded-md">
                  <RoomIllustration artwork={selected} />
                </span>
              )}
              <span className="flex-1">{words.artwork}</span>
              {expanded ? (
                <ChevronUp aria-hidden="true" />
              ) : (
                <span className="max-w-[47%] text-muted-foreground">
                  {words.illustrations[selected]}
                </span>
              )}
            </Button>
          )}
          {expanded &&
            (editing?.action === "artwork" || editing?.action === "add") && (
              <div
                role="group"
                aria-label={words.artwork}
                className="grid max-h-[min(44dvh,24rem)] min-h-28 grid-cols-2 gap-3 overflow-y-auto p-1"
              >
                {roomArtworks.map((key) => (
                  <div className="h-24" key={key}>
                    <Button
                      type="button"
                      variant="illustration"
                      size="scene"
                      aria-pressed={key === selected}
                      onClick={() => setArtwork(key)}
                    >
                      <RoomIllustration artwork={key} />
                      <span className="relative flex size-full items-end gap-1 bg-linear-to-t from-black/70 to-transparent p-2.5 text-sm">
                        {key === selected && (
                          <Check className="mb-0.5 size-4" aria-hidden="true" />
                        )}
                        {words.illustrations[key]}
                      </span>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
          {/* Asks again what goes with it, apart from Remove. */}
          {editing?.action === "remove" && problem?.retry && (
            <Button
              type="button"
              variant="outline"
              className="-mt-2 self-start"
              onClick={() => {
                if (current.current === editing) check(editing);
              }}
            >
              {words.tryAgain}
            </Button>
          )}
          <DialogFooter
            className={expanded ? "flex-row justify-end" : undefined}
          >
            <Button type="button" variant="outline" onClick={props.onClose}>
              {words.cancel}
            </Button>
            <Button
              type="submit"
              variant={editing?.action === "remove" ? "destructive" : "default"}
              disabled={
                working ||
                (editing?.action === "remove"
                  ? !removal
                  : name.trim().length === 0)
              }
              onClick={(event) => {
                // A double click's second click never removes: once Try
                // again is answered the dialog shrinks, and Remove can move
                // under the pointer.
                if (editing?.action === "remove" && event.detail > 1)
                  event.preventDefault();
              }}
            >
              {editing?.action === "add"
                ? words.add
                : editing?.action !== "remove"
                  ? words.save
                  : working
                    ? words.removing
                    : words.remove}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
