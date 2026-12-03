import type { AppGoBack, AppInfo } from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import { Button, Problem, useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { appsWords } from "./apps-words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { shellWords } from "./shell-words";

// Going back from an app's last update, at the end of its settings. It loses
// what the app has saved since, so it asks first, saying so; Cancel is
// focused. It's offered while the old copy and package are there, which only
// the home knows, and not while the app is off, paused or between versions.

/** "2 November" */
export const dayWords = (clock: HomeClock, at: string) =>
  clock.longDayText(new Date(at));

/**
 * What going back asks about: what's lost, what stays and how long it lasts,
 * in the clock's language.
 */
export function goingBackWords(clock: HomeClock, app: AppInfo, to: AppGoBack) {
  return appsWords[clock.language].goBack.text(
    dayWords(clock, to.since),
    to.version,
    app.version,
  );
}

export const canGoBack = (app: AppInfo) => {
  const stage = app.run?.update?.stage;
  if (stage === "updating" || stage === "goingBack") return false;
  return (
    app.state === "running" ||
    app.state === "waiting" ||
    app.state === "restarting" ||
    app.state === "failed" ||
    app.state === "stopped"
  );
};

const pathOf = (app: AppInfo) =>
  `/api/apps/${encodeURIComponent(app.id)}/go-back`;

/** What going back from its last update would return to, if anything. */
export function useGoBackTo(app: AppInfo) {
  const [to, setTo] = useState<AppGoBack | null>(null);
  const path = pathOf(app);
  // Asked again as its state or version changes, or an update of it ends.
  const stage = app.run?.update?.stage;
  useEffect(() => {
    let isCurrent = true;
    coreJson<{ to: AppGoBack | null }>(path)
      .then((next) => {
        if (isCurrent) setTo(next.to);
      })
      .catch(() => {
        if (isCurrent) setTo(null);
      });
    return () => {
      isCurrent = false;
    };
  }, [path, app.state, app.version, stage]);
  return to;
}

export function GoBack(props: { app: AppInfo; to: AppGoBack | null }) {
  const clock = useHomeClock();
  const { language, words: all } = useWords(appsWords);
  const words = all.goBack;
  const shell = useWords(shellWords).words;
  const { app, to } = props;
  const [isAsking, setIsAsking] = useState(false);
  const [problem, setProblem] = useState<{ version: string; reason: string }>();
  const path = pathOf(app);
  if (!to || !canGoBack(app)) return null;
  const goBack = () => {
    setIsAsking(false);
    setProblem(undefined);
    // What it says next arrives as it changes, as any app's does.
    coreJson(path, { method: "POST", json: { id: to.id } }).catch(
      (error: unknown) =>
        setProblem({
          version: to.version,
          reason: problemReason(language, error),
        }),
    );
  };
  return (
    <div lang={language} className="flex shrink-0 flex-col items-start gap-2">
      <Button variant="outline" onClick={() => setIsAsking(true)}>
        {words.to(to.version)}
      </Button>
      {problem && (
        <Problem title={words.didntGoBack(app.name, problem.version)}>
          {problem.reason}
        </Problem>
      )}
      <Dialog open={isAsking} onOpenChange={setIsAsking}>
        <DialogContent lang={language} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{words.question(app.name, to.version)}</DialogTitle>
            <DialogDescription>
              {goingBackWords(clock, app, to)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              autoFocus
              onClick={() => setIsAsking(false)}
            >
              {shell.cancel}
            </Button>
            <Button onClick={goBack}>{words.goBack}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
