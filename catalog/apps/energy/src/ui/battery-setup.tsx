import { Button, Input, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";
import type { Setup, Snapshot } from "../model";
import { energyWords } from "../words";
import { customName } from "../equipment";
import { Question, Sheet, StopTracking } from "./sheet";
import { without } from "./parts";
import type { Apply } from "./setup";

// The battery's setup: how much it holds, then how full it is now, which
// may be left blank. Editing saves each change.

export function BatterySheet(props: {
  data: Snapshot;
  editing: boolean;
  busy: boolean;
  problem?: string;
  apply: Apply;
  close: () => void;
}) {
  const { words: w } = useWords(energyWords);
  const saved = props.data.settings;
  const [s, set] = useState<Setup>(() => ({ ...saved, storage: "battery" }));
  const [step, go] = useState<1 | 2>(1);
  const change = (next: Partial<Setup>) => {
    const draft = { ...s, ...next };
    set(draft);
    if (props.editing) void props.apply(draft);
  };
  const capacity = (
    <Question
      key="capacity"
      label={w.batteryCapacity}
      hint={w.batteryHint}
      htmlFor="energy-battery-capacity"
    >
      <Input
        id="energy-battery-capacity"
        name="batteryCapacity"
        type="number"
        inputMode="decimal"
        step="any"
        min={0.01}
        max={1000000}
        defaultValue={s.batteryCapacity}
        onBlur={(e) => {
          const v = e.target.valueAsNumber;
          if (v > 0 && v <= 1000000 && v !== s.batteryCapacity)
            change({ batteryCapacity: v });
        }}
      />
    </Question>
  );
  const charge = (
    <Question
      key="charge"
      label={w.charge}
      hint={w.chargeHint}
      htmlFor="energy-charge"
    >
      <Input
        id="energy-charge"
        name="charge"
        type="number"
        inputMode="decimal"
        step="any"
        min={0}
        max={100}
        defaultValue={s.charge ?? ""}
        onBlur={(e) => {
          const v = e.target.value === "" ? null : e.target.valueAsNumber;
          if (v === null || (v >= 0 && v <= 100))
            if (v !== s.charge) change({ charge: v });
        }}
      />
    </Question>
  );
  if (props.editing)
    return (
      <Sheet
        title={w.battery}
        close={props.close}
        busy={props.busy}
        problem={props.problem}
        footer={
          <StopTracking
            explain={w.stopBattery}
            busy={props.busy}
            stop={() => {
              void props
                .apply(without(saved, "battery"))
                .then((ok) => ok && props.close());
            }}
          />
        }
      >
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="energy-battery-name"
            className="text-[15px] font-medium"
          >
            {w.itemName}
          </label>
          <Input
            id="energy-battery-name"
            name="batteryName"
            maxLength={64}
            placeholder={w.battery}
            defaultValue={customName(saved.batteryName, "battery", "battery")}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name !== customName(saved.batteryName, "battery", "battery"))
                change({ batteryName: name || w.battery });
            }}
          />
        </div>
        {capacity}
        {charge}
      </Sheet>
    );
  return (
    <Sheet
      title={step === 1 ? w.batteryQuestion : w.chargeQuestion}
      step={step}
      close={props.close}
      busy={props.busy}
      problem={props.problem}
      footer={
        step === 1 ? (
          <Button
            type="button"
            className="ms-auto"
            disabled={!(s.batteryCapacity > 0)}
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
              disabled={props.busy}
              onClick={() => {
                void props.apply(s).then((ok) => ok && props.close());
              }}
            >
              {w.addBattery}
            </Button>
          </>
        )
      }
    >
      {step === 1 ? capacity : charge}
    </Sheet>
  );
}
