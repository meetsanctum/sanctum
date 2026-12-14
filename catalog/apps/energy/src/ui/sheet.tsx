import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Problem,
  useWords,
} from "@meetsanctum/ui-sdk";
import { useState, type ReactNode } from "react";
import { energyWords } from "../words";

// A sheet over the overview for one part's setup. Adding takes two steps,
// with Cancel at the top and Back and the step's action at the foot; editing
// saves each change as it is made, so it has Done alone, and Stop tracking
// at the foot asks once before it removes the part.

export function Sheet(props: {
  title: string;
  step?: 1 | 2;
  close: () => void;
  /** Saving or loading: the sheet's buttons wait. */
  busy?: boolean;
  problem?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { words: w, language } = useWords(energyWords);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        lang={language}
        onInteractOutside={(event) => event.preventDefault()}
        className="flex max-h-[calc(100dvh-2rem)] w-[34rem] max-w-[calc(100%-1.5rem)] flex-col gap-5 overflow-y-auto p-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            {props.step && (
              <span className="text-[13px] text-muted-foreground">
                {props.step === 1 ? w.stepOne : w.stepTwo}
              </span>
            )}
            <DialogTitle className="m-0 text-xl leading-normal font-medium">
              {props.title}
            </DialogTitle>
          </div>
          <Button
            type="button"
            variant={props.step ? "outline" : "default"}
            disabled={props.busy}
            onClick={props.close}
          >
            {props.step ? w.cancel : w.done}
          </Button>
        </div>
        {props.children}
        {props.problem && (
          <div role="alert">
            <Problem title={w.notSaved}>{props.problem}</Problem>
          </div>
        )}
        {props.footer && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {props.footer}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Stop tracking, at an edit sheet's foot: asks once, then removes. */
export function StopTracking(props: {
  explain: string;
  busy?: boolean;
  stop: () => void;
}) {
  const { words: w } = useWords(energyWords);
  const [asking, ask] = useState(false);
  if (!asking)
    return (
      <Button
        type="button"
        variant="outline"
        disabled={props.busy}
        onClick={() => ask(true)}
      >
        {w.stop}
      </Button>
    );
  return (
    <div className="flex w-full flex-col gap-3" role="group">
      <p className="m-0 text-[15px] font-medium">{w.stopTitle}</p>
      <p className="m-0 text-sm text-muted-foreground">{props.explain}</p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={() => ask(false)}>
          {w.cancel}
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={props.busy}
          onClick={props.stop}
        >
          {w.stop}
        </Button>
      </div>
    </div>
  );
}

/** A question in a sheet, with what helps answer it under the control. */
export function Question(props: {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      {props.htmlFor ? (
        <label htmlFor={props.htmlFor} className="text-[15px] font-medium">
          {props.label}
        </label>
      ) : (
        <p className="m-0 text-[15px] font-medium">{props.label}</p>
      )}
      {props.children}
      {props.hint && (
        <p className="m-0 text-[13px] text-muted-foreground">{props.hint}</p>
      )}
    </div>
  );
}

/** − and + around a whole number, for amounts set by steps. */
export function Stepper(props: {
  label: string;
  value: number;
  step: number;
  min: number;
  max: number;
  shown: string;
  onChange: (value: number) => void;
}) {
  const { words: w } = useWords(energyWords);
  const set = (v: number) =>
    props.onChange(Math.min(props.max, Math.max(props.min, v)));
  return (
    <div
      className="flex items-center gap-1"
      role="group"
      aria-label={props.label}
    >
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        aria-label={w.decrease + " " + props.label}
        disabled={props.value <= props.min}
        onClick={() => set(props.value - props.step)}
      >
        −
      </Button>
      <output
        aria-live="polite"
        className="min-w-24 text-center text-[15px] tabular-nums"
      >
        {props.shown}
      </output>
      <Button
        type="button"
        variant="outline"
        size="icon-lg"
        aria-label={w.increase + " " + props.label}
        disabled={props.value >= props.max}
        onClick={() => set(props.value + props.step)}
      >
        +
      </Button>
    </div>
  );
}
