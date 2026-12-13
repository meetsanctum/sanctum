import { Input, NativeSelect, NativeSelectOption } from "@meetsanctum/ui-sdk";
import type { ComponentProps, ReactNode } from "react";

export function Row({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-12 flex-wrap items-center justify-between gap-x-5 gap-y-1 px-2.5 py-2 in-[.energy-settings]:grid in-[.energy-settings]:grid-cols-1 sm:in-[.energy-settings]:grid-cols-[minmax(0,1fr)_minmax(17.5rem,48%)]">
      <span className="min-w-0 grow basis-40 text-[15px]">{label}</span>
      <span className="min-w-0 grow basis-52 sm:not-in-[.energy-settings]:max-w-64">
        {children}
      </span>
    </label>
  );
}

export function Field({
  label,
  invalid,
  ...props
}: ComponentProps<"input"> & { label: string; invalid?: boolean }) {
  return (
    <Row label={label}>
      <Input
        aria-invalid={invalid}
        aria-describedby={invalid ? "energy-problem" : undefined}
        required
        {...props}
      />
    </Row>
  );
}

export function Select({
  label,
  value,
  options,
  disabled = [],
  name,
  invalid,
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string, string?][];
  disabled?: string[];
  name?: string;
  invalid?: boolean;
  onChange: (v: string) => void;
}) {
  const selected = options.find(([id]) => id === value);
  const reading = selected?.[2];
  return (
    <Row label={label}>
      <span className="relative block">
        <NativeSelect
          name={name}
          aria-invalid={invalid}
          aria-describedby={invalid ? "energy-problem" : undefined}
          // Keep native option text in the menu. The closed control aligns
          // the reading separately so a long name never pushes it out.
          className={
            reading
              ? "w-full [&>select]:indent-[100%] [&_option]:indent-0"
              : "w-full"
          }
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {options.map(([id, title, detail]) => (
            <NativeSelectOption key={id} value={id}>
              {detail ? title + " · " + detail : title}
            </NativeSelectOption>
          ))}
          {disabled.map((title) => (
            <NativeSelectOption key={title} value={title} disabled>
              {title}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {reading && (
          <span
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-9 left-2.5 flex items-center justify-between gap-2 text-sm"
          >
            <span className="truncate">{selected[1]}</span>
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {reading}
            </span>
          </span>
        )}
      </span>
    </Row>
  );
}
export const note = "m-0 px-2.5 py-2 text-sm text-muted-foreground";
