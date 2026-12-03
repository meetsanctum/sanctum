import type { Language } from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useRef, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { linkedDevicesWords } from "../linked-devices-words";
import { shellWords } from "../shell-words";
import { peopleWords } from "./people-words";

// An alert before something on a person's page that can't be taken back:
// it names what ends, focus starts on Cancel, and Return never presses the
// red button. A refusal shows in it, what didn't happen and why, with the
// red button to try again.

type ConfirmWords = {
  language: Language;
  people: typeof peopleWords.en;
  linked: typeof linkedDevicesWords.en;
};

export type Asking = {
  text: (words: ConfirmWords) => {
    title: string;
    description: string;
    confirm: string;
    failed: string;
  };
  // Where focus goes back to once it closes.
  trigger: HTMLButtonElement;
  // Does it; a throw keeps the alert open with what went wrong.
  run: () => Promise<void>;
  // Why, in the core's words made plain.
  problem: (error: unknown, words: ConfirmWords) => string;
};

export function Confirm(props: {
  asking: Asking | undefined;
  onClose: () => void;
}) {
  // What it said stays while it closes.
  const last = useRef<Asking>(undefined);
  if (props.asking) last.current = props.asking;
  const asking = last.current;
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<{ error: unknown }>();
  const { language, words: people } = useWords(peopleWords);
  const { words: linked } = useWords(linkedDevicesWords);
  const { words: shell } = useWords(shellWords);
  const [shown, setShown] = useState(props.asking);
  if (shown !== props.asking) {
    setShown(props.asking);
    setWorking(false);
    setFailure(undefined);
  }
  const words = { language, people, linked };
  const text = asking?.text(words);
  const problem = failure && asking?.problem(failure.error, words);

  const run = async () => {
    if (!asking || working) return;
    setWorking(true);
    setFailure(undefined);
    try {
      await asking.run();
      props.onClose();
    } catch (error) {
      setFailure({ error });
      setWorking(false);
    }
  };

  return (
    <Dialog
      open={!!props.asking}
      onOpenChange={(open) => {
        if (!open && !working) props.onClose();
      }}
    >
      <DialogContent
        lang={language}
        showCloseButton={false}
        className="max-h-[calc(100vh-2rem)] grid-rows-[minmax(0,1fr)_auto] supports-[height:100dvh]:max-h-[calc(100dvh-2rem)]"
        onCloseAutoFocus={(event) => {
          if (!asking?.trigger.isConnected) return;
          event.preventDefault();
          asking.trigger.focus();
        }}
      >
        <div className="flex min-h-0 flex-col gap-6 overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{text?.title}</DialogTitle>
            <DialogDescription>{text?.description}</DialogDescription>
          </DialogHeader>
          {problem && text && <Problem title={text.failed}>{problem}</Problem>}
        </div>
        <DialogFooter>
          <Button
            variant="outline"
            autoFocus
            disabled={working}
            onClick={props.onClose}
          >
            {shell.cancel}
          </Button>
          <Button
            variant="destructive"
            disabled={working}
            onClick={() => void run()}
          >
            {text?.confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
