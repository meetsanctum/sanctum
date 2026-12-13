import { PageSection, number, useWords } from "@meetsanctum/ui-sdk";
import type { Snapshot } from "../model";
import { litres, type oil } from "../oil";
import { energyWords } from "../words";

// Only the recorded levels and purchase steps are known. The dashed section
// starts at the latest recorded entry and stops at the household's reserve.
export function Level({
  data,
  info,
  on,
}: {
  data: Snapshot;
  info: ReturnType<typeof oil>;
  on: (day: string) => string;
}) {
  const { language, words: w } = useWords(energyWords);
  const { capacity, reserve } = data.settings;
  const first = data.entries[0],
    last = data.entries.at(-1);
  if (!first || !last || first.date === last.date) return null;
  const end =
    info.reserveDate && info.reserveDate > last.date
      ? info.reserveDate
      : last.date;
  const start = Date.parse(first.date);
  const span = Date.parse(end) - start;
  const x = (day: string) => (100 * (Date.parse(day) - start)) / span;
  const y = (amount: number) => 100 - (100 * amount) / capacity;
  let amount = 0;
  const path: string[] = [];
  const dots = data.entries.map((entry) => {
    const before = amount;
    const at = x(entry.date);
    if (entry.kind === "delivery") {
      path.push("M" + at + " " + y(before));
      amount += entry.litres;
    } else amount = litres(entry.level, capacity);
    const gap =
      entry.kind === "reading" && (entry.correction || amount > before);
    path.push((gap || path.length === 0 ? "M" : "L") + at + " " + y(amount));
    return { at, level: y(amount) };
  });
  const forecast = end !== last.date;
  return (
    <PageSection
      id="level"
      title={w.level}
      hint={forecast ? w.estimate : undefined}
    >
      <div className="flex flex-col gap-2 px-2.5 py-3 text-[13px] text-muted-foreground">
        <div className="flex flex-wrap gap-4">
          <span>
            <span
              aria-hidden
              className="me-1 inline-block w-5 align-middle border-t-2 border-(--ember)"
            />
            {w.recorded}
          </span>
          {forecast && (
            <span>
              <span
                aria-hidden
                className="me-1 inline-block w-5 align-middle border-t-2 border-dashed border-(--ember)"
              />
              {w.forecast}
            </span>
          )}
        </div>
        <div className="flex items-stretch gap-3">
          <div
            role="img"
            aria-label={
              w.level +
              " · " +
              on(first.date) +
              " – " +
              on(end) +
              " · " +
              number(language, amount) +
              " L" +
              (forecast ? " · " + w.atReserve + " " + on(end) : "")
            }
            className="relative my-2 h-36 min-w-0 flex-1"
          >
            <svg
              aria-hidden
              className="absolute inset-0 size-full overflow-visible"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              fill="none"
              stroke="currentColor"
              strokeWidth={1}
            >
              <path
                d="M0 0H100 M0 50H100 M0 100H100"
                opacity=".25"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={"M0 " + y(reserve) + "H100"}
                strokeDasharray="2 4"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={path.join(" ")}
                stroke="var(--ember)"
                strokeWidth="2.5"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
              {forecast && (
                <path
                  d={
                    "M" + x(last.date) + " " + y(amount) + "L100 " + y(reserve)
                  }
                  stroke="var(--ember)"
                  strokeWidth="2.5"
                  strokeDasharray="5 4"
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </svg>
            {dots.length <= 45 &&
              dots.map(({ at, level }, i) => (
                <span
                  key={i}
                  aria-hidden
                  className="absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-(--ember)"
                  style={{ left: at + "%", top: level + "%" }}
                />
              ))}
          </div>
          <div aria-hidden className="flex flex-col justify-between text-end">
            {[capacity, capacity / 2, 0].map((n) => (
              <span key={n}>{number(language, n)} L</span>
            ))}
          </div>
        </div>
        <div className="flex justify-between gap-2">
          <span>{on(first.date)}</span>
          <span>{on(end)}</span>
        </div>
      </div>
    </PageSection>
  );
}
