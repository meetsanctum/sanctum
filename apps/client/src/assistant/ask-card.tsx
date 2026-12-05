import type {
  Language,
  RequestAsk,
  RequestAskOption,
} from "@meetsanctum/app-sdk";
import { list } from "@meetsanctum/app-sdk/words";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { Check } from "lucide-react";
import { useId, useState } from "react";

import { actionsWords } from "./actions-words";

// The card the Assistant asks back with: its question, a line of why where
// it gives one, and up to five answers as rows of at least 44 px, each with
// a line where its name alone doesn't tell it apart. For one answer, a
// press sends it; for several, rows tick and Done, the card's one primary
// action, sends those ticked. Answered, by the card or in the field, the
// pick is ticked, the rest fade and nothing is left to press.

const choiceText = ({ label, detail }: RequestAskOption) =>
  detail ? `${label} (${detail})` : label;

/** Match whole choices and lists, including labels that contain list separators. */
export function picked(
  ask: RequestAsk,
  answer: string,
  language: Language = "en",
): Set<number> {
  const normalized = (text: string) => text.trim().toLocaleLowerCase(language);
  const said = normalized(answer);
  const matches: number[][] = [];
  // At most five choices: try each complete list so a longer label cannot
  // select a shorter one inside it.
  for (let mask = 1; mask < 2 ** ask.options.length; mask++) {
    const indexes = ask.options.flatMap((_, index) =>
      mask & (1 << index) ? [index] : [],
    );
    if (!ask.several && indexes.length !== 1) continue;
    const options = indexes.map((index) => ask.options[index]!);
    const full = list(language, options.map(choiceText));
    // A typed label alone identifies a choice only when no other has it.
    const unique = options.every(
      (option) =>
        ask.options.filter(
          (each) => normalized(each.label) === normalized(option.label),
        ).length === 1,
    );
    if (
      said === normalized(full) ||
      (unique &&
        said ===
          normalized(
            list(
              language,
              options.map(({ label }) => label),
            ),
          ))
    ) {
      matches.push(indexes);
    }
  }
  return new Set(matches.length === 1 ? matches[0] : []);
}

export function AskCard(props: {
  ask: RequestAsk;
  language: Language;
  /** What was asked next in the conversation, once something was. */
  answered?: string;
  onAnswer: (answer: string) => void;
}) {
  const { words } = useWords(actionsWords);
  const { ask } = props;
  const question = useId();
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [submitted, setSubmitted] = useState<{
    text: string;
    indexes: ReadonlySet<number>;
  }>();
  const answered =
    props.answered === undefined
      ? undefined
      : props.answered === submitted?.text
        ? submitted.indexes
        : picked(ask, props.answered, props.language);
  const send = (indexes: Iterable<number>) => {
    const chosen = [...indexes].sort((a, b) => a - b);
    const text = list(
      props.language,
      chosen.map((index) => choiceText(ask.options[index]!)),
    );
    setSubmitted({ text, indexes: new Set(chosen) });
    props.onAnswer(text);
  };
  return (
    <div
      role="group"
      aria-labelledby={question}
      className="flex w-full max-w-110 flex-col gap-1 rounded-lg bg-foreground/8 px-1.5 pt-3.5 pb-1.5"
    >
      <div className="flex flex-col gap-0.5 px-2.5 pb-1.5">
        <p id={question} className="m-0 text-[15px] leading-[22px] font-medium">
          {ask.question}
        </p>
        {ask.detail && (
          <p className="m-0 text-[13px] leading-[18px] text-(--silver)">
            {ask.detail}
          </p>
        )}
      </div>
      {ask.options.map((option, index) => {
        const content = (
          <span className="min-w-0 flex-1">
            <span className="block">{option.label}</span>
            {option.detail && (
              <span className="block text-[13px] leading-[18px] font-normal text-(--silver)">
                {option.detail}
              </span>
            )}
          </span>
        );
        if (answered) {
          const isPicked = answered.has(index);
          return (
            <div
              key={index}
              className={`flex min-h-11 items-center gap-3 rounded-sm bg-foreground/6 px-3 py-2.5 text-[15px] leading-[22px] font-medium ${isPicked ? "" : "opacity-50"}`}
            >
              {content}
              {isPicked && <Check aria-hidden="true" className="size-4.5" />}
            </div>
          );
        }
        if (!ask.several) {
          return (
            <Button
              key={index}
              variant="option"
              size="answer"
              onClick={() => send([index])}
            >
              {content}
            </Button>
          );
        }
        const isTicked = ticked.has(index);
        return (
          <Button
            key={index}
            variant="option"
            size="answer"
            role="checkbox"
            aria-checked={isTicked}
            onClick={() =>
              setTicked((before) => {
                const after = new Set(before);
                if (!after.delete(index)) after.add(index);
                return after;
              })
            }
          >
            <span
              aria-hidden="true"
              className={`flex size-4.5 shrink-0 items-center justify-center rounded-[calc(var(--radius)/3)] ${isTicked ? "bg-primary text-primary-foreground" : "border-[1.5px] border-foreground/50"}`}
            >
              {isTicked && <Check className="size-3.5" strokeWidth={3} />}
            </span>
            {content}
          </Button>
        );
      })}
      {ask.several && !answered && (
        <div className="flex justify-end pt-1">
          <Button disabled={ticked.size === 0} onClick={() => send(ticked)}>
            {words.answer}
          </Button>
        </div>
      )}
    </div>
  );
}
