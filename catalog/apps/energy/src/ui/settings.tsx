import { icons, PageSection, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";
import type { Binding, Setup, Snapshot } from "../model";
import { energyWords } from "../words";
import { Equipment, Field, Select, note } from "./fields";

export const key = (part: Binding) =>
  JSON.stringify([part.device, part.capability]);
export function Settings({
  data,
  save,
  editDistribution,
}: {
  editDistribution?: boolean;
  data: Snapshot;
  save: (settings: Setup) => void;
}) {
  const { words: w } = useWords(energyWords);
  const [s, set] = useState(data.settings);
  const patch = (changes: Partial<Setup>) => set({ ...s, ...changes });
  const [expanded, expand] = useState(editDistribution ? "distribution" : "");
  const edit = (id: string) => ({
    label: expanded === id ? w.done : w.edit,
    expanded: expanded === id,
    toggle: () => expand(expanded === id ? "" : id),
  });
  const selectType = (id: "source" | "distribution" | "storage", v: string) => {
    if (id === "distribution" && !v)
      patch({ distribution: null, flow: null, back: null });
    else patch({ [id]: v || null });
    expand(v ? id : "");
  };
  // Keep drafts while switching types. Only save edits for active equipment.
  function saveActive() {
    const saved = data.settings;
    const next = { ...s };
    if (!s.source) next.sourceName = saved.sourceName;
    if (!s.distribution) next.distributionName = saved.distributionName;
    if (s.storage !== "tank") {
      next.tankName = saved.tankName;
      next.capacity = saved.capacity;
      next.reserve = saved.reserve;
      next.lead = saved.lead;
      next.currency = saved.currency;
    }
    if (s.storage !== "battery") {
      next.batteryName = saved.batteryName;
      next.batteryCapacity = saved.batteryCapacity;
      next.charge = saved.charge;
    }
    save(next);
  }
  const locked = data.entries.length > 0;
  const nothing: [string, string] = ["", w.none];
  function probe(field: "flow" | "back" | "outside") {
    const selected = s[field];
    const options: [string, string][] = data.sensors.map((p) => [
      key(p),
      p.name,
    ]);
    options.unshift(field === "outside" ? ["none", w.none] : nothing);
    if (field === "outside") options.unshift(["weather", w.weather]);
    const value =
      typeof selected === "string" ? selected : selected ? key(selected) : "";
    if (!options.some(([id]) => id === value)) options.push([value, w.missing]);
    const bindingProps = {
      label: w[field],
      options,
      value,
      onChange: (id: string) => {
        const probe = data.sensors.find((p) => key(p) === id);
        patch({
          [field]: probe
            ? {
                device: probe.device,
                capability: probe.capability,
                intervalMinutes: null,
              }
            : id || null,
        });
      },
    };
    return (
      <>
        {field === "outside" ? (
          <Equipment icon={icons.Thermometer} {...bindingProps} />
        ) : (
          <Select {...bindingProps} />
        )}
        {expanded === "distribution" &&
          selected &&
          typeof selected !== "string" && (
            <Field
              label={w.interval}
              required={false}
              type="number"
              min={1}
              max={1440}
              value={selected.intervalMinutes ?? ""}
              onChange={(e) =>
                patch({
                  [field]: {
                    ...selected,
                    intervalMinutes: e.target.value
                      ? e.target.valueAsNumber
                      : null,
                  },
                })
              }
            />
          )}
      </>
    );
  }
  const duplicate = s.flow && s.back && key(s.flow) === key(s.back);
  return (
    <form
      className="flex flex-col gap-6 [--edit-width:4.5rem] in-[[lang=de]]:[--edit-width:7.5rem]"
      id="energy-edit"
      onSubmit={(e) => {
        e.preventDefault();
        if (duplicate) expand("distribution");
        else if (s.storage === "tank" && s.reserve >= s.capacity)
          expand("storage");
        else saveActive();
      }}
    >
      <PageSection id="source" title={w.source}>
        <Equipment
          icon={s.source === "pump" ? icons.Fan : icons.Flame}
          edit={edit("source")}
          label={s.source ? s.sourceName : w.source}
          value={s.source ?? ""}
          options={[nothing, ["oil", w.oil], ["pump", w.pump]]}
          disabled={[w.gas, w.pellet, w.district]}
          onChange={(v) => selectType("source", v)}
        />
        {s.source && expanded === "source" && (
          <Field
            label={w.itemName}
            maxLength={64}
            value={s.sourceName}
            onChange={(e) => patch({ sourceName: e.target.value })}
          />
        )}
      </PageSection>
      <PageSection id="distribution" title={w.distribution}>
        <Equipment
          icon={s.distribution === "radiators" ? icons.Heater : icons.Waves}
          edit={edit("distribution")}
          hint={
            s.distribution
              ? [s.flow, s.back]
                  .map(
                    (part) =>
                      part &&
                      data.sensors.find((item) => key(item) === key(part))
                        ?.name,
                  )
                  .filter(Boolean)
                  .join(" · ")
              : undefined
          }
          label={s.distribution ? s.distributionName : w.distribution}
          value={s.distribution ?? ""}
          options={[nothing, ["floor", w.floor], ["radiators", w.radiators]]}
          disabled={[w.fan, w.air, w.wall]}
          onChange={(v) => selectType("distribution", v)}
        />
        {s.distribution && expanded === "distribution" && (
          <>
            <Field
              label={w.itemName}
              maxLength={64}
              value={s.distributionName}
              onChange={(e) => patch({ distributionName: e.target.value })}
            />
            {probe("flow")}
            {probe("back")}
            {duplicate && (
              <p role="alert" className={note}>
                {w.distinct}
              </p>
            )}
          </>
        )}
        {probe("outside")}
      </PageSection>
      <PageSection id="storage" title={w.storage}>
        <Equipment
          icon={s.storage === "battery" ? icons.BatteryCharging : icons.Fuel}
          edit={edit("storage")}
          label={
            s.storage === "tank"
              ? s.tankName
              : s.storage === "battery"
                ? s.batteryName
                : w.storage
          }
          value={s.storage ?? ""}
          options={[nothing, ["tank", w.tank], ["battery", w.battery]]}
          disabled={[w.pellets, w.gasTank]}
          onChange={(v) => selectType("storage", v)}
        />
        {s.storage === "tank" && expanded === "storage" && (
          <>
            <Field
              label={w.itemName}
              maxLength={64}
              value={s.tankName}
              onChange={(e) => patch({ tankName: e.target.value })}
            />
            <Field
              type="number"
              label={w.capacity}
              min={1}
              max={1000000}
              disabled={locked}
              defaultValue={s.capacity}
              onChange={(e) => patch({ capacity: e.target.valueAsNumber })}
            />
            <Field
              type="number"
              label={w.reserve}
              min={0}
              defaultValue={s.reserve}
              onChange={(e) => patch({ reserve: e.target.valueAsNumber })}
            />
            {s.reserve >= s.capacity && (
              <p role="alert" className={note}>
                {w.low}
              </p>
            )}
            <Field
              type="number"
              label={w.lead}
              min={1}
              max={90}
              defaultValue={s.lead}
              onChange={(e) => patch({ lead: e.target.valueAsNumber })}
            />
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
        {s.storage === "battery" && expanded === "storage" && (
          <>
            <Field
              label={w.itemName}
              maxLength={64}
              value={s.batteryName}
              onChange={(e) => patch({ batteryName: e.target.value })}
            />
            <Field
              type="number"
              label={w.batteryCapacity}
              step="any"
              min={0.01}
              max={1000000}
              defaultValue={s.batteryCapacity}
              onChange={(e) =>
                patch({ batteryCapacity: e.target.valueAsNumber })
              }
            />
            <Field
              type="number"
              label={w.charge}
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
            />
          </>
        )}
      </PageSection>
      <PageSection id="other" title={w.other} hint={w.soon}>
        {[w.electricity, w.solar, w.ev].map((label) => (
          <p key={label} aria-disabled className={note}>
            {label}
          </p>
        ))}
      </PageSection>
      <PageSection id="access" title={w.permissions}>
        <p className={note}>
          {w.sensors} · {data.canReadSensors ? w.on : w.off}
        </p>
        <p className={note}>
          {w.sensorHistory} · {data.canReadHistory ? w.on : w.off}
        </p>
        {s.outside === "weather" && (
          <p className={note}>
            {w.weather} · {data.canReadWeather ? w.on : w.off}
          </p>
        )}
      </PageSection>
    </form>
  );
}
