import {
  Button,
  icons,
  type LucideIcon,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@meetsanctum/ui-sdk";
import type { ComponentProps, ReactNode } from "react";

export function Row({
  label,
  children,
}: {
  label: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="flex min-h-12 flex-wrap items-center justify-between gap-x-5 gap-y-1 px-2.5 py-2 sm:in-[#energy-edit]:grid sm:in-[#energy-edit]:grid-cols-[minmax(0,1fr)_minmax(10rem,13.5rem)_var(--edit-width)] sm:in-[#energy-edit]:gap-x-3">
      <span className="min-w-0 grow basis-40 text-[15px]">{label}</span>
      <span className="min-w-0 grow basis-52 sm:max-w-64">{children}</span>
    </label>
  );
}

export function Field({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <Row label={label}>
      <Input required {...props} />
    </Row>
  );
}

export function Select({
  label,
  value,
  options,
  disabled = [],
  onChange,
}: {
  label: string;
  value: string;
  options: [string, string][];
  disabled?: string[];
  onChange: (v: string) => void;
}) {
  return (
    <Row label={label}>
      <NativeSelect
        className="w-full"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([id, title]) => (
          <NativeSelectOption key={id} value={id}>
            {title}
          </NativeSelectOption>
        ))}
        {disabled.map((title) => (
          <NativeSelectOption key={title} value={title} disabled>
            {title}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </Row>
  );
}
export const note = "m-0 px-2.5 py-2 text-sm text-muted-foreground";

export function Equipment({
  label,
  hint,
  icon: Icon,
  value,
  options,
  disabled = [],
  onChange,
  edit,
}: {
  label: string;
  hint?: string;
  icon: LucideIcon;
  value: string;
  options: [string, string][];
  disabled?: string[];
  onChange: (v: string) => void;
  edit?: { label: string; toggle: () => void; expanded: boolean };
}) {
  return (
    <div className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-2.5 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,13.5rem)_var(--edit-width)]">
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex size-8 shrink-0 items-center justify-center">
          <Icon aria-hidden className="size-5" />
        </span>
        <span className="min-w-0 wrap-anywhere text-[15px]">
          {label}
          {hint && (
            <span className="block text-[13px] text-muted-foreground">
              {hint}
            </span>
          )}
        </span>
      </span>
      <NativeSelect
        className="col-span-2 row-start-2 w-full sm:col-span-1 sm:col-start-2 sm:row-start-1"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map(([id, title]) => (
          <NativeSelectOption key={id} value={id}>
            {title}
          </NativeSelectOption>
        ))}
        {disabled.map((title) => (
          <NativeSelectOption key={title} value={title} disabled>
            {title}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      {edit && value && (
        <Button
          type="button"
          className="justify-self-end"
          variant="outline"
          size="sm"
          aria-label={edit.label + " " + label}
          aria-expanded={edit.expanded}
          onClick={edit.toggle}
        >
          {!edit.expanded && <icons.Pencil aria-hidden />} {edit.label}
        </Button>
      )}
    </div>
  );
}
