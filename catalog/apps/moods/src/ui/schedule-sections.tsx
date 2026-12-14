import {
  Button,
  icons,
  PageSection,
  tileIconOf,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useEffect, useState, type ReactNode } from "react";

import {
  byStart,
  day,
  holds,
  nextFreeWindow,
  windowsOf,
} from "../schedules/times.js";
import type { TurnOnBehaviour } from "../schedules/store.js";
import { moodsWords } from "../words";
import type { Mood } from "./mood-draft";
import {
  minuteOfDay,
  minuteWords,
  spanWords,
  turnOnWords,
} from "./schedule-words";
import type { RoomSchedule } from "./schedules";
import { controlWidth } from "./mood-editing";

// The Schedule and Turning the lights on sections of Moods' page for a
// room: the room's day as a bar, with a row for each scheduled mood and one
// to schedule another, and the two ways its lights may turn on, with what
// turning them on brings now. They are the household's, so they are the same
// on every device.

/** The time, kept to the minute while a page shows it. */
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** A row's icon in a rounded square, as Moods' rows start. */
export function Squircle(props: { children: ReactNode }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-[6px] bg-foreground/8 [&_svg]:size-4">
      {props.children}
    </span>
  );
}

function RowText(props: { name: string; line: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="truncate text-[15px] leading-5 font-medium">
        {props.name}
      </span>
      <span className="truncate text-[13px] leading-[18px] text-muted-foreground">
        {props.line}
      </span>
    </span>
  );
}

const percent = (minute: number) => `${(minute / day) * 100}%`;

/**
 * The room's day from midnight to midnight: each scheduled mood where it
 * holds, the one holding now in the ink, and where it is now. The rows
 * under it say the same in words, for a screen reader too.
 */
export function DayBar(props: {
  scheduled: RoomSchedule["scheduled"];
  moods: ReadonlyMap<string, Mood>;
  minute: number;
}) {
  const { scheduled, moods, minute } = props;
  const clock = useHomeClock();
  const { words } = useWords(moodsWords);
  const summary = scheduled.length
    ? scheduled
        .map(
          (span) =>
            `${moods.get(span.moodId)?.name ?? words.aMood} ${spanWords(words, clock, span)}`,
        )
        .join(", ")
    : words.nothingScheduled;
  return (
    <div className="flex flex-col gap-1.5 px-2.5 pt-2.5 pb-3">
      <div
        role="img"
        aria-label={words.dayNow(summary, minuteWords(clock, minute))}
        className="relative h-11 overflow-hidden rounded-sm bg-foreground/5"
      >
        {scheduled.flatMap((span) => {
          const mood = moods.get(span.moodId);
          const Icon = mood ? tileIconOf[mood.icon] : icons.Sparkles;
          const now = holds(span, minute);
          return windowsOf(span).map((part) => (
            <span
              key={`${span.id}-${part.start}`}
              style={{
                left: `calc(${percent(part.start)} + 1px)`,
                width: `calc(${percent(part.end - part.start)} - 2px)`,
              }}
              className={`absolute inset-y-0 flex items-center gap-1.5 overflow-hidden rounded-[6px] px-2 text-[13px] leading-[18px] font-medium whitespace-nowrap ${
                now
                  ? "bg-foreground text-background"
                  : "bg-foreground/12 text-foreground"
              }`}
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" />
              {mood?.name}
            </span>
          ));
        })}
        <span
          aria-hidden="true"
          style={{ left: percent(minute) }}
          className="absolute inset-y-0 -ms-px w-0.5 bg-background"
        />
      </div>
      <div
        aria-hidden="true"
        className="relative h-[18px] text-[13px] leading-[18px] text-muted-foreground tabular-nums"
      >
        <span className="absolute start-0">{minuteWords(clock, 0)}</span>
        <span className="absolute start-1/4 -translate-x-1/2 max-sm:hidden">
          {minuteWords(clock, day / 4)}
        </span>
        <span className="absolute start-1/2 -translate-x-1/2">
          {minuteWords(clock, day / 2)}
        </span>
        <span className="absolute start-3/4 -translate-x-1/2 max-sm:hidden">
          {minuteWords(clock, (day * 3) / 4)}
        </span>
        <span className="absolute end-0">{minuteWords(clock, day)}</span>
      </div>
    </div>
  );
}

/** A room's schedule: its day, its scheduled moods and a way to add one. */
export function ScheduleSection(props: {
  schedule: RoomSchedule;
  moods: readonly Mood[];
  now: Date;
  open: (id?: string) => void;
}) {
  const { schedule, now } = props;
  const clock = useHomeClock();
  const { words } = useWords(moodsWords);
  const minute = minuteOfDay(clock, now);
  const moods = new Map(props.moods.map((mood) => [mood.id, mood]));
  const scheduled = byStart(schedule.scheduled);
  const free = nextFreeWindow(scheduled);
  return (
    <div className="flex flex-col gap-2">
      <PageSection
        id="schedule-heading"
        title={words.schedule}
        hint={words.everyDay}
      >
        <DayBar scheduled={scheduled} moods={moods} minute={minute} />
        {scheduled.map((span) => {
          const mood = moods.get(span.moodId);
          const Icon = mood ? tileIconOf[mood.icon] : icons.Sparkles;
          return (
            <Button
              variant="row"
              size="row"
              key={span.id}
              type="button"

              onClick={() => props.open(span.id)}
            >
              <Squircle>
                <Icon aria-hidden="true" />
              </Squircle>
              <RowText
                name={mood?.name ?? words.aMood}
                line={[
                  spanWords(words, clock, span),
                  span.motion && words.onWithMotion,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
              {holds(span, minute) && (
                <span className="shrink-0 text-[13px] leading-[18px] font-medium">
                  {words.now}
                </span>
              )}
              <icons.ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
            </Button>
          );
        })}
        <Button
          variant="row"
          size="row"
          type="button"

          disabled={!free || props.moods.length === 0}
          onClick={() => props.open()}
        >
          <Squircle>
            <icons.Plus aria-hidden="true" />
          </Squircle>
          <RowText
            name={words.scheduleMood}
            line={
              props.moods.length === 0
                ? words.makeMoodFirst
                : free
                  ? words.isFree(spanWords(words, clock, free))
                  : words.dayIsFull
            }
          />
        </Button>
      </PageSection>
      <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
        {scheduled.some((span) => span.motion)
          ? words.scheduleWithMotion
          : words.scheduleNote}
      </p>
    </div>
  );
}

// Each worded by the words under its value, its line by those under the
// value with Line after it.
const choices: {
  value: TurnOnBehaviour;
  line: `${TurnOnBehaviour}Line`;
  icon: typeof icons.CalendarClock;
}[] = [
  {
    value: "followSchedule",
    line: "followScheduleLine",
    icon: icons.CalendarClock,
  },
  { value: "asTheyWere", line: "asTheyWereLine", icon: icons.RotateCcw },
];

/** How the room's lights turn on, and what that brings now. */
export function TurnOnSection(props: {
  schedule: RoomSchedule;
  moods: readonly Mood[];
  lightName: (light: { device: string; capability: string }) => string;
  now: Date;
  onChoose: (turnOn: TurnOnBehaviour) => void;
}) {
  const { schedule, now } = props;
  const clock = useHomeClock();
  const said = useWords(moodsWords);
  const { words } = said;
  const bringsNow = turnOnWords({
    said,
    schedule,
    moodNames: new Map(props.moods.map((mood) => [mood.id, mood.name])),
    lightName: props.lightName,
    minute: minuteOfDay(clock, now),
    now,
    clock,
  });
  return (
    <div className={`flex flex-col gap-2 ${controlWidth}`}>
      <PageSection id="turn-on-heading" title={words.turningOn}>
        <div
          role="radiogroup"
          aria-labelledby="turn-on-heading"
          className="flex flex-col gap-0.5"
        >
          {choices.map((choice) => {
            const chosen = schedule.turnOn === choice.value;
            return (
              <Button
                variant="row"
                size="row"
                key={choice.value}
                type="button"
                role="radio"
                aria-checked={chosen}

                onClick={() => {
                  if (!chosen) props.onChoose(choice.value);
                }}
              >
                <Squircle>
                  <choice.icon aria-hidden="true" />
                </Squircle>
                <RowText name={words[choice.value]} line={words[choice.line]} />
                {chosen && (
                  <icons.Check
                    aria-hidden="true"
                    className="size-5 shrink-0 text-(--action)"
                  />
                )}
              </Button>
            );
          })}
        </div>
      </PageSection>
      <p
        aria-live="polite"
        className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground"
      >
        {bringsNow}
      </p>
    </div>
  );
}
