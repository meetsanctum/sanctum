import type {
  CapabilityInfo,
  DeviceHistory,
  DeviceInfo,
  DeviceStatistics,
} from "@meetsanctum/app-sdk";
import { startOfDay } from "@meetsanctum/app-sdk/clock";
import { useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { WeekColumnsChart } from "@meetsanctum/ui-sdk/charts";
import { useEffect, useRef, useState } from "react";

import { coreJson } from "./core-fetch";
import { hourMs } from "./device-history-data";
import { historyWords } from "./device-history-words";
import { Notice, Part } from "./device-history";
import { useHistoryKept } from "./history-kept";
import {
  energyDays,
  risesSince,
  rolledUpTo,
  withReading,
  type EnergyDay,
  type EnergyReading,
} from "./energy-history-data";
import { useChartClock } from "./use-chart-clock";
import { everyWhileShown } from "./while-shown";

// The Energy part of a plug's History, where it counts its energy: what it
// used today, and the last 7 days as a column a day of its kWh. It reads
// the hourly roll-ups when it is shown, every 5 minutes and as someone
// chooses to keep its history or not (history-kept.tsx), then only the
// readings since the last of them, which a plug reporting every few seconds
// keeps short, and counts on with what the plug says meanwhile.

const refreshMs = 5 * 60_000;

type Meter = Extract<CapabilityInfo, { kind: "power" }>;
type Loaded = {
  statistics: DeviceStatistics;
  states: DeviceHistory;
  from: number;
};

export function EnergyPart(props: { device: DeviceInfo; meter: Meter }) {
  const { device, meter } = props;
  const clock = useHomeClock();
  const { language, words: all } = useWords(historyWords);
  const words = all.energy;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [seen, setSeen] = useState<EnergyReading[]>([]);
  useChartClock(setNow);
  const { timeZone } = clock;
  // Keeping its history or not reads it again.
  const { revision } = useHistoryKept();
  const lastRevision = useRef(revision);

  useEffect(() => {
    if (lastRevision.current !== revision) {
      lastRevision.current = revision;
      setLoaded(null);
      setFailed(false);
    }
    let current = true;
    const load = async () => {
      const to = Date.now();
      const query = (more: Record<string, string>) =>
        new URLSearchParams({
          device: device.id,
          capability: meter.id,
          to: new Date(to).toISOString(),
          ...more,
        });
      const weekStart = startOfDay(to, timeZone, 6);
      try {
        const statistics = await coreJson<DeviceStatistics>(
          `/api/history/statistics?${query({
            period: "hour",
            // Take in the UTC hour that the week's first midnight falls in.
            from: new Date(
              Math.floor(weekStart / hourMs) * hourMs,
            ).toISOString(),
          })}`,
        );
        const from = rolledUpTo(statistics) ?? weekStart;
        const states = await coreJson<DeviceHistory>(
          `/api/history/states?${query({ from: new Date(from - 1).toISOString() })}`,
        );
        if (!current) return;
        setLoaded({ statistics, states, from });
        const last = states.states
          .filter(
            (state) =>
              state.availability !== "offline" &&
              typeof state.state?.energy === "number",
          )
          .at(-1);
        if (last) {
          const through = Date.parse(last.at);
          setSeen((readings) =>
            readings.filter((reading) => reading.at > through),
          );
        }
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
  }, [device.id, meter.id, timeZone, revision]);

  // Keep live readings until the fetched history includes them, even if the
  // plug goes offline before History is refreshed. Keep the first and
  // latest of each minute to bound the readings held by a display.
  const energy =
    device.availability !== "offline" ? meter.state?.energy : undefined;
  useEffect(() => {
    if (energy !== undefined) {
      const at = Date.now();
      setSeen((readings) => withReading(readings, { energy, at }));
    }
  }, [energy]);

  if (!loaded) {
    return failed ? <Part title={words.title} headline={all.cantRead} /> : null;
  }
  // A meter alone's History is this part, so it says what a plug's says.
  if (!loaded.states.kept) {
    return <Notice lang={language}>{all.notKept}</Notice>;
  }
  const rises = risesSince(loaded.states.states, loaded.from, seen);
  const firstKnown = loaded.states.states.find(
    (state) =>
      state.availability !== "offline" &&
      typeof state.state?.energy === "number",
  );
  const knownSince = firstKnown
    ? Math.max(loaded.from, Date.parse(firstKnown.at))
    : null;
  const days = energyDays(clock, loaded.statistics, rises, knownSince, now);
  const today = days.at(-1)?.value ?? null;

  return (
    <Part
      title={words.title}
      headline={today === null ? all.notKnownYet : words.today(today)}
    >
      <WeekColumnsChart<EnergyDay>
        days={days}
        now={now}
        scale="amounts"
        label={words.label}
        none={words.amount(0)}
        text={(day) => words.amount(day.value ?? 0)}
        spoken={(day) => words.amount(day.value ?? 0)}
        topText={(top) => words.amount(top)}
      />
    </Part>
  );
}
