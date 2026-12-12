import type {
  CapabilityInfo,
  DeviceHistory,
  DeviceInfo,
  Language,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import {
  icons,
  SectionHeading,
  useHomeClock,
  type LiveFeed,
  useWords,
  type Tile,
} from "@meetsanctum/ui-sdk";
import { DayBandMarks, DayTimeAxis } from "@meetsanctum/ui-sdk/charts";
import { useEffect, useId, useRef, useState } from "react";

import { coreJson } from "./core-fetch";
import {
  bandSpan,
  dayMs,
  spansOf,
  type Live,
  type Span,
} from "./device-history-data";
import { tileKey } from "./device-tiles";
import { placeMotionText } from "./motion";
import { motionSentence, roomSpans } from "./motion-history-data";
import { placeWords } from "./place-words";
import type { Devices } from "./use-devices";
import { everyWhileShown } from "./while-shown";

// Security's overview of motion, on its page under the summary cards and
// above its sensors by room: under "Motion in the last 24 hours", a row for
// each room with a motion sensor, in the home's order, with what the room says now and its day as a band, motion
// while any of its sensors saw it. Rooms without one are left out, and so are
// sensors in no room. A row opens its room's page.

type Motion = Extract<CapabilityInfo, { kind: "motion" }>;
type Sensor = { device: DeviceInfo; capability: Motion };
type LiveChanges = { version: string; changes: Live[] };

const minute = 60_000;
const refreshMs = 5 * minute;

const isMotion = (capability: CapabilityInfo): capability is Motion =>
  capability.kind === "motion";

/**
 * The last 24 hours of each sensor, by its tile's key: read when shown,
 * again for a sensor when it changes or goes offline or back, or when
 * someone chooses to keep its history or not, and for all of them every 5
 * minutes, with the end moving on each minute.
 */
function useLastDay(sensors: readonly Sensor[], live: LiveFeed) {
  const hasSensors = sensors.length > 0;
  const [histories, setHistories] = useState<
    ReadonlyMap<string, DeviceHistory>
  >(new Map());
  const [now, setNow] = useState(() => Date.now());
  const [changes, setChanges] = useState<ReadonlyMap<string, LiveChanges>>(
    new Map(),
  );
  // What each sensor was when its history was last read.
  const read = useRef(new Map<string, string>());
  const refresh = useRef(() => {});
  const reread = useRef((_device: string) => {});
  const wanted = JSON.stringify(
    sensors.map(({ device, capability }) => [
      device.id,
      capability.id,
      JSON.stringify([
        device.availability,
        capability.observed,
        capability.changedAt,
      ]),
    ]),
  );

  useEffect(() => {
    let current = true;
    const requests = new Map<string, object>();
    const each = JSON.parse(wanted) as [string, string, string][];
    const at = Date.now();
    const keys = new Set(
      each.map(([device, capability]) => tileKey(device, capability)),
    );
    for (const key of read.current.keys()) {
      if (!keys.has(key)) read.current.delete(key);
    }
    setHistories(
      (previous) => new Map([...previous].filter(([key]) => keys.has(key))),
    );
    // Preserve changes until History includes them, including availability
    // changes, whose times are not in the capability's changedAt.
    setChanges((previous) => {
      const next = new Map<string, LiveChanges>();
      for (const [device, capability, version] of each) {
        const key = tileKey(device, capability);
        const was = previous.get(key);
        if (was?.version === version) {
          next.set(key, was);
          continue;
        }
        const [availability, state, changedAt] = JSON.parse(version) as [
          Live["availability"],
          Live["state"],
          string | null,
        ];
        const reported = changedAt ? Date.parse(changedAt) : NaN;
        const since =
          availability === "offline" ||
          (was && was.changes.at(-1)?.availability !== availability) ||
          Number.isNaN(reported)
            ? at
            : reported;
        const changes = (was?.changes ?? []).filter(
          (_, index, all) => (all[index + 1]?.since ?? at) > at - dayMs,
        );
        next.set(key, {
          version,
          changes: [...changes, { availability, state, since }],
        });
      }
      return next;
    });
    setNow(at);
    // Every sensor, one device's, or those changed since they were read.
    const load = async (which: "all" | "changed" | { device: string }) => {
      const to = Date.now();
      const stale = each.filter(([device, capability, version]) =>
        which === "all"
          ? true
          : which === "changed"
            ? read.current.get(tileKey(device, capability)) !== version
            : device === which.device,
      );
      if (stale.length === 0) return;
      await Promise.allSettled(
        stale.map(async ([device, capability, version]) => {
          const key = tileKey(device, capability);
          const request = {};
          requests.set(key, request);
          const history = await coreJson<DeviceHistory>(
            `/api/history/states?${new URLSearchParams({
              device,
              capability,
              from: new Date(to - dayMs).toISOString(),
              to: new Date(to).toISOString(),
            })}`,
          );
          if (!current || requests.get(key) !== request) return;
          read.current.set(key, version);
          setHistories((previous) => new Map(previous).set(key, history));
          setNow(Date.now());
        }),
      );
    };
    void load("changed");
    refresh.current = () => void load("all");
    reread.current = (device) => void load({ device });
    return () => {
      current = false;
    };
  }, [wanted]);

  useEffect(() => {
    if (!hasSensors) return;
    const stopTicks = everyWhileShown(minute, () => setNow(Date.now()));
    const stopReloads = everyWhileShown(refreshMs, () => refresh.current());
    return () => {
      stopTicks();
      stopReloads();
    };
  }, [hasSensors]);

  // Turning Keep history off deletes a sensor's history and turning it on
  // starts it afresh: the core says so live, for any client's choice.
  useEffect(
    () =>
      live.subscribe({
        message(message) {
          if (message.type === "history.kept") reread.current(message.device);
        },
      }),
    [live],
  );

  return { histories, now, changes };
}

/**
 * What a room's row says now: its motion as its line does, or while none
 * of its sensors answers, what they all say ("Offline"), else "No readings".
 */
function roomStatus(
  language: Language,
  clock: HomeClock,
  tiles: readonly Tile[],
  now: number,
) {
  const motion = placeMotionText(clock, tiles, now);
  if (motion) return motion;
  const statuses = new Set(tiles.map((tile) => tile.status));
  return statuses.size === 1
    ? [...statuses][0]!
    : placeWords[language].noReadings;
}

export function MotionOverview(props: {
  devices: Devices;
  live: LiveFeed;
  openRoom: (roomId: string) => void;
}) {
  const { devices } = props;
  const headingId = useId();
  const clock = useHomeClock();
  const { language, words } = useWords(placeWords);
  const rooms = devices.places?.rooms ?? [];
  const placed = new Set(rooms.map((room) => room.id));
  const sensors = devices.devices.flatMap((device) =>
    device.roomId && placed.has(device.roomId)
      ? device.capabilities
          .filter(isMotion)
          .map((capability) => ({ device, capability }))
      : [],
  );
  const { histories, now, changes } = useLastDay(sensors, props.live);
  const from = now - dayMs;
  const shown = rooms.flatMap((room) => {
    const own = sensors.filter((sensor) => sensor.device.roomId === room.id);
    if (own.length === 0) return [];
    const keys = new Set(
      own.map((sensor) => tileKey(sensor.device.id, sensor.capability.id)),
    );
    const tiles = devices.tiles.filter((tile) => keys.has(tile.key));
    const spans = roomSpans(
      own.map((sensor) => {
        const key = tileKey(sensor.device.id, sensor.capability.id);
        const history = histories.get(key);
        return history?.kept
          ? spansOf(history, from, now, changes.get(key)?.changes)
          : [];
      }),
      from,
      now,
    );
    return [
      {
        room,
        spans,
        status: roomStatus(language, clock, tiles, now),
      },
    ];
  });
  if (shown.length === 0) return null;

  return (
    <section
      aria-labelledby={headingId}
      lang={language}
      className="@container/day flex shrink-0 flex-col gap-3"
    >
      <div className="flex flex-col gap-2 @lg/day:flex-row @lg/day:items-end">
        <div className="@lg/day:w-[242px] @lg/day:shrink-0">
          <SectionHeading id={headingId}>{words.motionLastDay}</SectionHeading>
        </div>
        <div className="px-3.5 @lg/day:flex-1 @lg/day:ps-0">
          <DayTimeAxis
            from={from}
            to={now}
            withNow
            className="text-(--tile-secondary)"
          />
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {shown.map(({ room, spans, status }) => (
          <li key={room.id}>
            <RoomRow
              name={room.name}
              status={status}
              spans={spans}
              from={from}
              to={now}
              onOpen={() => props.openRoom(room.id)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

// A room's row: frosted glass, its footprints alone, since the row opens
// the room's history, its name and what it says now ("Motion now"), then
// its band; on a narrow page the band goes under its name.
function RoomRow(props: {
  name: string;
  status: string;
  spans: readonly Span[];
  from: number;
  to: number;
  onOpen: () => void;
}) {
  const { spans, from, to } = props;
  const clock = useHomeClock();
  const { words } = useWords(placeWords);
  return (
    <button
      type="button"
      aria-label={words.motionRow(
        props.name,
        props.status,
        motionSentence(clock, spans, from, to),
      )}
      onClick={props.onOpen}
      className="flex w-full flex-col gap-2 rounded-lg bg-(--tile) px-3.5 py-3 text-left text-(--tile-ink) frosted outline-none select-none focus-visible:ring-3 focus-visible:ring-ring/50 @lg/day:flex-row @lg/day:items-center @lg/day:gap-3"
    >
      <span className="flex min-w-0 items-center gap-3 @lg/day:w-54 @lg/day:shrink-0">
        <span className="grid size-10 shrink-0 place-items-center">
          <icons.Footprints aria-hidden="true" className="size-[18px]" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px leading-tight">
          <span className="truncate text-sm font-medium">{props.name}</span>
          <span className="truncate text-[13px] font-medium text-(--tile-secondary)">
            {props.status}
          </span>
        </span>
      </span>
      <DayBandMarks
        spans={spans.map(bandSpan)}
        from={from}
        to={to}
        className="block h-10 w-full min-w-0 @lg/day:flex-1"
      />
    </button>
  );
}
