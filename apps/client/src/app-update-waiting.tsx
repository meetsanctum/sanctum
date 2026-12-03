import {
  permissionWords,
  type AppInfo,
  type AppWaitingUpdate,
  type Language,
} from "@meetsanctum/app-sdk";
import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { CircleAlert, Info } from "lucide-react";
import { useState } from "react";
import { list } from "@meetsanctum/app-sdk/words";

import { Asks } from "./add-app-sheet";
import { NoticeCard } from "./app-state";
import { appStateWords } from "./app-state-words";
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
import { updatesWords } from "./updates-words";

// A newer version of an app that needs a permission the household hasn't
// granted waits for someone to allow it, the app on the version it has. Its
// settings say so with Review, and so does Needs attention, plainly, since
// nothing is broken. Review shows only what's new: Update grants it and starts
// the update, and Not now changes nothing and isn't remembered. When the
// version the app ran can't run on this Sanctum, the app is on the new one,
// stopped until someone allows it, which is a problem, in red. One that needs
// more memory than is left waits for room instead, with nothing to allow: it
// says how much, and starts by itself once there's room.

/** Whether it waits for room, rather than for someone to allow it. */
export const waitsForRoom = (waiting: AppWaitingUpdate) =>
  waiting.needs.length === 0 && waiting.moreMemoryMb !== undefined;

/** Whether it's stopped on the version that waits, rather than running the one before. */
export const isStoppedFor = (app: AppInfo, waiting: AppWaitingUpdate) =>
  app.build === waiting.build;

// "see your lights and control your switches"
function needsList(language: Language, waiting: AppWaitingUpdate) {
  const words = appStateWords[language];
  return list(
    language,
    waiting.needs.map((request) =>
      words.needed(permissionWords(language, request.id).title),
    ),
  );
}

/** What its notice says, and Needs attention's line. */
export function waitingNoticeWords(
  language: Language,
  app: AppInfo,
  waiting: AppWaitingUpdate,
) {
  const words = appStateWords[language];
  if (waitsForRoom(waiting)) {
    return {
      title: words.versionWaits(app.name, waiting.version),
      line: words.needsMemory(waiting.moreMemoryMb!),
    };
  }
  const needs = needsList(language, waiting);
  if (isStoppedFor(app, waiting)) {
    return {
      title: words.cantRun(app.name),
      // Allowing it doesn't turn on one someone turned off.
      line:
        app.state === "off"
          ? words.allowSoItRuns(waiting.version, needs)
          : words.allowToStart(waiting.version, needs),
    };
  }
  return {
    title: words.versionWaits(app.name, waiting.version),
    line: words.staysUntilAllowed(needs, app.name, app.version),
  };
}

/** Needs attention's line for one that waits. */
export function waitingAttentionText(
  language: Language,
  app: AppInfo,
  waiting: AppWaitingUpdate,
) {
  const words = appStateWords[language];
  if (waitsForRoom(waiting)) {
    return words.waitsForMemory(waiting.version, waiting.moreMemoryMb!);
  }
  return isStoppedFor(app, waiting)
    ? words.cantRunAllow(waiting.version)
    : words.waitsFor(waiting.version, needsList(language, waiting));
}

/** Review, and the sheet it opens: what the version that waits newly needs. */
export function ReviewUpdate(props: {
  app: AppInfo;
  waiting: AppWaitingUpdate;
  size?: "sm";
  variant?: "default" | "outline";
}) {
  const { app, waiting } = props;
  const { language, words } = useWords(appStateWords);
  const [isAsking, setIsAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const stopped = isStoppedFor(app, waiting);
  const count = waiting.needs.length;

  const allow = async () => {
    setPending(true);
    setProblem(undefined);
    try {
      // What it says next arrives as it changes, as any app's does.
      await coreJson(`/api/apps/${encodeURIComponent(app.id)}/update/allow`, {
        method: "POST",
        json: { id: waiting.id },
      });
      setIsAsking(false);
    } catch (error) {
      setProblem(
        error instanceof CoreError && error.code === "conflict"
          ? words.changedMeanwhile
          : problemReason(language, error),
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={isAsking}
      onOpenChange={(open) => {
        if (pending) return;
        setProblem(undefined);
        setIsAsking(open);
      }}
    >
      <DialogTrigger asChild>
        <Button
          lang={language}
          variant={props.variant ?? "default"}
          {...(props.size ? { size: props.size } : {})}
        >
          {words.review}
        </Button>
      </DialogTrigger>
      {/* A long list scrolls within the screen, Update with it. */}
      <DialogContent
        lang={language}
        showCloseButton={false}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {stopped
              ? words.startVersion(app.name, waiting.version)
              : words.updateTo(app.name, waiting.version)}
          </DialogTitle>
          <DialogDescription>
            {stopped ? words.needsToWork(count) : words.alsoNeedsToWork(count)}
          </DialogDescription>
        </DialogHeader>
        <Asks requests={waiting.needs} />
        <p className="m-0 text-sm text-muted-foreground">
          {stopped
            ? words.pausesLater(count, app.name)
            : words.staysAndPausesLater(count, app.name)}
        </p>
        {problem && (
          <Problem title={words.notAllowed(app.name)}>{problem}</Problem>
        )}
        <DialogFooter>
          <Button
            variant="outline"
            autoFocus
            disabled={pending}
            onClick={() => setIsAsking(false)}
          >
            {words.notNow}
          </Button>
          <Button disabled={pending} onClick={() => void allow()}>
            {stopped ? words.allow : updatesWords[language].update}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** In its settings: the version that waits, with Review. */
export function UpdateWaiting(props: { app: AppInfo }) {
  const { app } = props;
  const { language } = useWords(appStateWords);
  const waiting = app.waiting;
  if (!waiting) return null;
  const { title, line } = waitingNoticeWords(language, app, waiting);
  return (
    <NoticeCard
      lang={language}
      Icon={isStoppedFor(app, waiting) ? CircleAlert : Info}
      isWrong={isStoppedFor(app, waiting)}
      title={title}
      line={line}
      action={
        waitsForRoom(waiting) ? undefined : (
          <ReviewUpdate app={app} waiting={waiting} />
        )
      }
    />
  );
}
