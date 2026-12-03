import type { AvailableApp, Language } from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";

import { appsWords } from "./apps-words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { shellWords } from "./shell-words";

// Deleting a removed app's data at once, rather than once its 30 days are
// over, from its row under Add apps. Nothing brings it back, so it asks first,
// saying what goes and what adding it back then means; Cancel is focused, and
// focus goes back to the button once it closes. A deletion that fails part
// way may have deleted some already, so its words say so.

/** What deleting it takes, in a sentence or two. */
export function deletingWords(language: Language, app: AvailableApp) {
  const words = appsWords[language].deleteData;
  // A service's data goes only when no other app uses it, which this sheet
  // can't tell: a driver's network, as Zigbee2MQTT holds it, or Ollama's
  // models.
  const notices = [app.adds.devices ? words.devices : words.settings];
  if (
    app.adds.devices &&
    app.requests.some((request) => request.id === "services:zigbee2mqtt")
  ) {
    notices.push(words.network(app.name));
  }
  if (app.requests.some((request) => request.id === "services:ollama")) {
    notices.push(words.ollama);
  }
  return notices.join(" ");
}

export function DeleteAppData(props: {
  app: AvailableApp;
  /** It's gone, as the core answered. */
  onDeleted: () => void;
}) {
  const { app } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.deleteData;
  const shell = useWords(shellWords).words;
  const [isAsking, setIsAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string>();

  const remove = async () => {
    setPending(true);
    setProblem(undefined);
    try {
      await coreJson(`/api/apps/${encodeURIComponent(app.id)}/data/delete`, {
        method: "POST",
        json: {},
      });
      setIsAsking(false);
      props.onDeleted();
    } catch (error) {
      setIsAsking(false);
      const code = error instanceof CoreError ? error.code : null;
      if (code === "not_found") {
        props.onDeleted();
        return;
      }
      setProblem(
        code === "unavailable"
          ? words.cantNow
          : words.someGone(problemReason(language, error)),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div lang={language} className="flex flex-col items-start gap-2">
      <Dialog
        open={isAsking}
        onOpenChange={(open) => {
          if (open) {
            setProblem(undefined);
            setIsAsking(true);
          } else if (!pending) {
            setIsAsking(false);
          }
        }}
      >
        <DialogTrigger asChild>
          <Button variant="destructive" size="sm">
            {words.now(app.name)}
          </Button>
        </DialogTrigger>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{words.question(app.name)}</DialogTitle>
            <DialogDescription>
              {deletingWords(language, app)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              autoFocus
              disabled={pending}
              onClick={() => setIsAsking(false)}
            >
              {shell.cancel}
            </Button>
            <Button
              variant="destructive"
              disabled={pending}
              onClick={() => void remove()}
            >
              {pending ? words.deleting : words.delete}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {problem && (
        <Problem title={words.notAllDeleted(app.name)}>{problem}</Problem>
      )}
    </div>
  );
}
