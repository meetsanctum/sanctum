import type {
  DeviceInfo,
  EntityInfo,
  Places,
  Weekday,
} from "@meetsanctum/app-sdk";
import {
  Button,
  Input,
  SegmentedControl,
  ToggleGroup,
  ToggleGroupItem,
  useWords,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { compare } from "@meetsanctum/app-sdk/words";

import { canShowCycle } from "../device-tiles";
import {
  fieldKind,
  matchesCapability,
  sentenceStart,
  shortDay,
  weekOrder,
  weekdaysOnly,
  weekendsOnly,
  type FieldSchema,
} from "./sentences";
import {
  LuxControl,
  MinutesControl,
  onLook,
  PercentControl,
  TemperatureControl,
} from "./number-fields";
import { automationsWords } from "./words";

// The control for one field of a piece's config, chosen by the marker its
// JSON Schema carries: it opens from the field's token in a sentence, and
// shows in All options beside the field's title. A value is applied as it
// changes.

/** What the pickers list: this home's places, devices and entities. */
export type Home = {
  places: Places | undefined;
  devices: readonly DeviceInfo[];
  entities: readonly EntityInfo[];
};

export type FieldContext = {
  home: Home;
  // The config the field belongs to, for a part of the device beside it.
  config: Record<string, unknown>;
  // Which devices fit a device field, by their capabilities' kinds, and
  // the command a step sends it, which they must be able to do.
  deviceKinds?: readonly string[];
  deviceCommand?: Record<string, unknown>;
};

/** A list of options; the one in force has a check. */
export function OptionList(props: {
  label: string;
  options: { value: string; label: ReactNode; group?: string }[];
  selected: string | undefined;
  onSelect(value: string): void;
}) {
  let group: string | undefined;
  return (
    <div
      role="listbox"
      aria-label={props.label}
      className="flex max-h-80 flex-col gap-0.5 overflow-y-auto"
    >
      {props.options.map((option) => {
        const heading = option.group !== group ? option.group : undefined;
        group = option.group;
        return (
          <div
            key={`${option.group ?? ""}:${option.value}`}
            className="flex flex-col"
          >
            {heading && (
              <span className="px-2.5 pt-1.5 pb-0.5 text-[13px] leading-[18px] font-medium text-muted-foreground">
                {heading}
              </span>
            )}
            <Button
              variant="row"
              size="row"
              type="button"
              role="option"
              aria-selected={props.selected === option.value}
              onClick={() => props.onSelect(option.value)}
            >
              <span className="min-w-0 flex-1 truncate text-[15px]">
                {option.label}
              </span>
              {props.selected === option.value && (
                <Check aria-hidden="true" className="size-4 shrink-0" />
              )}
            </Button>
          </div>
        );
      })}
    </div>
  );
}

function DaysControl(props: {
  value: Weekday[] | undefined;
  onChange(value: Weekday[] | undefined): void;
}) {
  const { language, words } = useWords(automationsWords);
  const days = props.value ?? [...weekOrder];
  const same = (than: readonly Weekday[]) =>
    days.length === than.length && than.every((day) => days.includes(day));
  const preset = same(weekOrder)
    ? "every"
    : same(weekdaysOnly)
      ? "weekdays"
      : same(weekendsOnly)
        ? "weekends"
        : undefined;
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        fill
        label={words.days}
        options={[
          { value: "every", label: words.daysCard.everyDay },
          { value: "weekdays", label: words.daysCard.weekdays },
          { value: "weekends", label: words.daysCard.weekends },
        ]}
        value={preset}
        onValueChange={(value) =>
          props.onChange(
            value === "every"
              ? undefined
              : [...(value === "weekdays" ? weekdaysOnly : weekendsOnly)],
          )
        }
      />
      <ToggleGroup
        type="multiple"
        aria-label={words.days}
        variant="outline"
        spacing={1.5}
        value={days}
        onValueChange={(value: string[]) => {
          // A day can't be left with none.
          const next = weekOrder.filter((day) => value.includes(day));
          if (next.length === 0) return;
          props.onChange(next.length === 7 ? undefined : next);
        }}
        className="flex-wrap"
      >
        {weekOrder.map((day) => (
          <ToggleGroupItem
            key={day}
            value={day}
            size="sm"
            className={cn(
              "w-10 rounded-sm border-border text-[13px] shadow-none data-[state=on]:border-foreground",
              onLook,
            )}
          >
            {shortDay(language, day)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

function OffsetControl(props: {
  value: number;
  onChange(value: number): void;
}) {
  const { words } = useWords(automationsWords);
  const side = props.value < 0 ? "before" : props.value > 0 ? "after" : "dot";
  const [minutes, setMinutes] = useState(Math.abs(props.value) || 15);
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl
        fill
        label={words.when}
        options={[
          { value: "before", label: words.before },
          { value: "dot", label: words.offsetCard.onTheDot },
          { value: "after", label: words.after },
        ]}
        value={side}
        onValueChange={(value) =>
          props.onChange(
            value === "dot" ? 0 : value === "before" ? -minutes : minutes,
          )
        }
      />
      {side !== "dot" && (
        <label className="flex items-center gap-2 text-[15px]">
          <Input
            type="number"
            min={1}
            max={720}
            value={minutes}
            onChange={(event) => {
              const next = Math.min(
                720,
                Math.max(1, Number(event.target.value) || 1),
              );
              setMinutes(next);
              props.onChange(side === "before" ? -next : next);
            }}
            className="w-24"
          />
          {side === "before" ? words.minutesBefore : words.minutesAfter}
        </label>
      )}
    </div>
  );
}

/** The control for a field, by what its schema says it is. */
export function FieldControl(props: {
  name: string;
  field: FieldSchema;
  value: unknown;
  context: FieldContext;
  onChange(value: unknown): void;
}) {
  const { language, words } = useWords(automationsWords);
  const kind = fieldKind(language, props.field);
  const { home } = props.context;
  const rooms = home.places?.rooms ?? [];
  const floors = home.places?.floors ?? [];
  const zones = home.places?.zones ?? [];
  const label = String(props.field.title ?? sentenceStart(props.name));
  const compareNames = compare(language);
  switch (kind.kind) {
    case "timeOfDay":
      return (
        <Input
          type="time"
          aria-label={label}
          value={typeof props.value === "string" ? props.value : ""}
          onChange={(event) =>
            event.target.value && props.onChange(event.target.value)
          }
        />
      );
    case "days":
      return (
        <DaysControl
          value={props.value as Weekday[] | undefined}
          onChange={props.onChange}
        />
      );
    case "offsetMinutes":
      return (
        <OffsetControl
          value={typeof props.value === "number" ? props.value : 0}
          onChange={props.onChange}
        />
      );
    case "minutes":
      return (
        <MinutesControl
          field={props.field}
          value={props.value}
          onChange={props.onChange}
        />
      );
    case "percent":
      return (
        <PercentControl
          name={props.name}
          field={props.field}
          value={props.value}
          context={props.context}
          onChange={props.onChange}
        />
      );
    case "lux":
      return (
        <LuxControl
          field={props.field}
          value={props.value}
          context={props.context}
          onChange={props.onChange}
        />
      );
    case "temperature":
      return (
        <TemperatureControl
          name={props.name}
          field={props.field}
          value={props.value}
          context={props.context}
          onChange={props.onChange}
        />
      );
    case "choice": {
      const options = Object.entries(kind.labels).map(([value, text]) => ({
        value,
        label: sentenceStart(text),
      }));
      return options.length <= 3 ? (
        <SegmentedControl
          fill
          label={label}
          options={options}
          value={props.value as string | undefined}
          onValueChange={props.onChange}
        />
      ) : (
        <OptionList
          label={label}
          options={options}
          selected={props.value as string | undefined}
          onSelect={props.onChange}
        />
      );
    }
    case "boolean":
      return (
        <SegmentedControl
          fill
          label={label}
          options={[
            { value: "true", label: words.on },
            { value: "false", label: words.off },
          ]}
          value={
            props.value === undefined ? undefined : String(props.value === true)
          }
          onValueChange={(value) => props.onChange(value === "true")}
        />
      );
    case "names": {
      if (kind.names === "device") {
        const kinds = props.context.deviceKinds;
        // A machine's programme only where the core tells it.
        const machines = props.field.machine === true;
        const devices = home.devices.filter(
          (device) =>
            (!machines || canShowCycle(device)) &&
            (!kinds ||
              device.capabilities.some((capability) =>
                matchesCapability(
                  capability,
                  kinds,
                  props.context.config.field,
                  props.context.deviceCommand,
                  props.context.config.value,
                  props.context.config.operator,
                ),
              )),
        );
        const roomName = (id: string | null) =>
          rooms.find((room) => room.id === id)?.name ?? words.noRoom;
        return (
          <OptionList
            label={label}
            options={[...devices]
              .sort(
                (a, b) =>
                  compareNames(roomName(a.roomId), roomName(b.roomId)) ||
                  compareNames(a.name, b.name),
              )
              .map((device) => ({
                value: device.id,
                label: device.name,
                group: roomName(device.roomId),
              }))}
            selected={props.value as string | undefined}
            onSelect={props.onChange}
          />
        );
      }
      const list =
        kind.names === "room" ? rooms : kind.names === "floor" ? floors : zones;
      return (
        <OptionList
          label={label}
          options={list.map((each) => ({ value: each.id, label: each.name }))}
          selected={props.value as string | undefined}
          onSelect={props.onChange}
        />
      );
    }
    case "place": {
      const value = props.value as { kind?: string; id?: string } | undefined;
      const selected = value?.kind === "home" ? "home" : value?.id;
      return (
        <OptionList
          label={label}
          // From the widest place to the narrowest: the whole home, its
          // floors in their order, its rooms, then the zones that cross
          // them.
          options={[
            {
              value: "home",
              label: words.wholeHomeFirst,
              group: words.everywhere,
            },
            ...floors.map((floor) => ({
              value: `floor:${floor.id}`,
              label: floor.name,
              group: words.floors,
            })),
            ...rooms.map((room) => ({
              value: `room:${room.id}`,
              label: room.name,
              group: words.rooms,
            })),
            ...zones.map((zone) => ({
              value: `zone:${zone.id}`,
              label: zone.name,
              group: words.zones,
            })),
          ]}
          selected={
            selected === "home"
              ? "home"
              : value
                ? `${value.kind}:${selected}`
                : undefined
          }
          onSelect={(picked) => {
            if (picked === "home") return props.onChange({ kind: "home" });
            const [placeKind, id] = picked.split(":");
            props.onChange({ kind: placeKind, id });
          }}
        />
      );
    }
    case "entityOf":
      return (
        <OptionList
          label={label}
          options={home.entities
            .filter((entity) => entity.type === kind.type)
            .map((entity) => ({ value: entity.key, label: entity.name }))
            .sort((a, b) => compareNames(a.label, b.label))}
          selected={props.value as string | undefined}
          onSelect={props.onChange}
        />
      );
    case "partOf": {
      const of = props.context.config[kind.of];
      const device = home.devices.find((each) => each.id === of);
      return (
        <OptionList
          label={label}
          options={(device?.capabilities ?? []).map((capability) => ({
            value: capability.id,
            label: `${sentenceStart(capability.kind)} (${capability.id})`,
          }))}
          selected={props.value as string | undefined}
          onSelect={props.onChange}
        />
      );
    }
    case "options":
      return (
        <OptionList
          label={label}
          options={kind.options.map((value) => ({ value, label: value }))}
          selected={props.value as string | undefined}
          onSelect={props.onChange}
        />
      );
    case "number":
      return (
        <Input
          type="number"
          aria-label={label}
          min={kind.minimum}
          max={kind.maximum}
          value={typeof props.value === "number" ? props.value : ""}
          onChange={(event) =>
            props.onChange(
              event.target.value === ""
                ? undefined
                : Number(event.target.value),
            )
          }
        />
      );
    case "text":
      return (
        <Input
          aria-label={label}
          value={typeof props.value === "string" ? props.value : ""}
          onChange={(event) =>
            props.onChange(
              event.target.value === "" ? undefined : event.target.value,
            )
          }
        />
      );
    default:
      return (
        <JsonControl
          label={label}
          value={props.value}
          onChange={props.onChange}
        />
      );
  }
}

// Anything else, such as a command's record: JSON, checked as it is typed.
function JsonControl(props: {
  label: string;
  value: unknown;
  onChange(value: unknown): void;
}) {
  const [text, setText] = useState(() =>
    props.value === undefined ? "" : JSON.stringify(props.value, null, 2),
  );
  const [valid, setValid] = useState(true);
  const { words } = useWords(automationsWords);
  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        aria-label={props.label}
        aria-invalid={!valid}
        value={text}
        rows={4}
        onChange={(event) => {
          setText(event.target.value);
          if (event.target.value.trim() === "") {
            setValid(true);
            props.onChange(undefined);
            return;
          }
          try {
            props.onChange(JSON.parse(event.target.value));
            setValid(true);
          } catch {
            setValid(false);
          }
        }}
        className={cn(
          "w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-[13px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        )}
      />
      {!valid && (
        <span className="text-[13px] leading-[18px] font-medium">
          {words.useJson}
        </span>
      )}
    </div>
  );
}
