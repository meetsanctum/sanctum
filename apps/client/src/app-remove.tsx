import type { AppInfo, AppRemoval, Language } from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useState } from "react";
import { list } from "@meetsanctum/app-sdk/words";

import { appsWords } from "./apps-words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError, coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { shellWords } from "./shell-words";

// Removing an app, at the end of its settings, after Turn off. It takes the
// app and all it brings from every screen in the home, so it asks first,
// once the core has said what goes: a driver's devices, the automations that
// use it, which turn off, and its widgets and room sections. Cancel is
// focused. Its own data is kept for 30 days, so adding it back meanwhile
// brings back what it had. System apps have no Remove.

/** What goes with it, in a sentence or two, for its dialog. */
export function removalWords(
  language: Language,
  app: AppInfo,
  removal: AppRemoval,
) {
  const words = appsWords[language].remove;
  const lines: string[] = [];
  if (removal.devices > 0) lines.push(words.devices(removal.devices));
  if (removal.widgets > 0) lines.push(words.widgets(removal.widgets));
  if (removal.roomSections > 0) lines.push(words.roomSections);
  const names = removal.workflows.map((workflow) => workflow.name);
  const automations =
    names.length === 0
      ? null
      : {
          title: words.automations(names.length),
          line: words.automationsOff(
            list(language, names),
            names.length,
            app.name,
          ),
        };
  const back = removal.devices > 0 ? words.backWithDevices : words.back;
  return { lines, automations, back };
}

export function RemoveApp(props: {
  app: AppInfo;
  /** It's gone, as the core answered. */
  onRemoved: () => void;
}) {
  const { app } = props;
  const { language, words: all } = useWords(appsWords);
  const words = all.remove;
  const shell = useWords(shellWords).words;
  const [removal, setRemoval] = useState<AppRemoval>();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<{
    operation: "preview" | "remove";
    error: unknown;
  }>();
  const path = `/api/apps/${encodeURIComponent(app.id)}`;

  const ask = () => {
    setProblem(undefined);
    coreJson<AppRemoval>(`${path}/removal`).then(setRemoval, (error: unknown) =>
      setProblem({ operation: "preview", error }),
    );
  };
  const remove = async () => {
    setPending(true);
    setProblem(undefined);
    try {
      await coreJson(`${path}/remove`, { method: "POST", json: {} });
      setRemoval(undefined);
      props.onRemoved();
    } catch (error) {
      setRemoval(undefined);
      setProblem({ operation: "remove", error });
    } finally {
      setPending(false);
    }
  };

  const goes = removal && removalWords(language, app, removal);
  return (
    <div lang={language} className="flex shrink-0 flex-col items-start gap-2">
      <Button variant="destructive" onClick={ask}>
        {words.app(app.name)}
      </Button>
      {problem && (
        <Problem
          title={
            problem.operation === "preview"
              ? words.couldntCheck(app.name)
              : words.notRemoved(app.name)
          }
        >
          {problem.operation === "remove" &&
          problem.error instanceof CoreError &&
          problem.error.code === "conflict"
            ? words.changingVersion
            : problemReason(language, problem.error)}
        </Problem>
      )}
      <Dialog
        open={removal !== undefined}
        onOpenChange={(open) => {
          if (!open && !pending) setRemoval(undefined);
        }}
      >
        {goes && (
          <DialogContent
            showCloseButton={false}
            className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
            lang={language}
          >
            <DialogHeader>
              <DialogTitle>{words.question(app.name)}</DialogTitle>
              <DialogDescription asChild>
                <div className="flex flex-col gap-3">
                  {goes.lines.length > 0 && (
                    <p className="m-0 text-foreground">
                      {goes.lines.join(" ")}
                    </p>
                  )}
                  {goes.automations && (
                    <p className="m-0 rounded-md bg-muted px-3 py-2.5 text-foreground">
                      <span className="font-medium">
                        {goes.automations.title}
                      </span>{" "}
                      {goes.automations.line}
                    </p>
                  )}
                  <p className="m-0">{goes.back}</p>
                </div>
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                variant="outline"
                autoFocus
                disabled={pending}
                onClick={() => setRemoval(undefined)}
              >
                {shell.cancel}
              </Button>
              <Button
                variant="destructive"
                disabled={pending}
                onClick={() => void remove()}
              >
                {pending ? words.removing : words.remove}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
