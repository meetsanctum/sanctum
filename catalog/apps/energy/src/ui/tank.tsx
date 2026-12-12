import { number, useWords } from "@meetsanctum/ui-sdk";
import type { ReactNode } from "react";
import { energyWords } from "../words";

export function Tank({
  amount,
  capacity,
  reserve,
  children,
}: {
  amount: number;
  capacity: number;
  reserve: number;
  children: ReactNode;
}) {
  const { words: w, language } = useWords(energyWords);
  const level = (amount / capacity) * 100;
  const percent =
    level > 0 && level < 0.5
      ? "<1"
      : level < 100 && level >= 99.5
        ? ">99"
        : number(language, Math.round(level));
  return (
    <div className="flex items-center gap-4 px-2.5 py-3">
      <div
        role="meter"
        aria-label={w.level}
        aria-valuemin={0}
        aria-valuemax={capacity}
        aria-valuenow={amount}
        aria-valuetext={`${percent}%, ${number(language, amount)} L, ${w.reserve} ${number(language, reserve)}`}
        className="relative ms-2.5 w-8 shrink-0 self-stretch"
      >
        {[25, 50, 75].map((tick) => (
          <span
            key={tick}
            className="absolute -left-2.5 h-px w-1.5 bg-foreground/40"
            style={{ bottom: `${tick}%` }}
          />
        ))}
        <div className="absolute inset-0 overflow-hidden rounded-xs bg-foreground/12 forced-colors:outline">
          <div
            className="absolute inset-x-0 bottom-0 bg-(--ember) forced-colors:bg-[Highlight] forced-colors:forced-color-adjust-none"
            style={{ height: `${level}%` }}
          />
          {reserve > 0 && (
            <div
              className="absolute inset-x-0 bottom-0 bg-(--ember-on-white) forced-colors:hidden"
              style={{
                height: `${(Math.min(amount, reserve) / capacity) * 100}%`,
              }}
            />
          )}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3 tabular-nums">
          <span className="text-3xl">
            {number(language, amount)} <span className="text-xl">L</span>
          </span>
          <span className="text-xl text-muted-foreground">{percent}%</span>
        </div>
        <div className="text-sm text-muted-foreground">
          {w.capacity} · {number(language, capacity)}
        </div>
        {children}
      </div>
    </div>
  );
}
