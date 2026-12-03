import {
  hasLowBattery,
  lowCharge,
  type DeviceInfo,
  type DeviceStatistics,
  type Language,
  type SensorMeasure,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import { startOfDay } from "@meetsanctum/app-sdk/clock";
import {
  convertTemperature,
  formatLightLevel,
  formatLightLevelRange,
  formatTemperature,
  formatTemperatureRange,
  icons,
  useHomeClock,
  useLanguage,
  useWords,
} from "@meetsanctum/ui-sdk";
import { LineChart, WeekRangeChart } from "@meetsanctum/ui-sdk/charts";
import { useEffect, useId, useState } from "react";

import { coreJson } from "./core-fetch";
import { Notice, Part } from "./device-history";
import { dayMs } from "./device-history-data";
import { historyWords } from "./device-history-words";
import { tileWords } from "./tile-words";
import { lowBatteryText } from "./maintenance";
import { maintenanceWords } from "./maintenance-words";
import { dayLine, weekRange, weekRanges } from "./sensor-history-data";
import { sensorWords } from "./sensor-words";
import { useChartClock } from "./use-chart-clock";
import { everyWhileShown } from "./while-shown";

// A sensor's detail: for each of its readings, what it reads now, its lowest
// and highest of the last 24 hours with the day as a line, and each day's
// lowest and highest of the week, from core History. Each chart shows its
// value under the pointer or, with the arrow keys, under a cursor, and
// lists its values for screen readers; the text above it says what it
// shows on its own. Its battery is at the foot, unless its Motion page has
// it (motion-detail.tsx). It reads the history when it opens and every 5
// minutes; what it reads now comes live.

const minute = 60_000;
const refreshMs = 5 * minute;
// The length of History's shorter roll-ups.
const fiveMinutes = 5 * minute;
const lineHeight = 108;
const width =
  "w-[min(var(--history-width),calc(100vw-80px-env(safe-area-inset-left)-env(safe-area-inset-right)))]";

type Sensor = Extract<DeviceInfo["capabilities"][number], { kind: "sensor" }>;

/**
 * A reading as the page shows it: in the home's unit, a temperature to a
 * tenth, humidity in whole percent, a light level in lux; and the gutter
 * its gridlines' values take, on the right.
 */
function readingFormat(
  language: Language,
  measure: SensorMeasure,
  unit: TemperatureUnit,
) {
  if (measure === "illuminance") {
    const text = (value: number) => formatLightLevel(value, language);
    return {
      gutter: 60,
      shown: (value: number) => value,
      text,
      range: (min: number, max: number) =>
        formatLightLevelRange(min, max, language),
      // A gridline's value: "1,000 lx".
      grid: text,
    };
  }
  if (measure === "temperature") {
    return {
      gutter: 36,
      shown: (value: number) => convertTemperature(value, "celsius", unit),
      text: (value: number) =>
        formatTemperature(value, unit, { compact: true, language }),
      range: (min: number, max: number) =>
        formatTemperatureRange(min, max, unit, { compact: true, language }),
      // A gridline's value, already in the unit shown: "22°".
      grid: (shownValue: number) =>
        formatTemperature(shownValue, unit, {
          from: unit,
          compact: true,
          language,
        }),
    };
  }
  const { humidity } = tileWords[language];
  const text = (value: number) =>
    humidity(Math.round(value), Math.round(value));
  return {
    gutter: 36,
    shown: (value: number) => value,
    text,
    range: (min: number, max: number) =>
      humidity(Math.round(min), Math.round(max)),
    grid: text,
  };
}

type Format = ReturnType<typeof readingFormat>;

export function SensorDetail(props: {
  device: DeviceInfo;
  unit: TemperatureUnit;
  /** Whether its battery shows at the foot: not where another page has it. */
  battery?: boolean;
}) {
  const { device, unit } = props;
  const language = useLanguage();
  const sensors = device.capabilities.filter(
    (each): each is Sensor => each.kind === "sensor",
  );
  const formats = sensors.map((sensor) =>
    readingFormat(language, sensor.features.measures, unit),
  );
  // One gutter for every column, so their charts line up.
  const gutter = Math.max(0, ...formats.map((format) => format.gutter));
  return (
    <div className="flex max-w-full flex-col items-center gap-10">
      <div className="flex max-w-full flex-wrap justify-center gap-x-14 gap-y-12">
        {sensors.map((sensor, index) => (
          <SensorReading
            key={sensor.id}
            device={device}
            sensor={sensor}
            format={{ ...formats[index]!, gutter }}
          />
        ))}
      </div>
      {props.battery !== false && <Battery device={device} />}
    </div>
  );
}

/** A sensor's battery at the foot of its page; a low one in red with a sign. */
export function Battery(props: {
  device: Pick<DeviceInfo, "battery" | "batteryLow">;
}) {
  const { device } = props;
  const language = useLanguage();
  const isLow = hasLowBattery(device);
  if (device.battery === null && !isLow) return null;
  return (
    <p
      lang={language}
      className={`m-0 flex items-center gap-1.5 text-[13px] leading-[18px] font-medium ${isLow ? "text-(--danger)" : "text-(--silver)"}`}
    >
      {isLow && <icons.TriangleAlert aria-hidden="true" className="size-3.5" />}
      {isLow
        ? lowBatteryText(language, lowCharge(device))
        : maintenanceWords[language].tile.batteryAt(device.battery!)}
    </p>
  );
}

type Loaded = { day: DeviceStatistics; week: DeviceStatistics };

function SensorReading(props: {
  device: DeviceInfo;
  sensor: Sensor;
  format: Format;
}) {
  const { device, sensor, format } = props;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useChartClock(setNow);
  const clock = useHomeClock();
  const { language, words } = useWords(sensorWords);
  const history = historyWords[language];
  const { timeZone } = clock;
  const titleId = useId();

  useEffect(() => {
    let current = true;
    const load = async () => {
      const to = Date.now();
      const query = (more: Record<string, string>) =>
        new URLSearchParams({
          device: device.id,
          capability: sensor.id,
          to: new Date(to).toISOString(),
          ...more,
        });
      try {
        const [day, week] = await Promise.all([
          coreJson<DeviceStatistics>(
            `/api/history/statistics?${query({
              period: "5m",
              // History answers the periods that start from `from`, so
              // the day is asked from the start of the 5 minutes it
              // begins in.
              from: new Date(
                Math.floor((to - dayMs) / fiveMinutes) * fiveMinutes,
              ).toISOString(),
            })}`,
          ),
          coreJson<DeviceStatistics>(
            `/api/history/statistics?${query({
              period: "hour",
              from: new Date(startOfDay(to, timeZone, 6)).toISOString(),
            })}`,
          ),
        ]);
        if (!current) return;
        setLoaded({ day, week });
        setFailed(false);
        setNow(Date.now());
      } catch {
        if (current) setFailed(true);
      }
    };
    void load();
    const stopReloads = everyWhileShown(refreshMs, () => void load());
    return () => {
      current = false;
      stopReloads();
    };
  }, [device.id, sensor.id, timeZone]);

  const reading =
    device.availability === "offline" ? null : (sensor.state?.value ?? null);
  const line = dayLine(loaded?.day ?? null, now, reading);
  const days = weekRanges(clock, loaded?.week ?? null, now, reading);
  const week = weekRange(days);
  const name = tileWords[language].measures[sensor.features.measures];

  return (
    <section
      lang={language}
      aria-labelledby={titleId}
      data-loading={loaded || failed ? undefined : ""}
      className={`${width} flex flex-col gap-1.5 transition-opacity [--history-width:360px] data-loading:opacity-0`}
    >
      <h3
        id={titleId}
        className="m-0 text-[13px] leading-[18px] font-medium text-(--silver)"
      >
        {name}
      </h3>
      <p className="m-0 text-[40px] leading-[48px] font-light tracking-[-0.02em] tabular-nums">
        {reading === null ? "–" : format.text(reading)}
      </p>
      {loaded && !loaded.day.kept ? (
        <Notice>{history.notKept}</Notice>
      ) : failed && !loaded ? (
        <Notice>{history.cantRead}</Notice>
      ) : (
        <>
          <p className="m-0 mb-2.5 text-[15px] leading-[22px] text-(--silver)">
            {line.min === null || line.max === null
              ? words.nothingRead
              : words.rangeOverDay(format.range(line.min, line.max))}
          </p>
          <LineChart
            runs={line.runs}
            now={now}
            format={format}
            name={name}
            height={lineHeight}
          />
          <div className="mt-6">
            <Part
              title={history.lastWeek}
              headline={
                week ? format.range(week.min, week.max) : history.notKnownYet
              }
            >
              <WeekRangeChart
                days={days}
                now={now}
                format={format}
                name={name}
              />
            </Part>
          </div>
        </>
      )}
    </section>
  );
}
