import {
  forecastType,
  outsideFreshMs,
  type DeviceInfo,
  type OutsideChange,
  type OutsideSettings,
  type OutsideSource,
  type Places,
  type TemperatureUnit,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Switch,
  formatTemperature,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import {
  ReadingPicker,
  type ReadingGroup,
  type ReadingOption,
} from "@meetsanctum/ui-sdk/pickers";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import { coreJson } from "./core-fetch";
import { outsideWords } from "./outside-words";

// The outside temperature's row in Settings → Household: which one reading
// apps, automations and the Assistant use, from Weather or a temperature
// sensor, chosen with the shared reading picker and saved with the rest of
// the household's details. Weather's history is kept only while it's the
// source, so only Weather shows Keep history; a sensor keeps its own, which
// its settings change. A reading more than a day old is out of date, which
// the row says under the picker. The core's choices follow live: a new
// forecast, the reading changing, or the chosen sensor going.

/** The picker's id for a source; JSON, so no id can run into another. */
export const optionIdOf = (source: OutsideSource) =>
  JSON.stringify(
    source.kind === "weather"
      ? [source.kind, source.app, source.key]
      : [source.kind, source.device, source.capability],
  );

export function sourceOfId(id: string): OutsideSource {
  const [kind, first, second] = JSON.parse(id) as [string, string, string];
  return kind === "weather"
    ? { kind: "weather", app: first, key: second }
    : { kind: "device", device: first, capability: second };
}

/**
 * What the picker shows chosen: the household's choice, or the forecast the
 * home follows until someone chooses.
 */
export function shownChoice(settings: OutsideSettings): string | null {
  const { chosen, reading } = settings;
  if (chosen === null) {
    return reading?.source.kind === "weather"
      ? optionIdOf(reading.source)
      : null;
  }
  return chosen.kind === "none" ? null : optionIdOf(chosen);
}

/** The draft's change to save, or null with none. */
export function outsideChangeOf(
  settings: OutsideSettings,
  draft: OutsideDraft,
): OutsideChange | null {
  const chosen =
    draft.source === shownChoice(settings) &&
    !(draft.sourceChosen && settings.chosen === null)
      ? undefined
      : draft.source === null
        ? ({ kind: "none" } as const)
        : sourceOfId(draft.source);
  const kept =
    draft.weatherHistoryKept === settings.weatherHistoryKept
      ? undefined
      : draft.weatherHistoryKept;
  if (chosen === undefined && kept === undefined) return null;
  return {
    ...(chosen !== undefined && { chosen }),
    ...(kept !== undefined && { weatherHistoryKept: kept }),
  };
}

export type OutsideDraft = {
  source: string | null;
  sourceChosen: boolean;
  weatherHistoryKept: boolean;
};

export const outsideDraftOf = (settings: OutsideSettings): OutsideDraft => ({
  source: shownChoice(settings),
  sourceChosen: false,
  weatherHistoryKept: settings.weatherHistoryKept,
});

/** The household's outside temperature settings, kept current. */
export function useOutsideSettings(live: LiveFeed | undefined) {
  const [settings, setSettings] = useState<OutsideSettings>();
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(false);
  const loadNumber = useRef(0);
  const load = useCallback(() => {
    const current = ++loadNumber.current;
    setLoading(true);
    coreJson<OutsideSettings>("/api/outside")
      .then((answer) => {
        if (current !== loadNumber.current) return;
        setSettings(answer);
        setLoadError(false);
      })
      .catch(() => {
        if (current === loadNumber.current) setLoadError(true);
      })
      .finally(() => {
        if (current === loadNumber.current) setLoading(false);
      });
  }, []);
  useEffect(() => {
    load();
    return live?.subscribe({
      message(message) {
        // The reading or its source changed, or a forecast came or went.
        if (
          message.type === "outside" ||
          (message.type === "entity" &&
            (message.entity?.type === forecastType.id ||
              message.was === forecastType.id))
        ) {
          load();
        }
      },
      refresh: load,
    });
  }, [live, load]);
  return { settings, setSettings, loadError, loading, reload: load };
}

type TemperaturePart = Extract<
  DeviceInfo["capabilities"][number],
  { kind: "sensor" }
>;

const temperatureParts = (device: DeviceInfo) =>
  device.capabilities.filter(
    (part): part is TemperaturePart =>
      part.kind === "sensor" && part.features.measures === "temperature",
  );

const isStale = (at: string | null | undefined, now: number) =>
  !!at && now - Date.parse(at) > outsideFreshMs;

export function OutsideField(props: {
  settings: OutsideSettings;
  draft: OutsideDraft;
  onChange: (draft: OutsideDraft) => void;
  devices: readonly DeviceInfo[];
  places: Places | undefined;
  unit: TemperatureUnit;
  hasLocation: boolean;
  onOpenDevice?: (deviceId: string) => void;
  labelClassName: string;
}) {
  const { language, words } = useWords(outsideWords);
  const ids = useId();
  const { settings, draft, unit } = props;
  const now = Date.now();
  const activeId = settings.reading && optionIdOf(settings.reading.source);
  const stale = (id: string, at: string | null | undefined) =>
    id === activeId ? settings.reading!.outOfDate : isStale(at, now);
  const shown = (value: number | null) =>
    value === null ? undefined : formatTemperature(value, unit, { language });

  const roomName = new Map(
    (props.places?.rooms ?? []).map((room) => [room.id, room.name]),
  );
  const roomOrder = new Map(
    (props.places?.rooms ?? []).map((room, index) => [room.id, index]),
  );
  const following = settings.chosen === null;
  // Weather is called Weather, never by the forecast's own name, which is
  // the place it is for: often the home's name. Only with more than one
  // forecast does the place tell them apart.
  const places = settings.weather.length > 1;
  const weather: ReadingOption[] = settings.weather.map((choice) => {
    const id = optionIdOf({
      kind: "weather",
      app: choice.app,
      key: choice.key,
    });
    const isDefault = following && id === shownChoice(settings);
    return {
      id,
      name: words.weatherHeading,
      detail: places
        ? isDefault
          ? words.forecastForDefault(choice.name)
          : words.forecastFor(choice.name)
        : isDefault
          ? words.forecastDefault
          : words.forecast,
      value: shown(choice.temperatureC),
      at: choice.observedAt ?? undefined,
      stale: stale(id, choice.observedAt),
    };
  });
  if (weather.length === 0 && !props.hasLocation) {
    weather.push({
      id: "weather-needs-location",
      name: words.weatherHeading,
      unavailable: words.needsLocation,
    });
  }
  const sensors = props.devices
    .flatMap((device) => {
      const parts = temperatureParts(device);
      return parts.map((part) => {
        const value = part.observed?.value ?? part.state?.value ?? null;
        const at = part.reportedAt ?? part.changedAt ?? undefined;
        const id = optionIdOf({
          kind: "device",
          device: device.id,
          capability: part.id,
        });
        return {
          order:
            device.roomId === null
              ? Infinity
              : (roomOrder.get(device.roomId) ?? Infinity),
          option: {
            id,
            name:
              parts.length > 1 ? `${device.name} · ${part.id}` : device.name,
            detail:
              (device.roomId && roomName.get(device.roomId)) || words.noRoom,
            value: shown(value),
            at,
            stale: stale(id, at),
          } satisfies ReadingOption,
        };
      });
    })
    .sort(
      (a, b) =>
        a.order - b.order ||
        a.option.name.localeCompare(b.option.name, language),
    )
    .map(({ option }) => option);

  const groups: ReadingGroup[] = [
    ...(weather.length > 0
      ? [{ heading: words.weatherHeading, options: weather }]
      : []),
    { heading: words.sensorsHeading, options: sensors },
  ];
  const options = groups.flatMap((group) => group.options);
  const chosen = options.find((option) => option.id === draft.source);
  const chosenSource = draft.source ? sourceOfId(draft.source) : null;
  const chosenDevice =
    chosenSource?.kind === "device"
      ? props.devices.find((device) => device.id === chosenSource.device)
      : undefined;
  const removed = draft.source === null ? settings.removed : null;
  const staleDays =
    chosen?.stale && chosen.at
      ? Math.max(1, Math.floor((now - Date.parse(chosen.at)) / outsideFreshMs))
      : null;

  return (
    <div className="flex flex-col gap-2">
      <span id={`${ids}-label`} className={props.labelClassName}>
        {words.title}
      </span>
      <ReadingPicker
        id={`${ids}-picker`}
        label={words.title}
        value={draft.source}
        onChange={(source) =>
          props.onChange({ ...draft, source, sourceChosen: true })
        }
        groups={groups}
        none={{ label: words.none, detail: words.noneDetail }}
        aria-describedby={`${ids}-hint`}
        empty={words.noSensors}
      />
      {chosen && staleDays !== null && (
        <span className="text-sm text-yellow">
          {words.outOfDate(
            chosen.name,
            words.ago(staleDays),
            chosen.value ?? "",
          )}
        </span>
      )}
      {removed && (
        <span className="text-sm text-yellow">{words.removed(removed)}</span>
      )}
      <span id={`${ids}-hint`} className={props.labelClassName}>
        {words.hint}
      </span>
      {chosenSource?.kind === "weather" && (
        <div className="mt-2 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor={`${ids}-kept`} className="text-sm font-medium">
              {words.keepHistory}
            </label>
            <Switch
              id={`${ids}-kept`}
              aria-describedby={`${ids}-kept-hint`}
              checked={draft.weatherHistoryKept}
              onCheckedChange={(on) =>
                props.onChange({ ...draft, weatherHistoryKept: on })
              }
            />
          </div>
          <span id={`${ids}-kept-hint`} className={props.labelClassName}>
            {words.keepHistoryHint}
          </span>
        </div>
      )}
      {chosenDevice && (
        <div className="mt-2 flex flex-col items-start gap-1">
          <span className="text-sm font-medium">{words.history}</span>
          <span className={props.labelClassName}>
            {words.ownHistory(chosenDevice.name)}
          </span>
          {props.onOpenDevice && (
            <Button
              type="button"
              variant="link"
              size="inline"
              onClick={() => props.onOpenDevice!(chosenDevice.id)}
            >
              {words.sensorSettings(chosenDevice.name)}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
