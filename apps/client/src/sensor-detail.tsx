import {
  hasLowBattery,
  lowCharge,
  type DeviceInfo,
  type DeviceStatistics,
  type HistoryField,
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
  Button,
  icons,
  useHomeClock,
  useLanguage,
  useSwipePageSelected,
  useWords,
} from "@meetsanctum/ui-sdk";
import {
  evenScaleOf,
  LineChart,
  WeekRangeChart,
  type ChartScale,
} from "@meetsanctum/ui-sdk/charts";
import { Info } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { coreJson } from "./core-fetch";
import { Notice, Part } from "./device-history";
import { useHistoryKept } from "./history-kept";
import { dayMs } from "./device-history-data";
import { historyWords } from "./device-history-words";
import { tileWords } from "./tile-words";
import { lowBatteryText } from "./maintenance";
import { maintenanceWords } from "./maintenance-words";
import {
  dayLine,
  heatedSeconds,
  heatingSpans,
  targetSteps,
  weekRange,
  weekRanges,
} from "./sensor-history-data";
import { sensorWords } from "./sensor-words";
import type { Thermostat } from "./thermostat";
import { thermostatWords } from "./thermostat-words";
import { useChartClock } from "./use-chart-clock";
import { everyWhileShown } from "./while-shown";

// A sensor's detail: for each of its readings, what it reads now, its lowest
// and highest of the last 24 hours with the day as a line, and each day's
// lowest and highest of the week, from core History. Each chart shows its
// value under the pointer or, with the arrow keys, under a cursor, and
// lists its values for screen readers; the text above it says what it
// shows on its own. The columns share one grid, so each part, from the
// name to the week, is level across them, and every chart has its three
// gridlines at the same heights. A thermostat's heating and cooling show
// behind its device's temperature, in Ember and Sky, and its targets over
// it, with a legend saying how long it heated and cooled; a valve that measures nothing else charts the
// temperature it goes by. Its battery is at the foot, unless its Motion
// page has it (motion-detail.tsx). It reads the history when it opens,
// every 5 minutes and as someone chooses to keep it or not
// (history-kept.tsx); what it reads now comes live.

const minute = 60_000;
const refreshMs = 5 * minute;
// The length of History's shorter roll-ups.
const fiveMinutes = 5 * minute;
const lineHeight = 108;
// Each column's width, and the parts of each, one row of the grid apiece.
const width =
  "min(360px, calc(100vw - 80px - env(safe-area-inset-left) - env(safe-area-inset-right)))";
const rows = 6;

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

/** What a column charts: one capability's field, and what it reads now. */
type Column = {
  key: string;
  capability: string;
  field: HistoryField;
  measure: SensorMeasure;
  reading: number | null;
  /** Whether what it reads now is one it can't have, shown as an error. */
  error: boolean;
  format: Format;
  /** The thermostat whose heating and target show behind it. */
  heats?: Thermostat;
};

export function SensorDetail(props: {
  device: DeviceInfo;
  thermostat?: Thermostat;
  unit: TemperatureUnit;
  /** Whether its battery shows at the foot: not where another page has it. */
  battery?: boolean;
  /**
   * For a sensor left out of its room's summaries: its room's name, or
   * the category's in none, and what shows its Settings.
   */
  leftOut?: { place: string; onChange?: () => void };
}) {
  const { device, thermostat, unit } = props;
  const language = useLanguage();
  const offline = device.availability === "offline";
  const sensors = device.capabilities.filter(
    (each): each is Sensor => each.kind === "sensor",
  );
  // Its heating goes behind the device's first temperature.
  const warmed = thermostat
    ? sensors.find((each) => each.features.measures === "temperature")
    : undefined;
  const columns: Omit<Column, "format">[] = [
    ...(thermostat && !warmed
      ? [
          {
            key: thermostat.id,
            capability: thermostat.id,
            field: "temperature" as const,
            measure: "temperature" as const,
            reading: offline ? null : (thermostat.state?.temperature ?? null),
            error: !offline && thermostat.readingError,
            heats: thermostat,
          },
        ]
      : []),
    ...sensors.map((sensor) => ({
      key: sensor.id,
      capability: sensor.id,
      field: "value" as const,
      measure: sensor.features.measures,
      reading: offline ? null : (sensor.state?.value ?? null),
      error: !offline && sensor.readingError,
      heats: sensor === warmed ? thermostat : undefined,
    })),
  ];
  const formats = columns.map((column) =>
    readingFormat(language, column.measure, unit),
  );
  // One gutter for every column, so their charts line up.
  const gutter = Math.max(0, ...formats.map((format) => format.gutter));
  return (
    <div className="flex w-full max-w-full flex-col items-center gap-10">
      <div
        style={{ gridTemplateColumns: `repeat(auto-fit, ${width})` }}
        className="grid w-full justify-center gap-x-14 gap-y-12"
      >
        {columns.map((column, index) => (
          <SensorReading
            key={column.key}
            device={device}
            column={{ ...column, format: { ...formats[index]!, gutter } }}
          />
        ))}
      </div>
      {props.leftOut && <LeftOut {...props.leftOut} />}
      {props.battery !== false && <Battery device={device} />}
    </div>
  );
}

/**
 * That a sensor's readings don't count for its room, where the household
 * left them out of its summaries, with the way to its setting in the
 * sentence's end: "Not counting for Laundry. Change in Settings".
 */
function LeftOut(props: { place: string; onChange?: () => void }) {
  const { language, words } = useWords(sensorWords);
  return (
    <p
      lang={language}
      className="m-0 flex items-start gap-2.5 text-sm leading-5 text-white"
    >
      <Info aria-hidden className="mt-px size-4.5 shrink-0 text-(--silver)" />
      <span>
        {words.notCounting(props.place)}
        {props.onChange && (
          <>
            {" "}
            <Button variant="link" size="inline" onClick={props.onChange}>
              {words.changeInSettings}
            </Button>
          </>
        )}
      </span>
    </p>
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

type Loaded = { day: DeviceStatistics; week: DeviceStatistics | null };

/**
 * A capability's last 24 hours in 5 minutes, and with `week` its last 7
 * days in hours, read when it opens and every 5 minutes while shown; none
 * for no capability.
 */
function useStatistics(
  device: string,
  capability: string | null,
  week: boolean,
  onLoaded: () => void,
  enabled = true,
) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const { timeZone } = useHomeClock();
  // Keeping its history or not reads it again.
  const { revision } = useHistoryKept();
  const lastRevision = useRef(revision);
  const loadedNow = useRef(onLoaded);
  loadedNow.current = onLoaded;
  useEffect(() => {
    if (lastRevision.current !== revision) {
      lastRevision.current = revision;
      setLoaded(null);
      setFailed(false);
    }
    if (!enabled || capability === null) return;
    let current = true;
    const load = async () => {
      const to = Date.now();
      const query = (more: Record<string, string>) =>
        new URLSearchParams({
          device,
          capability,
          to: new Date(to).toISOString(),
          ...more,
        });
      try {
        const [day, days] = await Promise.all([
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
          week
            ? coreJson<DeviceStatistics>(
                `/api/history/statistics?${query({
                  period: "hour",
                  from: new Date(startOfDay(to, timeZone, 6)).toISOString(),
                })}`,
              )
            : null,
        ]);
        if (!current) return;
        setLoaded({ day, week: days });
        setFailed(false);
        loadedNow.current();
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
  }, [device, capability, week, timeZone, enabled, revision]);
  return { loaded, failed };
}

// The even scale of what a chart shows, in the unit shown.
function evenScale(values: readonly number[]): ChartScale | null {
  return values.length > 0
    ? evenScaleOf(Math.min(...values), Math.max(...values))
    : null;
}

function SensorReading(props: { device: DeviceInfo; column: Column }) {
  const { device, column } = props;
  const { format, heats } = column;
  const [now, setNow] = useState(() => Date.now());
  useChartClock(setNow);
  const clock = useHomeClock();
  const { language, words } = useWords(sensorWords);
  const history = historyWords[language];
  const titleId = useId();
  const selected = useSwipePageSelected();
  const onLoaded = () => setNow(Date.now());
  const { loaded, failed } = useStatistics(
    device.id,
    column.capability,
    true,
    onLoaded,
  );
  // A sensor's thermostat's day, which a valve's own already is.
  const own = heats?.id === column.capability;
  const heating = useStatistics(
    device.id,
    heats && !own ? heats.id : null,
    false,
    onLoaded,
    selected,
  );
  const heatingDay = own ? loaded?.day : heating.loaded?.day;

  const { reading } = column;
  const line = dayLine(loaded?.day ?? null, now, reading, column.field);
  const days = weekRanges(
    clock,
    loaded?.week ?? null,
    now,
    reading,
    column.field,
  );
  const week = weekRange(days);
  const name = tileWords[language].measures[column.measure];
  const state = device.availability === "offline" ? null : heats?.state;
  // The sides it has: heating in Ember, cooling in Sky.
  const hasHeat = heats?.features.heat !== undefined;
  const cools = heats?.features.cool !== undefined;
  const spans = heats && [
    ...(hasHeat
      ? heatingSpans(heatingDay ?? null, now, state?.action === "heating")
      : []),
    ...(cools
      ? heatingSpans(
          heatingDay ?? null,
          now,
          state?.action === "cooling",
          "cooling",
        ).map((span) => ({ ...span, colour: "sky" as const }))
      : []),
  ];
  const steps = hasHeat
    ? targetSteps(
        heatingDay ?? null,
        now,
        state?.mode === "heat" || state?.mode === "auto"
          ? state.heatTarget
          : null,
      )
    : undefined;
  const skySteps = cools
    ? targetSteps(
        heatingDay ?? null,
        now,
        state?.mode === "cool" || state?.mode === "auto"
          ? state.coolTarget
          : null,
        "coolTarget",
      )
    : undefined;
  const dayScale = evenScale(
    [
      ...line.runs.flat(),
      ...(steps?.flat() ?? []),
      ...(skySteps?.flat() ?? []),
    ].map((each) => format.shown(each.value)),
  );
  const weekScale = evenScale(
    days.flatMap((day) =>
      day.min === null ? [] : [format.shown(day.min), format.shown(day.max)],
    ),
  );
  const sensorError = column.error && reading === null;
  const historyNotice =
    loaded && !loaded.day.kept
      ? history.notKept
      : failed && !loaded
        ? history.cantRead
        : null;

  return (
    <section
      lang={language}
      aria-labelledby={titleId}
      data-loading={loaded || failed ? undefined : ""}
      style={{ gridRow: `span ${rows}` }}
      className="grid grid-rows-subgrid gap-y-0 transition-opacity data-loading:opacity-0"
    >
      <h3
        id={titleId}
        className="m-0 mb-1.5 text-[13px] leading-[18px] font-medium text-(--silver)"
      >
        {name}
      </h3>
      <p className="m-0 mb-1.5 text-[40px] leading-[48px] font-light tracking-[-0.02em] tabular-nums">
        {reading === null ? "–" : format.text(reading)}
      </p>
      {(sensorError || !historyNotice) && (
        <p className="m-0 mb-4 text-[15px] leading-[22px] text-(--silver)">
          {sensorError
            ? tileWords[language].sensorError
            : line.min === null || line.max === null
              ? words.nothingRead
              : words.rangeOverDay(format.range(line.min, line.max))}
        </p>
      )}
      {historyNotice ? (
        <Rest hasDescription={sensorError}>
          <Notice>{historyNotice}</Notice>
        </Rest>
      ) : (
        <>
          <LineChart
            runs={line.runs}
            now={now}
            format={format}
            name={name}
            height={lineHeight}
            scale={dayScale ?? undefined}
            spans={spans}
            steps={steps}
            skySteps={skySteps}
          />
          {heats ? (
            <HeatingLegend
              heated={
                !hasHeat || heats.state?.action === null || !heatingDay
                  ? null
                  : heatedSeconds(heatingDay, now)
              }
              cooled={
                !cools || heats.state?.action === null || !heatingDay
                  ? null
                  : heatedSeconds(heatingDay, now, "cooling")
              }
              heatTarget={(steps?.length ?? 0) > 0}
              coolTarget={(skySteps?.length ?? 0) > 0}
              // Each target's dash is named for its side where it has both.
              bothSides={hasHeat && cools}
              unavailable={heating.failed && !heatingDay}
            />
          ) : (
            <div />
          )}
          <div className="mt-[30px]">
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
                scale={weekScale}
              />
            </Part>
          </div>
        </>
      )}
    </section>
  );
}

// What takes a column's rows after its value where it has no history.
function Rest(props: { children: ReactNode; hasDescription: boolean }) {
  return (
    <div
      style={{ gridRow: `span ${rows - (props.hasDescription ? 3 : 2)}` }}
      className="mt-1"
    >
      {props.children}
    </div>
  );
}

/**
 * Under a temperature with a thermostat's heating and cooling: how long it
 * heated and cooled, by the spans' colours, where it can tell, and its
 * targets, by the dashes.
 */
function HeatingLegend(props: {
  heated: number | null;
  cooled: number | null;
  heatTarget: boolean;
  coolTarget: boolean;
  bothSides: boolean;
  unavailable: boolean;
}) {
  const { language, words } = useWords(thermostatWords);
  if (
    props.heated === null &&
    props.cooled === null &&
    !props.heatTarget &&
    !props.coolTarget &&
    !props.unavailable
  ) {
    return <div />;
  }
  const dash = (stroke: string, name: string) => (
    <span className="inline-flex items-center gap-1.5">
      <svg aria-hidden="true" width={16} height={12} fill="none">
        <path
          d="M0 6H16"
          strokeWidth={2}
          strokeDasharray="4 4"
          className={stroke}
        />
      </svg>
      {name}
    </span>
  );
  return (
    <div
      lang={language}
      className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-[18px] font-medium text-(--silver)"
    >
      {props.heated !== null && (
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-3 rounded-[calc(var(--radius)/5)] bg-(--ember)/22"
          />
          {words.heated(props.heated)}
        </span>
      )}
      {props.cooled !== null && (
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-3 rounded-[calc(var(--radius)/5)] bg-(--sky)/22"
          />
          {words.cooled(props.cooled)}
        </span>
      )}
      {props.heatTarget &&
        dash(
          "stroke-(--ember-on-carbon)",
          props.bothSides ? words.heatingTarget : words.target,
        )}
      {props.coolTarget &&
        dash(
          "stroke-(--sky-on-carbon)",
          props.bothSides ? words.coolingTarget : words.target,
        )}
      {props.unavailable && (
        <span className="basis-full">{historyWords[language].cantRead}</span>
      )}
    </div>
  );
}
