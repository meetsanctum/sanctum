import {
  RoomIllustration,
  artworkOf,
  useAppClient,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  icons,
  NativeSelect,
  NativeSelectOption,
  PageBar,
  PageSection,
  Problem,
  type PageProps,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  day,
  endsFrom,
  nextFreeWindow,
  spanAt,
  step,
  type Span,
} from "../schedules/times.js";
import { moodsWords } from "../words";
import type { Room } from "@meetsanctum/app-sdk";
import { coloursOf } from "../moods/colours.js";
import { stillRoom, type SlotMotion } from "../motion/room-motion.js";
import { roomLights, type Mood } from "./mood-draft";
import { MoodPreview } from "./mood-editing";
import { MotionSection } from "./motion-section";
import {
  endWords,
  lengthWords,
  minuteWords,
  spanWords,
} from "./schedule-words";
import type { RoomSchedule } from "./schedules";
import { useMoodsApp } from "./state";

// The editor of one of a room's scheduled moods, which a row of the room's
// schedule opens, with { room, id }, or Schedule a mood without an id: when,
// then which mood. A start another scheduled mood holds is dimmed and named
// in the From list, and To runs only up to the next one, past midnight, so
// two never overlap. A new one starts at the first free hour, with the
// first of the room's moods not yet scheduled. One column, as the mood's
// editor: the room lit in the chosen mood, the room's moods, When and
// Motion. Cancel and Save are in the top bar; Remove from the schedule, at
// the foot, asks first in an alert, as Delete mood does.

const starts = Array.from({ length: day / step }, (_, index) => index * step);

// The end a span from a new start keeps: its length where it may, else
// the nearest it may.
function endFor(ends: readonly number[], start: number, length: number) {
  const wanted = (start + length) % day || day;
  return ends.includes(wanted)
    ? wanted
    : (ends[Math.min(ends.length, 4) - 1] ?? start);
}

function initial(
  schedule: RoomSchedule,
  moods: readonly Mood[],
  editing: RoomSchedule["scheduled"][number] | undefined,
) {
  if (editing) return editing;
  const free = nextFreeWindow(schedule.scheduled) ?? { start: 0, end: step };
  const scheduled = new Set(schedule.scheduled.map((each) => each.moodId));
  const mood = moods.find((each) => !scheduled.has(each.id)) ?? moods[0];
  return { ...free, moodId: mood?.id ?? "" };
}

export function ScheduledMoodPage(props: PageProps) {
  const { places, moods, schedules } = useMoodsApp();
  const { back } = props;
  const { room: roomId = "", id } = props.params;
  const room = places?.rooms.find((each) => each.id === roomId);
  const schedule = schedules.of(roomId);
  const editing = id
    ? schedule?.scheduled.find((each) => each.id === id)
    : undefined;
  const own = useMemo(
    () => (moods.moods ?? []).filter((mood) => mood.roomId === roomId),
    [moods.moods, roomId],
  );
  const left = useRef(false);
  const leave = useCallback(() => {
    if (left.current) return;
    left.current = true;
    back();
  }, [back]);
  // A room, or a scheduled mood, removed meanwhile leaves the editor.
  const gone =
    (places !== undefined && !room) ||
    (id !== undefined && schedule !== undefined && !editing);
  useEffect(() => {
    if (gone) leave();
  }, [gone, leave]);
  if (gone || !room || !schedule || moods.moods === undefined) return null;
  if (id !== undefined && !editing) return null;
  return (
    <Editor
      key={id ?? "new"}
      room={room}
      requested={props.params.mood}
      schedule={schedule}
      moods={own}
      editing={editing}
      leave={leave}
    />
  );
}

function Editor(props: {
  room: Room;
  requested?: string;
  schedule: RoomSchedule;
  moods: readonly Mood[];
  editing?: RoomSchedule["scheduled"][number];
  leave: () => void;
}) {
  const { schedule, moods, editing, leave } = props;
  const { schedules, devices, motion } = useMoodsApp();
  const client = useAppClient();
  const roomId = schedule.roomId;
  const previous = motion.of(roomId);
  const [trigger, setTrigger] = useState<SlotMotion | null>(
    editing?.motion ?? null,
  );
  const clock = useHomeClock();
  const { language, words } = useWords(moodsWords);
  const lights = roomLights(language, devices, roomId);
  const [draft, setDraft] = useState(() => {
    const first = initial(schedule, moods, editing);
    return {
      start: first.start,
      end: first.end,
      moodId: !editing && props.requested ? props.requested : first.moodId,
    };
  });
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  // What didn't happen, and what to do.
  const [error, setError] = useState<{ title: string; reason: string }>();
  const others = schedule.scheduled.filter((each) => each.id !== editing?.id);
  const ends = endsFrom(others, draft.start);
  const mood = moods.find((each) => each.id === draft.moodId);
  const span: Span = { start: draft.start, end: draft.end };

  const pickStart = (start: number) => {
    const fits = endsFrom(others, start);
    const length = (draft.end - draft.start + day) % day || day;
    setDraft({ ...draft, start, end: endFor(fits, start, length) });
  };

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await schedules.save({
        ...(editing && { id: editing.id }),
        roomId: schedule.roomId,
        ...draft,
        ...(trigger || editing?.motion ? { motion: trigger } : {}),
      });
      if (trigger) void motion.load().catch(() => undefined);
      leave();
    } catch {
      setError({
        title: words.scheduleSaveFailed,
        reason: words.checkSchedule,
      });
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    setBusy(true);
    setError(undefined);
    try {
      await schedules.remove(editing.id);
      leave();
    } catch {
      setError({
        title: words.scheduleRemoveFailed,
        reason: words.checkScheduleNow,
      });
      setConfirming(false);
      setBusy(false);
    }
  };

  // Where else each mood is scheduled, as its row says.
  const timesOf = (moodId: string) => {
    const times = others.filter((each) => each.moodId === moodId);
    return times.length
      ? times.map((each) => spanWords(words, clock, each)).join(", ")
      : moodId === editing?.moodId
        ? words.scheduledHereOnly
        : words.notScheduled;
  };

  return (
    <>
      <PageBar
        title={editing ? words.scheduledMood : words.scheduleMood}
        titleLang={language}
        actions={[
          { id: "cancel", label: words.cancel, disabled: busy, onPress: leave },
          {
            id: "save",
            label: words.save,
            primary: true,
            disabled: busy || !mood || !ends.includes(draft.end),
            onPress: () => void save(),
          },
        ]}
      />
      <div className="mx-auto flex w-full max-w-xl min-w-0 flex-col gap-3 md:gap-4">
        <MoodPreview
          room={props.room}
          look={mood ? coloursOf(mood, lights) : {}}
        />
        <section
          aria-labelledby="mood-heading"
          className="@container flex min-w-0 flex-col gap-2"
        >
          <h2
            id="mood-heading"
            className="m-0 min-h-7 text-[15px] leading-[22px] font-medium"
          >
            {words.mood}
          </h2>
          <div
            role="radiogroup"
            aria-label={words.moodsOf(props.room.name)}
            className="grid grid-cols-2 gap-2 @min-[34rem]:grid-cols-4"
          >
            {moods.map((each) => {
              const chosen = each.id === draft.moodId;
              return (
                <div key={each.id} className="aspect-[1.85] min-w-0">
                  <Button
                    type="button"
                    variant="illustration"
                    size="scene"
                    role="radio"
                    aria-checked={chosen}
                    onClick={() => setDraft({ ...draft, moodId: each.id })}
                  >
                    <RoomIllustration
                      artwork={artworkOf(props.room)}
                      {...coloursOf(each, lights)}
                    />
                    <span className="relative flex size-full min-w-0 items-end bg-linear-to-t from-black/60 to-transparent p-2.5">
                      <span className="min-w-0 text-sm leading-tight font-semibold wrap-anywhere">
                        {each.name}
                      </span>
                      <span className="sr-only">{timesOf(each.id)}</span>
                    </span>
                    {chosen && (
                      <span className="absolute end-2 top-2 grid size-5 place-items-center rounded-full border border-white bg-primary text-primary-foreground">
                        <icons.Check aria-hidden="true" className="size-3.5" />
                      </span>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        </section>
        <PageSection
          id="when-heading"
          title={words.when}
          hint={words.everyDay}
        >
          <div className="flex flex-wrap gap-3 px-2.5 pt-1.5 pb-1">
            <label className="flex min-w-32 flex-1 flex-col gap-1.5">
              <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                {words.from}
              </span>
              <NativeSelect
                className="w-full"
                value={String(draft.start)}
                onChange={(event) => pickStart(Number(event.target.value))}
              >
                {starts.map((start) => {
                  const taken = spanAt(others, start);
                  const by =
                    taken && moods.find((each) => each.id === taken.moodId);
                  return (
                    <NativeSelectOption
                      key={start}
                      value={String(start)}
                      disabled={taken !== undefined}
                    >
                      {taken
                        ? `${minuteWords(clock, start)} · ${by?.name ?? words.taken}`
                        : minuteWords(clock, start)}
                    </NativeSelectOption>
                  );
                })}
              </NativeSelect>
            </label>
            <label className="flex min-w-32 flex-1 flex-col gap-1.5">
              <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                {words.to}
              </span>
              <NativeSelect
                className="w-full"
                value={String(draft.end)}
                onChange={(event) =>
                  setDraft({ ...draft, end: Number(event.target.value) })
                }
              >
                {ends.map((end) => (
                  <NativeSelectOption key={end} value={String(end)}>
                    {end <= draft.start
                      ? words.nextDay(minuteWords(clock, end))
                      : endWords(words, clock, end)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          </div>
          <p className="m-0 px-2.5 pt-1 pb-2.5 text-[13px] leading-[18px] text-muted-foreground">
            {lengthWords(words, span)}
          </p>
        </PageSection>
        <MotionSection
          scheduled
          room={props.room}
          devices={devices}
          motion={
            trigger ? { roomId, turnOn: true, ...trigger } : stillRoom(roomId)
          }
          unseen={{
            motion: !client.app.permissions.includes("devices.read:motion"),
            light: !client.app.permissions.includes("devices.read:sensor"),
          }}
          ask={(permissions) => client.ask(permissions)}
          onChange={(change) =>
            setTrigger((current) => {
              if (change.turnOn === false) return null;
              const { darkerThan = null, turnOffAfter = null } = {
                ...current,
                ...change,
              };
              return { darkerThan, turnOffAfter };
            })
          }
        />
        {trigger &&
          previous &&
          (previous.turnOn || previous.turnOffAfter !== null) && (
            <p className="m-0 text-sm">{words.replaceMotion}</p>
          )}
        {mood && (
          <p className="m-0 shrink-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
            {trigger
              ? words.slotWait(mood.name, minuteWords(clock, draft.start))
              : words.comesOn(minuteWords(clock, draft.start), mood.name)}
            {!trigger &&
              schedule.turnOn === "followSchedule" &&
              ` ${words.untilBrings(minuteWords(clock, draft.end), mood.name)}`}
          </p>
        )}
        {error && <Problem title={error.title}>{error.reason}</Problem>}
        {editing && (
          <>
            <Button
              ref={removeButton}
              variant="destructive"
              onClick={() => setConfirming(true)}
              disabled={busy}
              aria-haspopup="dialog"
              className="max-w-full self-start"
            >
              <span className="leading-tight whitespace-normal">
                {words.removeFromSchedule}
              </span>
            </Button>
            <Dialog
              open={confirming}
              onOpenChange={(open) => {
                if (!open && !busy) setConfirming(false);
              }}
            >
              <DialogContent
                role="alertdialog"
                aria-describedby={undefined}
                onCloseAutoFocus={(event) => {
                  event.preventDefault();
                  removeButton.current?.focus();
                }}
                className="flex w-[22rem] flex-col gap-5 p-5"
              >
                <DialogTitle className="m-0 text-[17px] leading-6 font-semibold wrap-anywhere">
                  {words.takeOff(mood?.name ?? null)}
                </DialogTitle>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    autoFocus
                    disabled={busy}
                    onClick={() => setConfirming(false)}
                  >
                    {words.cancel}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={busy}
                    onClick={() => void remove()}
                  >
                    {words.remove}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </>
        )}
      </div>
    </>
  );
}
