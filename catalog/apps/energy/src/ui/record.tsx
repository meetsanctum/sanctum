import { PageSection, Switch, number, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";
import { energyWords } from "../words";
import type { Entry, Snapshot } from "../model";
import { Field, Row, Select, note } from "./fields";

export function RecordOil({
  data,
  amount,
  delivery,
  save,
}: {
  data: Snapshot;
  amount: number | null;
  delivery: boolean;
  save: (event: Entry) => void;
}) {
  const { language, words: w } = useWords(energyWords);
  const s = data.settings;
  const [unit, choose] = useState<"litres" | "percent">("litres");
  const [correction, correct] = useState(false);
  const [value, setValue] = useState("");
  const [invoice, setInvoice] = useState("");
  const max = delivery
    ? s.capacity - (amount ?? 0)
    : unit === "percent"
      ? 100
      : s.capacity;
  return (
    <form
      id="energy-edit"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const date = String(fields.get("date"));
        const cost = fields.get("unitCost");
        save(
          delivery
            ? {
                kind: "delivery",
                date,
                litres: Number(value),
                invoiceCents: Math.round(Number(invoice) * 100),
              }
            : {
                kind: "reading",
                date,
                level: { unit, value: Number(value) },
                resolution: unit === "percent" ? s.capacity / 1000 : 0.1,
                unitCost: cost ? Number(cost) : null,
                correction,
              },
        );
      }}
    >
      <PageSection id="record" title={s.tankName}>
        <Field
          type="date"
          label={w.date}
          name="date"
          min={data.entries.at(-1)?.date ?? "1900-01-01"}
          max={data.today}
          defaultValue={data.today}
        />
        {!delivery && (
          <Select
            value={unit}
            onChange={(v) => {
              choose(v as typeof unit);
              setValue("");
            }}
            label={w.unit}
            options={[
              ["litres", w.volume],
              ["percent", w.percent],
            ]}
          />
        )}
        <Field
          type="number"
          label={
            delivery
              ? w.litres
              : w.level + (unit === "litres" ? " (L)" : " (%)")
          }
          value={value}
          min={delivery ? 1 : 0}
          max={max}
          step={delivery ? 1 : 0.1}
          onChange={(e) => setValue(e.target.value)}
        />
        {Number(value) > max && (
          <p role="alert" className={note}>
            {w.full}
          </p>
        )}
        {delivery ? (
          <>
            <Field
              type="number"
              min={0.01}
              max={1e10}
              step={0.01}
              label={w.price + " (" + s.currency + ")"}
              value={invoice}
              onChange={(e) => setInvoice(e.target.value)}
            />
            {Number(value) > 0 &&
              Number(value) <= max &&
              Number(invoice) > 0 && (
                <p className={note}>
                  {number(language, Number(invoice) / Number(value), {
                    style: "currency",
                    currency: s.currency,
                  })}
                  /L · {number(language, (amount ?? 0) + Number(value))} L
                </p>
              )}
          </>
        ) : (
          <>
            {amount !== null && (
              <>
                <Row label={w.correction}>
                  <Switch checked={correction} onCheckedChange={correct} />
                </Row>
                <p className={note}>{w.correctHint}</p>
              </>
            )}
            {(amount === null || correction) && (
              <>
                <Field
                  label={w.unitCost + " · " + s.currency}
                  type="number"
                  step=".0001"
                  name="unitCost"
                  min="0"
                  max="10000"
                  required={false}
                />
                <p className={note}>{w.initial}</p>
              </>
            )}
          </>
        )}
      </PageSection>
    </form>
  );
}
