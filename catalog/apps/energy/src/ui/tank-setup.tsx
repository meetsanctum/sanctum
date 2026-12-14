import {
  Button,
  Input,
  number,
  useCurrency,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useState } from "react";
import type { Entry, Setup, Snapshot } from "../model";
import { energyWords } from "../words";
import { customName } from "../equipment";
import { Tank } from "./tank";
import { Question, Sheet, Stepper, StopTracking } from "./sheet";
import { without } from "./parts";
import type { Apply } from "./setup";

// The oil tank's setup: its size and how much is in it today, which becomes
// the first reading, then the reserve and the supplier's delivery time, with
// what the oil cost if it is known. The tank's money is counted in the
// home's currency, fixed once oil is recorded. Editing saves each change.

const sizes = [1000, 1500, 2000, 3000, 4000, 6000];

export function TankSheet(props: {
  data: Snapshot;
  editing: boolean;
  busy: boolean;
  problem?: string;
  apply: Apply;
  close: () => void;
}) {
  const { words: w, language } = useWords(energyWords);
  const home = useCurrency();
  const saved = props.data.settings;
  const locked = props.data.entries.length > 0;
  const [s, set] = useState<Setup>(() => ({
    ...saved,
    storage: "tank",
    currency: locked ? saved.currency : (home ?? saved.currency),
  }));
  const [step, go] = useState<1 | 2>(1);
  const [other, chooseOther] = useState(!sizes.includes(saved.capacity));
  const [today, setToday] = useState("");
  const [price, setPrice] = useState("");
  const change = (next: Partial<Setup>) => {
    const draft = { ...s, ...next };
    set(draft);
    if (props.editing) void props.apply(draft);
  };
  const litresToday = today === "" ? null : Number(today);
  const todayValid =
    litresToday !== null &&
    Number.isFinite(litresToday) &&
    litresToday >= 0 &&
    litresToday <= s.capacity;
  const unitCost = price === "" ? null : Number(price);
  const priceValid =
    unitCost === null ||
    (Number.isFinite(unitCost) && unitCost >= 0 && unitCost <= 10000);
  const reserveMax = Math.max(0, s.capacity - 100);
  const reserve = (
    <Question label={w.reserve} hint={w.reserveHint}>
      <Stepper
        label={w.reserve}
        value={s.reserve}
        step={100}
        min={0}
        max={reserveMax}
        shown={number(language, s.reserve) + " L"}
        onChange={(reserve) => change({ reserve })}
      />
    </Question>
  );
  const lead = (
    <Question label={w.lead} hint={w.leadHint}>
      <Stepper
        label={w.lead}
        value={s.lead}
        step={1}
        min={1}
        max={90}
        shown={number(language, s.lead) + " " + w.days}
        onChange={(lead) => change({ lead })}
      />
    </Question>
  );
  const size = (
    <Question label={w.tankSize} hint={locked ? w.lock : w.sizeHint}>
      <div
        role="radiogroup"
        aria-label={w.tankSize}
        className="flex flex-wrap gap-2"
      >
        {sizes.map((litres) => (
          <Button
            key={litres}
            type="button"
            role="radio"
            variant="tile"
            size="chip"
            disabled={locked}
            aria-checked={!other && s.capacity === litres}
            onClick={() => {
              chooseOther(false);
              change({
                capacity: litres,
                reserve: Math.min(s.reserve, Math.max(0, litres - 100)),
              });
            }}
          >
            {number(language, litres) + " L"}
          </Button>
        ))}
        <Button
          type="button"
          role="radio"
          variant="tile"
          size="chip"
          disabled={locked}
          aria-checked={other}
          onClick={() => chooseOther(true)}
        >
          {w.otherSize}
        </Button>
      </div>
      {other && (
        <Input
          type="number"
          name="capacity"
          aria-label={w.capacity}
          min={1}
          max={1000000}
          disabled={locked}
          defaultValue={s.capacity}
          onBlur={(e) => {
            const v = e.target.valueAsNumber;
            if (
              Number.isInteger(v) &&
              v >= 1 &&
              v <= 1000000 &&
              v !== s.capacity
            )
              change({ capacity: v, reserve: Math.min(s.reserve, v - 1) });
          }}
        />
      )}
    </Question>
  );
  if (props.editing)
    return (
      <Sheet
        title={w.tank}
        close={props.close}
        busy={props.busy}
        problem={props.problem}
        footer={
          <StopTracking
            explain={w.stopTank}
            busy={props.busy}
            stop={() => {
              void props
                .apply(without(saved, "tank"))
                .then((ok) => ok && props.close());
            }}
          />
        }
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="energy-tank-name" className="text-[15px] font-medium">
            {w.itemName}
          </label>
          <Input
            id="energy-tank-name"
            name="tankName"
            maxLength={64}
            placeholder={w.tank}
            defaultValue={customName(saved.tankName, "tank", "tank")}
            onBlur={(e) => {
              const name = e.target.value.trim();
              if (name !== customName(saved.tankName, "tank", "tank"))
                change({ tankName: name || w.tank });
            }}
          />
        </div>
        {size}
        {reserve}
        {lead}
      </Sheet>
    );
  const first: Entry | undefined =
    todayValid && litresToday !== null
      ? {
          kind: "reading",
          date: props.data.today,
          level: { unit: "litres", value: litresToday },
          resolution: 0.1,
          correction: false,
          unitCost: locked ? null : unitCost,
        }
      : undefined;
  return (
    <Sheet
      title={step === 1 ? w.tankQuestion : w.orderQuestion}
      step={step}
      close={props.close}
      busy={props.busy}
      problem={props.problem}
      footer={
        step === 1 ? (
          <Button
            type="button"
            className="ms-auto"
            disabled={!todayValid}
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
              disabled={props.busy || !priceValid || s.reserve >= s.capacity}
              onClick={() => {
                void props.apply(s, first).then((ok) => ok && props.close());
              }}
            >
              {w.addTank}
            </Button>
          </>
        )
      }
    >
      {step === 1 ? (
        <>
          {size}
          <Question label={w.inTank} hint={w.inTankHint} htmlFor="energy-today">
            <Input
              id="energy-today"
              name="today"
              type="number"
              inputMode="numeric"
              min={0}
              max={s.capacity}
              value={today}
              aria-invalid={today !== "" && !todayValid}
              onChange={(e) => setToday(e.target.value)}
            />
          </Question>
          {todayValid && litresToday !== null && (
            <Tank
              amount={litresToday}
              capacity={s.capacity}
              reserve={s.reserve}
            >
              {null}
            </Tank>
          )}
        </>
      ) : (
        <>
          {reserve}
          {lead}
          {!locked && (
            <Question
              label={w.unitCost + " · " + s.currency}
              hint={w.priceHint}
              htmlFor="energy-price"
            >
              <Input
                id="energy-price"
                name="unitCost"
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                value={price}
                aria-invalid={!priceValid}
                onChange={(e) => setPrice(e.target.value)}
              />
            </Question>
          )}
        </>
      )}
    </Sheet>
  );
}
