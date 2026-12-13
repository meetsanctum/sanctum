import {
  formatTemperature,
  PageSection,
  Problem,
  useTemperatureUnit,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Setup, Snapshot } from "../model";
import { energyWords } from "../words";
import { customName, key } from "../equipment";
import { Field, Select, note } from "./fields";
import { staleReading } from "./readings";

function draft(s: Setup) {
  return {
    ...s,
    sourceName: customName(s.sourceName, "source", s.source),
    distributionName: customName(
      s.distributionName,
      "distribution",
      s.distribution,
    ),
    tankName: customName(s.tankName, "tank", "tank"),
    batteryName: customName(s.batteryName, "battery", "battery"),
  };
}

export function Settings({
  data,
  save,
}: {
  data: Snapshot;
  save: (settings: Setup) => void;
}) {
  const { language, words: w } = useWords(energyWords);
  const unit = useTemperatureUnit();
  const [s, set] = useState(() => draft(data.settings));
  const [hasStorageChoice, chooseStorage] = useState(
    data.revision > 0 || data.settings.storage !== null,
  );
  const [problem, report] = useState<{ field: string; reason: string }>();
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!problem) return;
    const form = formRef.current;
    const control = form?.elements.namedItem(problem.field);
    if (control instanceof HTMLElement) {
      control.focus({ preventScroll: true });
      form
        ?.querySelector("#energy-problem")
        ?.parentElement?.scrollIntoView?.({ block: "center" });
    }
  }, [problem]);
  const patch = (changes: Partial<Setup>) => {
    report(undefined);
    set({ ...s, ...changes });
  };
  const locked = data.entries.length > 0;
  const nothing: [string, string] = ["", w.none];
  function saveActive() {
    const saved = data.settings;
    const next = { ...s };
    const original = draft(saved);
    next.sourceName = s.source
      ? s.sourceName.trim() || w[s.source]
      : original.sourceName || w.source;
    next.distributionName = s.distribution
      ? s.distributionName.trim() || w[s.distribution]
      : original.distributionName || w.distribution;
    if (!s.distribution) {
      next.flow = null;
      next.back = null;
    }
    if (s.storage === "tank") {
      next.tankName = s.tankName.trim() || w.tank;
    } else {
      next.tankName = saved.tankName;
      next.capacity = saved.capacity;
      next.reserve = saved.reserve;
      next.lead = saved.lead;
      next.currency = saved.currency;
    }
    if (s.storage === "battery") {
      next.batteryName = s.batteryName.trim() || w.battery;
    } else {
      next.batteryName = saved.batteryName;
      next.batteryCapacity = saved.batteryCapacity;
      next.charge = saved.charge;
    }
    save(next);
  }

  function name(
    field: "sourceName" | "distributionName" | "tankName" | "batteryName",
    placeholder: string,
  ) {
    return (
      <Field
        label={w.itemName}
        name={field}
        required={false}
        placeholder={placeholder}
        maxLength={64}
        value={s[field]}
        onChange={(e) => patch({ [field]: e.target.value })}
      />
    );
  }
  const temp = (value: number | null) =>
    unit && value !== null
      ? formatTemperature(value, unit, { language })
      : w.noData;
  const now = Date.now();
  const options = data.sensors.map((p): [string, string, string] => {
    const binding = [s.flow, s.back, s.outside].find(
      (part) => part && typeof part === "object" && key(part) === key(p),
    );
    const interval =
      binding && typeof binding === "object" ? binding.intervalMinutes : null;
    return [
      key(p),
      p.name,
      !p.available
        ? w.unknown
        : staleReading(p, interval, now)
          ? w.stale
          : temp(p.value),
    ];
  });
  function probe(field: "flow" | "back" | "outside") {
    const selected = s[field];
    const choices: [string, string, string?][] = [...options];
    if (field === "outside") {
      const weather = data.weather;
      choices.unshift(
        [
          "weather",
          w.weather,
          !weather
            ? w.noData
            : now - Date.parse(weather.at) >= 7200000
              ? w.stale
              : temp(weather.value),
        ],
        ["none", w.none],
      );
    } else choices.unshift(nothing);
    const value =
      typeof selected === "string" ? selected : selected ? key(selected) : "";
    if (!choices.some(([id]) => id === value)) choices.push([value, w.missing]);
    return withFeedback(
      field,
      <Select
        invalid={invalid(field)}
        name={field}
        label={w[field]}
        value={value}
        options={choices}
        onChange={(id) => {
          const sensor = data.sensors.find((p) => key(p) === id);
          const original = data.settings[field];
          patch({
            [field]: sensor
              ? original && typeof original === "object" && key(original) === id
                ? original
                : {
                    device: sensor.device,
                    capability: sensor.capability,
                    intervalMinutes: null,
                  }
              : id || null,
          });
        }}
      />,
    );
  }

  const numeric = {
    capacity: w.capacityRange,
    reserve: w.reserveRange,
    lead: w.leadRange,
    batteryCapacity: w.batteryRange,
    charge: w.chargeRange,
  };
  function submit(form: HTMLFormElement) {
    function reject(field: string, reason: string) {
      report({ field, reason });
    }
    if (s.distribution && s.flow && s.back && key(s.flow) === key(s.back))
      return reject("back", w.distinct);
    if (!hasStorageChoice) return reject("storage", w.chooseStorageHelp);
    if (!s.storage && !s.distribution)
      return reject("distribution", w.chooseEquipment);
    for (const [field, reason] of Object.entries(numeric)) {
      const input = form.elements.namedItem(field);
      if (input instanceof HTMLInputElement && !input.validity.valid)
        return reject(field, reason);
    }
    if (s.storage === "tank" && s.reserve >= s.capacity)
      return reject("reserve", w.low);
    saveActive();
  }
  function feedback(field: string) {
    if (problem?.field !== field) return null;
    return (
      <div id="energy-problem" className="mt-2">
        <Problem title={w.notSaved}>{problem.reason}</Problem>
      </div>
    );
  }
  function withFeedback(field: string, control: ReactNode) {
    return (
      <div>
        {control}
        {feedback(field)}
      </div>
    );
  }
  const invalid = (field: string) => problem?.field === field;
  return (
    <form
      ref={formRef}
      className="energy-settings flex flex-col gap-6"
      id="energy-edit"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit(e.currentTarget);
      }}
    >
      <PageSection id="source" title={w.source}>
        <Select
          name="source"
          label={w.type}
          value={s.source ?? ""}
          options={[nothing, ["oil", w.oil], ["pump", w.pump]]}
          disabled={[w.gas, w.pellet, w.district]}
          onChange={(v) => patch({ source: (v as Setup["source"]) || null })}
        />
        {s.source && name("sourceName", w[s.source])}
      </PageSection>
      <div>
        <PageSection id="distribution" title={w.distribution}>
          {withFeedback(
            "distribution",
            <Select
              name="distribution"
              label={w.type}
              invalid={invalid("distribution")}
              value={s.distribution ?? ""}
              options={[
                nothing,
                ["floor", w.floor],
                ["radiators", w.radiators],
              ]}
              disabled={[w.fan, w.air, w.wall]}
              onChange={(v) =>
                patch({ distribution: (v as Setup["distribution"]) || null })
              }
            />,
          )}
          {s.distribution && (
            <>
              {name("distributionName", w[s.distribution])}
              {probe("flow")}
              {probe("back")}
            </>
          )}
          {probe("outside")}
        </PageSection>
      </div>
      <div>
        <PageSection id="storage" title={w.storage}>
          <Select
            name="storage"
            label={w.type}
            invalid={invalid("storage")}
            value={hasStorageChoice ? (s.storage ?? "none") : ""}
            options={[
              ...(!hasStorageChoice
                ? [["", w.chooseStorage] as [string, string]]
                : []),
              ["none", w.noStorage],
              ["tank", w.tank],
              ["battery", w.battery],
            ]}
            disabled={[w.pellets, w.gasTank]}
            onChange={(v) => {
              chooseStorage(true);
              patch({ storage: v === "none" ? null : (v as Setup["storage"]) });
            }}
          />
          {s.storage === "tank" && (
            <>
              {name("tankName", w.tank)}
              {withFeedback(
                "capacity",
                <Field
                  type="number"
                  label={w.capacity}
                  name="capacity"
                  invalid={invalid("capacity")}
                  min={1}
                  max={1000000}
                  disabled={locked}
                  defaultValue={Number.isFinite(s.capacity) ? s.capacity : ""}
                  onChange={(e) => patch({ capacity: e.target.valueAsNumber })}
                />,
              )}
              {withFeedback(
                "reserve",
                <Field
                  type="number"
                  label={w.reserve}
                  name="reserve"
                  invalid={invalid("reserve")}
                  min={0}
                  max={999999}
                  defaultValue={Number.isFinite(s.reserve) ? s.reserve : ""}
                  onChange={(e) => patch({ reserve: e.target.valueAsNumber })}
                />,
              )}
              {withFeedback(
                "lead",
                <Field
                  type="number"
                  label={w.lead}
                  name="lead"
                  invalid={invalid("lead")}
                  min={1}
                  max={90}
                  defaultValue={Number.isFinite(s.lead) ? s.lead : ""}
                  onChange={(e) => patch({ lead: e.target.valueAsNumber })}
                />,
              )}
              <Select
                label={w.currency}
                value={s.currency}
                options={(locked
                  ? [s.currency]
                  : ["CHF", "EUR", "GBP", "USD"]
                ).map((code) => [code, code])}
                onChange={(v) => patch({ currency: v as Setup["currency"] })}
              />
              {locked && <p className={note}>{w.lock}</p>}
            </>
          )}
          {s.storage === "battery" && (
            <>
              {name("batteryName", w.battery)}
              {withFeedback(
                "batteryCapacity",
                <Field
                  type="number"
                  label={w.batteryCapacity}
                  name="batteryCapacity"
                  invalid={invalid("batteryCapacity")}
                  step="any"
                  min={0.01}
                  max={1000000}
                  defaultValue={
                    Number.isFinite(s.batteryCapacity) ? s.batteryCapacity : ""
                  }
                  onChange={(e) =>
                    patch({ batteryCapacity: e.target.valueAsNumber })
                  }
                />,
              )}
              {withFeedback(
                "charge",
                <Field
                  type="number"
                  label={w.charge}
                  name="charge"
                  invalid={invalid("charge")}
                  step="any"
                  min={0}
                  max={100}
                  required={false}
                  defaultValue={s.charge ?? ""}
                  onChange={(e) =>
                    patch({
                      charge: e.target.value ? e.target.valueAsNumber : null,
                    })
                  }
                />,
              )}
            </>
          )}
        </PageSection>
        {feedback("storage")}
      </div>
    </form>
  );
}
