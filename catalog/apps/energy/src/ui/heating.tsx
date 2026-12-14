import {
  Button,
  Input,
  formatTemperature,
  icons,
  useTemperatureUnit,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useState } from "react";
import type { Binding, Setup, Snapshot } from "../model";
import { energyWords } from "../words";
import { customName, key } from "../equipment";
import { Select } from "./fields";
import { staleReading } from "./readings";
import { Question, Sheet, StopTracking } from "./sheet";
import { without } from "./parts";
import type { Apply } from "./setup";

// The heating's setup: first what heats the home and how the heat reaches
// the rooms, chosen from tiles, then which sensors sit on the flow and
// return pipes, with a check that warns when they look swapped. Editing
// shows both on one sheet and saves each change at once.

type Choice<T> = [T, string, icons.LucideIcon];

function Tiles<T extends string>(props: {
  label: string;
  value: T | null;
  choices: Choice<T>[];
  pick: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={props.label}
      className="grid grid-cols-2 gap-2"
    >
      {props.choices.map(([id, name, Icon]) => (
        <Button
          key={id}
          type="button"
          role="radio"
          variant="tile"
          size="choice-tile"
          aria-checked={props.value === id}
          onClick={() => props.pick(id)}
        >
          <Icon aria-hidden className="size-6" />
          {name}
        </Button>
      ))}
    </div>
  );
}

export function HeatingSheet(props: {
  data: Snapshot;
  editing: boolean;
  busy: boolean;
  problem?: string;
  apply: Apply;
  close: () => void;
}) {
  const { words: w, language } = useWords(energyWords);
  const unit = useTemperatureUnit();
  const saved = props.data.settings;
  const [s, set] = useState<Setup>(() =>
    props.editing
      ? saved
      : { ...saved, source: saved.source ?? "oil", distribution: "floor" },
  );
  const [step, go] = useState<1 | 2>(1);
  const change = (next: Partial<Setup>) => {
    const draft = { ...s, ...next };
    set(draft);
    if (
      props.editing &&
      !(draft.flow && draft.back && key(draft.flow) === key(draft.back))
    )
      void props.apply(draft);
  };
  const now = Date.now();
  const temp = (value: number | null) =>
    unit && value !== null
      ? formatTemperature(value, unit, { language })
      : w.noData;
  const sensor = (part: Binding | null) =>
    part && props.data.sensors.find((p) => key(p) === key(part));
  const reading = (part: Binding | null) => {
    const found = sensor(part);
    return found &&
      found.available &&
      !staleReading(found, part?.intervalMinutes, now)
      ? found.value
      : null;
  };
  const options = props.data.sensors.map((p): [string, string, string] => [
    key(p),
    p.name,
    !p.available
      ? w.unknown
      : staleReading(p, null, now)
        ? w.stale
        : temp(p.value),
  ]);
  function probe(field: "flow" | "back") {
    const selected = s[field];
    const value = selected ? key(selected) : "";
    const choices: [string, string, string?][] = [["", w.none], ...options];
    if (!choices.some(([id]) => id === value)) choices.push([value, w.missing]);
    return (
      <Select
        name={field}
        label={w[field]}
        value={value}
        options={choices}
        onChange={(id) => {
          const found = props.data.sensors.find((p) => key(p) === id);
          const original = saved[field];
          change({
            [field]: !found
              ? null
              : original && key(original) === id
                ? original
                : {
                    device: found.device,
                    capability: found.capability,
                    intervalMinutes: null,
                  },
          });
        }}
      />
    );
  }
  function outside() {
    const value = typeof s.outside === "string" ? s.outside : key(s.outside);
    const weather = props.data.weather;
    const choices: [string, string, string?][] = [
      ["weather", w.weather, weather ? temp(weather.value) : w.noData],
      ["none", w.none],
      ...options,
    ];
    if (!choices.some(([id]) => id === value)) choices.push([value, w.missing]);
    return (
      <Select
        name="outside"
        label={w.outside}
        value={value}
        options={choices}
        onChange={(id) => {
          const found = props.data.sensors.find((p) => key(p) === id);
          change({
            outside: found
              ? {
                  device: found.device,
                  capability: found.capability,
                  intervalMinutes: null,
                }
              : (id as "weather" | "none"),
          });
        }}
      />
    );
  }
  const flow = reading(s.flow),
    back = reading(s.back);
  const same = s.flow && s.back && key(s.flow) === key(s.back);
  const check =
    flow !== null && back !== null && !same ? (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-2 px-2.5 text-sm text-muted-foreground"
      >
        <span>{flow < back ? w.swapped : w.pipesOk}</span>
        {flow < back && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => change({ flow: s.back, back: s.flow })}
          >
            <icons.ArrowLeftRight aria-hidden />
            {w.swap}
          </Button>
        )}
      </div>
    ) : null;
  const sources: Choice<"oil" | "pump">[] = [
    ["oil", w.oil, icons.Flame],
    ["pump", w.pump, icons.Fan],
  ];
  const distributions: Choice<"floor" | "radiators">[] = [
    ["floor", w.floor, icons.Waves],
    ["radiators", w.radiators, icons.Heater],
  ];
  const system = (
    <>
      <Question label={w.heatQuestion} hint={w.moreSoon}>
        <Tiles
          label={w.heatSource}
          value={s.source}
          choices={sources}
          pick={(source) => change({ source })}
        />
      </Question>
      <Question label={w.reachQuestion}>
        <Tiles
          label={w.heatDistribution}
          value={s.distribution}
          choices={distributions}
          pick={(distribution) => change({ distribution })}
        />
      </Question>
    </>
  );
  const sensors = (
    <div className="flex flex-col gap-1 rounded-lg bg-card p-1.5">
      {probe("flow")}
      {probe("back")}
      {same && (
        <p role="alert" className="m-0 px-2.5 text-sm text-destructive">
          {w.distinct}
        </p>
      )}
      {check}
      {outside()}
    </div>
  );
  if (props.editing)
    return (
      <Sheet
        title={w.heating}
        close={props.close}
        busy={props.busy}
        problem={props.problem}
        footer={
          <StopTracking
            explain={w.stopHeating}
            busy={props.busy}
            stop={() => {
              void props
                .apply(without(saved, "heating"))
                .then((ok) => ok && props.close());
            }}
          />
        }
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="energy-heating-name"
            className="text-[15px] font-medium"
          >
            {w.itemName}
          </label>
          <Input
            id="energy-heating-name"
            name="distributionName"
            maxLength={64}
            placeholder={s.distribution ? w[s.distribution] : w.heating}
            defaultValue={customName(
              saved.distributionName,
              "distribution",
              saved.distribution,
            )}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (
                name !==
                customName(
                  saved.distributionName,
                  "distribution",
                  saved.distribution,
                )
              )
                change({
                  distributionName:
                    name || (s.distribution ? w[s.distribution] : w.heating),
                });
            }}
          />
        </div>
        {system}
        <Question label={w.sensors}>{sensors}</Question>
      </Sheet>
    );
  return (
    <Sheet
      title={step === 1 ? w.heatQuestion : w.pipesQuestion}
      step={step}
      close={props.close}
      busy={props.busy}
      problem={props.problem}
      footer={
        step === 1 ? (
          <Button
            type="button"
            className="ms-auto"
            disabled={!s.source || !s.distribution}
            onClick={() => go(2)}
          >
            {w.next}
          </Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => go(1)}>
              {w.previous}
            </Button>
            <Button
              type="button"
              disabled={props.busy || !!same}
              onClick={() => {
                void props.apply(s).then((ok) => ok && props.close());
              }}
            >
              {w.addHeating}
            </Button>
          </>
        )
      }
    >
      {step === 1 ? (
        <>
          <Tiles
            label={w.heatSource}
            value={s.source}
            choices={sources}
            pick={(source) => change({ source })}
          />
          <p className="m-0 -mt-3 text-[13px] text-muted-foreground">
            {w.moreSoon}
          </p>
          <Question label={w.reachQuestion}>
            <Tiles
              label={w.heatDistribution}
              value={s.distribution}
              choices={distributions}
              pick={(distribution) => change({ distribution })}
            />
          </Question>
        </>
      ) : (
        sensors
      )}
    </Sheet>
  );
}
