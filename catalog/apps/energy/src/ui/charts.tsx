import {
  convertTemperature,
  formatTemperature,
  number,
  useHomeClock,
  useTemperatureUnit,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  LineChart,
  WeekColumnsChart,
  type LinePoint,
} from "@meetsanctum/ui-sdk/charts";
import { energyWords } from "../words";
import type { Snapshot } from "../model";
import { after, type oil } from "../oil";

export function Outside({ data }: { data: Snapshot }) {
  const unit = useTemperatureUnit();
  const { language, words: w } = useWords(energyWords);
  const now = Date.now();
  const runs: LinePoint[][] = [];
  for (const { at, value } of data.weatherHistory) {
    const stamp = Date.parse(at);
    if (stamp < now - 86400000 || stamp > now) continue;
    const run = runs.at(-1),
      last = run?.at(-1);
    if (!run || !last || stamp - last.at > 5400000)
      runs.push([{ at: stamp, value }]);
    else run.push({ at: stamp, value });
  }
  if (
    !unit ||
    data.settings.outside !== "weather" ||
    !data.canReadWeather ||
    data.weatherHistory.length < 2
  )
    return null;
  return (
    <div className="px-2.5 pb-2">
      <LineChart
        name={w.outside}
        runs={runs}
        now={now}
        height={126}
        tone="page"
        format={{
          gutter: 46,
          shown: (v) => convertTemperature(v, "celsius", unit),
          text: (v) => formatTemperature(v, unit, { language }),
          grid: (v) => number(language, v) + "°",
        }}
      />
    </div>
  );
}

export function DailyUse({
  today,
  usage,
}: {
  today: string;
  usage: ReturnType<typeof oil>["usage"];
}) {
  const clock = useHomeClock();
  const { language, words: w } = useWords(energyWords);
  const days = Array.from({ length: 7 }, (_, i) => {
    const end = after(today, i - 6);
    const row = usage.find((u) => u.end === end && u.start === after(end, -1));
    return { start: clock.at(end, 0, 0).getTime(), value: row?.used ?? null };
  });
  if (!days.some((d) => d.value !== null)) return null;
  const text = (d: (typeof days)[number]) =>
    d.value === null
      ? w.unknown
      : number(language, d.value, { maximumFractionDigits: 1 }) + " L";
  return (
    <div className="px-2.5 py-2">
      <WeekColumnsChart
        days={days}
        now={clock.at(today, 12, 0).getTime()}
        label={w.used}
        scale="amounts"
        tone="page"
        text={text}
        spoken={text}
        none="0 L"
        topText={(v) => number(language, v) + " L"}
      />
    </div>
  );
}
