import type { Language, RequestAsk } from "@meetsanctum/app-sdk";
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

/** The answers an answer names: one's label, or several's in a list. */
export function picked(ask: RequestAsk, answer: string): Set<number> {
  const said = answer.trim().toLocaleLowerCase();
  const found = new Set<number>();
  ask.options.forEach((option, index) => {
    const label = option.label.toLocaleLowerCase();
    if (ask.several ? said.includes(label) : said === label) found.add(index);
  });
  return found;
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
  const answered =
    props.answered === undefined ? undefined : picked(ask, props.answered);
  const send = (indexes: Iterable<number>) =>
    props.onAnswer(
      list(
        props.language,
        [...indexes]
          .sort((a, b) => a - b)
          .map((index) => ask.options[index]!.label),
      ),
    );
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
              className={`flex size-4.5 shrink-0 items-center justify-center rounded-[5px] ${isTicked ? "bg-primary text-primary-foreground" : "border-[1.5px] border-foreground/50"}`}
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
