import { useCursor } from "./cursor";
import { useHomeClock } from "../home-clock";
import { useWords } from "../language";
import { chartWords } from "./words";

// What a week's charts share: a slot a day across the plot, a mark up to 24
// px wide in the middle of each, and the days' names under them, today's as
// Today.

/** How wide each day's slot and its mark are, across `plot` px. */
export function weekSlots(plot: number, days: number) {
  const slot = plot / Math.max(1, days);
  return { slot, markWidth: Math.max(4, Math.min(24, Math.floor(slot - 8))) };
}

/** The days' names under a week's chart. */
export function WeekNames(props: {
  days: readonly { start: number }[];
  now: number;
  plot: number;
  slot: number;
  labelClass: string;
  today?: string;
  dayName?: (start: number) => string;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(chartWords);
  const { days, plot, slot, dayName = clock.weekdayText } = props;
  const today = clock.startOfDay(props.now);
  return (
    <div
      aria-hidden="true"
      className="relative mt-2 h-[18px]"
      style={{ width: plot }}
    >
      {days.map((day, index) => (
        <span
          key={day.start}
          lang={
            day.start === today
              ? props.today == null
                ? language
                : undefined
              : props.dayName == null
                ? clock.language
                : undefined
          }
          style={{ left: Math.round(slot * (index + 0.5)) }}
          className={`absolute top-0 -translate-x-1/2 text-[13px] leading-[18px] ${props.labelClass}`}
        >
          {day.start === today
            ? (props.today ?? words.today)
            : dayName(day.start)}
        </span>
      ))}
    </div>
  );
}

/** A week's cursor, which points at a day by its start. */
export function useWeekCursor(
  days: readonly { start: number }[],
  plot: number,
) {
  const keyAt = (step: number) => days[step]?.start ?? Number.NaN;
  return useCursor<number>({
    width: plot,
    steps: days.length,
    keyAt,
    stepOf: (start) => {
      const step = days.findIndex((day) => day.start === start);
      return step < 0 ? null : step;
    },
    keyAtX: (pointerX, wide) =>
      keyAt(
        Math.min(
          days.length - 1,
          Math.floor((pointerX / wide) * Math.max(1, days.length)),
        ),
      ),
  });
}
