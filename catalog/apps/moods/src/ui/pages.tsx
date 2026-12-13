import {
  Button,
  icons,
  PageBar,
  type PageProps,
  artworkOf,
  RoomIllustration,
  Problem,
  TileMenu,
  tileIconOf,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useState } from "react";
import type { Room } from "@meetsanctum/app-sdk";
import { coloursOf } from "../moods/colours.js";
import { activeMood } from "../moods/light-states.js";
import { lightsOf } from "../moods/smart.js";
import { lightsInRoom } from "../targets.js";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";

import { byStart, holds, nextFreeWindow } from "../schedules/times.js";
import { moodsWords, type MoodsWords } from "../words";
import { roomLights } from "./mood-draft";

import { motionLine } from "./motion-words";
import { useNow } from "./schedule-sections";
import { endWords, minuteOfDay, minuteWords } from "./schedule-words";
import type { RoomSchedule } from "./schedules";
import { useMoodsApp } from "./state";

// The scheduled mood holding now, else the next to start, by name.
function scheduleWords(
  words: MoodsWords,
  schedule: RoomSchedule | undefined,
  names: ReadonlyMap<string, string>,
  minute: number,
  clock: HomeClock,
) {
  const scheduled = byStart(schedule?.scheduled ?? []);
  const now = scheduled.find((span) => holds(span, minute));
  if (now) {
    return {
      id: now.id,
      motion: !!now.motion,
      words: words.holdsUntil(
        names.get(now.moodId) ?? words.aMood,
        endWords(words, clock, now.end),
      ),
    };
  }
  const next = scheduled.find((span) => span.start > minute) ?? scheduled[0];
  if (!next) return null;
  return {
    id: next.id,
    motion: !!next.motion,
    words: words.nextAt(
      names.get(next.moodId) ?? words.aMood,
      minuteWords(clock, next.start),
    ),
  };
}

export function MainPage(props: PageProps) {
  const { devices, places } = useMoodsApp();
  const { language, words } = useWords(moodsWords);
  const now = useNow();
  const clock = useHomeClock();
  const rooms = (places?.rooms ?? []).filter(
    (room) => roomLights(language, devices, room.id).length,
  );
  const first = rooms.length === 1 ? rooms[0] : undefined;
  return (
    <>
      <PageBar
        title={words.name}
        titleLang={language}
        actions={[
          {
            id: "new",
            label: words.newMood,
            primary: true,
            disabled: !rooms.length,
            onPress: () => props.open("mood", first ? { room: first.id } : {}),
          },
        ]}
      />
      {places && !rooms.length && (
        <p className="m-0 px-2.5 py-2 text-[15px] leading-[22px] text-muted-foreground">
          {words.noRooms}
        </p>
      )}
      {rooms.map((room) => (
        <RoomGallery
          key={room.id}
          room={room}
          open={props.open}
          clock={clock}
          minute={minuteOfDay(clock, now)}
        />
      ))}
    </>
  );
}

function RoomGallery({
  room,
  open,
  minute,
  clock,
}: {
  room: Room;
  open: PageProps["open"];
  minute: number;
  clock: HomeClock;
}) {
  const { devices, moods, schedules, motion } = useMoodsApp();
  const { language, words } = useWords(moodsWords);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const [deleting, setDeleting] = useState<string>();
  const own = (moods.moods ?? []).filter((mood) => mood.roomId === room.id);
  const lights = lightsInRoom(devices, room.id);
  const allLights = roomLights(language, devices, room.id);
  const selected = activeMood(
    own.map((m) => ({
      id: m.id,
      includeNewLights: m.includeNewLights,
      lights: lightsOf(m, lights),
    })),
    lights,
  );
  const schedule = schedules.of(room.id);
  const held = scheduleWords(
    words,
    schedule,
    new Map(own.map((m) => [m.id, m.name])),
    minute,
    clock,
  );
  const current = motion.of(room.id);
  const newMood = () => open("mood", { room: room.id });
  const run = async (id: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const result = await moods.run(id);
      if (result.failed.length || !result.switched)
        setProblem(words.previewFailed);
    } catch {
      setProblem(words.previewFailed);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string, name: string) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await moods.remove(id);
      setDeleting(undefined);
      void schedules.load().catch(() => undefined);
    } catch {
      setProblem({ title: words.deleteFailed(name), reason: words.checkMoods });
    } finally {
      setBusy(false);
    }
  };
  const confirmation = own.find((m) => m.id === deleting);
  const ScheduleIcon = held?.motion ? icons.Footprints : icons.Clock;
  return (
    <section className="flex shrink-0 flex-col gap-2" aria-label={room.name}>
      <div className="flex min-w-0 items-center gap-2">
        <h2 className="m-0 min-w-0 flex-1">
          <Button
            variant="ghost"
            size="bar-wide"
            className="-ms-2 max-w-full"
            onClick={() => open("room", { placeId: room.id })}
          >
            <span className="truncate text-xl font-semibold tracking-tight">
              {room.name}
            </span>
            <icons.ChevronRight
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
          </Button>
        </h2>
        {held && (
          <Button
            variant="ghost"
            size="bar-wide"
            className="max-w-[52%]"
            onClick={() => open("scheduled", { room: room.id, id: held.id })}
          >
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
              <ScheduleIcon className="size-3.5" aria-hidden="true" />
              <span className="truncate">{held.words}</span>
              {held.motion && (
                <span className="sr-only">{words.onWithMotion}</span>
              )}
            </span>
          </Button>
        )}
        <Button
          variant="tile"
          size="bar"
          aria-label={words.newIn(room.name)}
          onClick={newMood}
        >
          <icons.Plus aria-hidden="true" />
        </Button>
      </div>
      {current && (current.turnOn || current.turnOffAfter !== null) && (
        <span className="text-sm text-muted-foreground">
          {motionLine(words, current)}
        </span>
      )}
      {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
      {confirmation && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-2 rounded-md bg-card p-3"
        >
          <span className="me-auto text-sm">
            {words.deleteAsk(
              confirmation.name,
              !!schedule?.scheduled.some((s) => s.moodId === confirmation.id),
            )}
          </span>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => setDeleting(undefined)}
          >
            {words.cancel}
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => void remove(confirmation.id, confirmation.name)}
          >
            {words.delete}
          </Button>
        </div>
      )}
      {moods.moods && !own.length && (
        <Button variant="tile" size="card" onClick={newMood}>
          <icons.Plus aria-hidden="true" />
          {words.firstMood}
        </Button>
      )}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-3">
        {own.map((mood) => {
          const Icon = tileIconOf[mood.icon];
          const active = mood.id === selected;
          const slot = schedule?.scheduled.find(
            (span) => span.moodId === mood.id,
          );
          return (
            <div
              key={mood.id}
              className="relative aspect-[1.96] min-h-28 max-h-48 min-w-0"
            >
              <Button
                variant="illustration"
                size="scene"
                aria-pressed={active}
                aria-label={words.runIn(mood.name, room.name)}
                disabled={!lights.length || busy}
                onClick={() => void run(mood.id)}
              >
                <RoomIllustration
                  artwork={artworkOf(room)}
                  {...coloursOf(mood, allLights)}
                />
                <span className="relative flex size-full min-w-0 flex-col justify-between p-4">
                  <span
                    className={
                      active
                        ? "grid size-9 place-items-center rounded-full bg-white text-(--carbon)"
                        : "grid size-9 place-items-center rounded-full bg-white/15"
                    }
                  >
                    <Icon aria-hidden="true" className="size-[18px]" />
                  </span>
                  <span className="truncate text-lg leading-tight font-semibold tracking-tight">
                    {mood.name}
                  </span>
                </span>
              </Button>
              <div className="absolute end-0.5 top-0.5">
                <TileMenu
                  label={words.moreIn(mood.name, room.name)}
                  items={[
                    {
                      icon: icons.Pencil,
                      label: words.edit(mood.name),
                      onSelect: () =>
                        open("mood", { room: room.id, id: mood.id }),
                    },
                    {
                      icon: icons.Copy,
                      label: words.duplicate,
                      onSelect: () =>
                        open("mood", { room: room.id, copy: mood.id }),
                    },
                    {
                      icon: icons.Clock,
                      label: words.schedule,
                      disabled:
                        !schedule ||
                        (!slot && !nextFreeWindow(schedule.scheduled)),
                      onSelect: () =>
                        open(
                          "scheduled",
                          slot
                            ? { room: room.id, id: slot.id }
                            : { room: room.id, mood: mood.id },
                        ),
                    },
                    {
                      icon: icons.Trash2,
                      label: words.delete,
                      destructive: true,
                      onSelect: () => setDeleting(mood.id),
                    },
                  ]}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
