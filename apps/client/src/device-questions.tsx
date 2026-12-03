import type { DeviceQuestion } from "@meetsanctum/app-sdk";
import {
  FieldProblem,
  Input,
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
  useWords,
} from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import type { ReactNode } from "react";

import { repairWords } from "./repair-words";

// A question a device's driver asks, as adding or repairing it does: its
// label, its field, and under it where to find the answer or, once the
// driver refused what was typed, why, in the words the question declares.
// A secret's field hides what's typed, and nothing in it is corrected or
// filled in for someone. A code a device shows is typed into a box per digit,
// on a number pad, like the codes Sanctum shows itself, and where it lasts
// only a while, the time remaining follows its help, until the time is up
// and the boxes empty.

/** The words a refusal says, under the question it's about. */
export type Refused = { question: string; refusal: string };

export function refusalWords(
  asks: readonly DeviceQuestion[],
  refused: Refused,
) {
  return asks.find((question) => question.id === refused.question)?.refusals[
    refused.refusal
  ];
}

export function QuestionField(props: {
  id: string;
  question: DeviceQuestion;
  value: string;
  refused?: Refused;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  // Beside the field, such as the button that sends the answers.
  beside?: ReactNode;
  // The field shares a narrow card with what is beside it, rather than
  // taking a line of its own.
  narrow?: boolean;
  disabled?: boolean;
  // The seconds a question that lasts has left, or that its time is up.
  remaining?: number | "up";
}) {
  const { id, question, refused, remaining } = props;
  const { language, words } = useWords(repairWords);
  const why =
    refused?.question === question.id
      ? question.refusals[refused.refusal]
      : undefined;
  const isCode = question.kind === "code";
  const codeLength = isCode ? question.length : null;
  const isUp = remaining === "up";
  const value = isUp ? "" : props.value;
  const help = isUp ? words.timeUp : why ? null : question.help;
  const showHelp = help || typeof remaining === "number";
  const refusalId = `${id}-refused`;
  const helpId = `${id}-help`;
  const describedBy = [why ? refusalId : null, showHelp ? helpId : null]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <div
          className={cn(
            // Grows far faster than what is beside it, so that takes only
            // its own width while they share a row.
            props.narrow
              ? "flex min-w-0 grow-1000 basis-0 flex-col gap-2"
              : "flex min-w-0 flex-[1_1_220px] flex-col gap-2",
            !!codeLength &&
              "[--code-gap:--spacing(2)] max-sm:[--code-gap:--spacing(1)]",
          )}
          // Keep one readable row if it fits beside Add. Otherwise Add
          // wraps, and the digits use as many rows as the card needs.
          // A text field keeps room for a few characters the same way.
          style={
            props.narrow && props.beside
              ? {
                  minWidth: codeLength
                    ? `min(100%, calc(${codeLength * 5} * var(--spacing) + ${codeLength - 1} * var(--code-gap)))`
                    : "min(100%, 8rem)",
                }
              : undefined
          }
        >
          <label htmlFor={id} className="text-sm font-medium">
            {question.label}
          </label>
          {codeLength ? (
            <InputOTP
              id={id}
              maxLength={codeLength}
              value={value}
              inputMode="numeric"
              // Not one-time-code: a phone would offer codes from its messages.
              autoComplete="off"
              filter={(typed) => typed.replace(/[^0-9]/g, "")}
              disabled={props.disabled || isUp}
              autoFocus={props.autoFocus}
              aria-invalid={why ? true : undefined}
              aria-describedby={describedBy || undefined}
              containerClassName="justify-start"
              onChange={props.onChange}
            >
              <InputOTPGroup className="flex-wrap justify-start gap-(--code-gap) max-sm:gap-(--code-gap)">
                {Array.from({ length: codeLength }, (_, index) => (
                  <InputOTPSlot
                    key={index}
                    index={index}
                    className="min-w-5 basis-5"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          ) : (
            <Input
              id={id}
              type={question.kind === "secret" ? "password" : "text"}
              value={value}
              placeholder={question.placeholder ?? undefined}
              // Not one-time-code: a phone would offer codes from its messages.
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              inputMode={isCode ? "numeric" : undefined}
              maxLength={isCode ? (question.length ?? undefined) : undefined}
              className={isCode ? "tabular-nums" : undefined}
              disabled={props.disabled || isUp}
              autoFocus={props.autoFocus}
              aria-invalid={why ? true : undefined}
              aria-describedby={describedBy || undefined}
              onChange={(event) => props.onChange(event.target.value)}
            />
          )}
        </div>
        {props.beside}
      </div>
      {why && <FieldProblem id={refusalId}>{why}</FieldProblem>}
      {showHelp && (
        <p
          id={helpId}
          // The driver's help is in its own words; only "time is up" is ours.
          lang={isUp ? language : undefined}
          className="m-0 text-sm text-muted-foreground"
        >
          {help}
          {typeof remaining === "number" && (
            <>
              {help && " "}
              <span
                lang={language}
                className={
                  remaining <= 10
                    ? "whitespace-nowrap text-(--sun-text) tabular-nums"
                    : "whitespace-nowrap tabular-nums"
                }
              >
                {words.remaining(remaining)}
              </span>
            </>
          )}
        </p>
      )}
    </div>
  );
}
