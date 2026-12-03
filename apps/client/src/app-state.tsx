import {
  permissionWords,
  type AppInfo,
  type AppRunUpdate,
  type Language,
  type PermissionInfo,
} from "@meetsanctum/app-sdk";
import { Button, useReducedMotion, useWords } from "@meetsanctum/ui-sdk";
import {
  Hourglass,
  Info,
  Power,
  RotateCw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { appStateWords } from "./app-state-words";
import { coreJson } from "./core-fetch";
import { shellWords } from "./shell-words";

// An app that isn't running, said the same everywhere it shows: paused while
// a permission it needs is off; stopped until Sanctum restarts when it
// didn't stop cleanly; or, for one in its own container, on its way back or
// given up on. The core refuses its calls meanwhile, so its pages, tiles and
// cards stay in view, dimmed, and can't be pressed, and each says why rather
// than fail without a reason. Going down doesn't show for its first 30 s,
// since most restarts end sooner and the core makes calls wait for them; its
// settings say so at once, since that's where people go to look.

type AppStateWords = (typeof appStateWords)[Language];

/**
 * Whether Home and its pages go on as they were: it runs, it went down moments
 * ago, or it's on its way up for the first time.
 */
export function looksRunning(app: AppInfo) {
  switch (app.state) {
    case "running":
      return true;
    case "starting":
      return (
        app.run?.quiet === true ||
        (app.run?.isFirstStart === true &&
          app.run.update?.stage !== "updating" &&
          app.run.update?.stage !== "goingBack")
      );
    case "waiting":
    case "restarting":
      return app.run?.quiet === true;
    default:
      return false;
  }
}

/** Whether someone has to do something for it to run again. */
export const isGivenUp = (app: AppInfo) =>
  app.state === "failed" || app.state === "stopped";

/**
 * What stopped it last, as a sentence of its own ("It ran out of memory") or
 * inline, after a colon or "The last time," ("it ran out of memory").
 */
export const whyItStopped = (
  language: Language,
  app: AppInfo,
  form: "standalone" | "inline",
) =>
  appStateWords[language][form === "inline" ? "failuresInline" : "failures"][
    app.run?.lastFailure ?? "crashed"
  ];

export function isRebuild(
  update: Extract<AppRunUpdate, { stage: "updating" }>,
) {
  return update.from !== undefined && update.from === update.to;
}

export function isWaitingForUpdateTurn(app: AppInfo) {
  const update = app.run?.update;
  return (
    app.state === "waiting" &&
    update?.stage === "updating" &&
    (update.queued === true ||
      (update.from === undefined &&
        // What the core says while it waits, in its own words.
        /^Waiting for its turn/.test(app.run?.waitingFor ?? "")))
  );
}

/** "Waiting for Zigbee2MQTT", as it says, or for Sanctum itself. */
export const waitingWords = (language: Language, app: AppInfo) =>
  app.run?.waitingFor ?? appStateWords[language].waitingForProduct;

/**
 * "Weather is waiting for the internet": what it waits for as its title,
 * where that reads as a sentence, else the fallback given or its name and
 * what it says.
 */
export function waitingTitle(
  language: Language,
  app: AppInfo,
  fallback?: string,
) {
  const words = appStateWords[language].notice;
  const waiting = app.run?.waitingFor;
  if (waiting === undefined) return words.waitingForProduct(app.name);
  return (
    words.waiting(app.name, waiting) ?? fallback ?? `${app.name}: ${waiting}`
  );
}

export const startingTitle = (language: Language, app: AppInfo) =>
  appStateWords[language].notice[
    app.state === "restarting" || app.run?.lastFailure
      ? "restarting"
      : "starting"
  ](app.name);

/** "Version 0.4.0 didn't start, so it's back on 0.3.0." */
export function wentBackWords(
  language: Language,
  app: AppInfo,
  update: Extract<AppRunUpdate, { stage: "wentBack" }>,
) {
  const words = appStateWords[language];
  if (update.chosen) return words.wentBack(app.version, update.from);
  return (update.triesAgain ? words.wasntReady : words.didntStart)(
    update.from,
    app.version,
  );
}

/** The first permission the app needs that is off, which pauses it. */
export function pausedFor(app: AppInfo): PermissionInfo | undefined {
  return app.requests.find(
    (request) => request.needed && !app.permissions.includes(request.id),
  );
}

/** What the app's tiles and cards say while it isn't running; nothing while it runs. */
export function stateShort(language: Language, app: AppInfo) {
  if (looksRunning(app)) return null;
  const { briefs } = appStateWords[language];
  if (app.state === "off") return briefs.off;
  return app.state === "paused" ? briefs.paused : briefs.notRunning;
}

/** Whether what it adds to the home shows: not while someone has turned it off. */
export const isShown = (app: AppInfo) => app.state !== "off";

// What it adds to the home, as turning it off changes it, joined with "and":
// what goes, or what is gone once it's off. A driver's devices come from what
// the caller knows of them; the rest is the app's own to say.
function whatItAdds(
  words: AppStateWords,
  app: AppInfo,
  deviceCount: number,
  is: "goes" | "gone",
) {
  const { widgets, roomSections } = app.provides;
  type Clauses = AppStateWords["goesAfter"];
  const parts: ((clauses: Clauses) => string)[] = [
    ...(widgets.length > 0
      ? [(clauses: Clauses) => clauses.cards(widgets.length)]
      : []),
    ...roomSections.map(
      ({ title, kind }) =>
        (clauses: Clauses) =>
          clauses.section(words.section(title, kind)),
    ),
    ...(deviceCount > 0
      ? [(clauses: Clauses) => clauses.devices(deviceCount)]
      : []),
  ];
  return parts.reduce<string | undefined>(
    (said, part) =>
      said === undefined
        ? part(words[is])
        : words.and(
            said,
            part(words[is === "goes" ? "goesAfter" : "goneAfter"]),
          ),
    undefined,
  );
}

/** What turning it off asks about: what goes, naming it, and that its data stays. */
export function turningOffWords(
  language: Language,
  app: AppInfo,
  deviceCount: number,
) {
  const words = appStateWords[language];
  return words.turningOff(
    whatItAdds(words, app, deviceCount, "goes") ?? words.goes.nothing,
  );
}

/** What its notice says once it's off. */
function offWords(words: AppStateWords, app: AppInfo, deviceCount: number) {
  const gone =
    whatItAdds(words, app, deviceCount, "gone") ?? words.gone.nothing;
  // Only a container of its own gives its memory back.
  return app.run ? words.isOffWithoutMemory(gone) : words.isOff(gone);
}

/** "Needs “Control your lights”", for a paused app. */
export function needsWords(language: Language, app: AppInfo) {
  const words = appStateWords[language];
  const paused = pausedFor(app);
  return paused
    ? words.needs(permissionWords(language, paused.id).title)
    : words.needsOff;
}

/** Turns an app back on, which needs no asking: it only brings things back. */
export function TurnOnButton(props: { app: AppInfo }) {
  const { language, words } = useWords(appStateWords);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const turnOn = () => {
    setState("busy");
    coreJson<AppInfo>(`/api/apps/${encodeURIComponent(props.app.id)}/off`, {
      method: "POST",
      json: { off: false },
    }).then(
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  return (
    <Button
      lang={language}
      disabled={state === "busy"}
      aria-label={
        state === "failed"
          ? words.turnOnAgain(props.app.name)
          : words.turnOnApp(props.app.name)
      }
      onClick={turnOn}
    >
      {state === "failed" ? shellWords[language].tryAgain : words.turnOn}
    </Button>
  );
}

/** Starts again an app its supervisor gave up on, saying so if it can't. */
export function RestartButton(props: {
  app: AppInfo;
  variant?: "default" | "outline";
  size?: "sm";
}) {
  const { language, words } = useWords(appStateWords);
  const [state, setState] = useState<"idle" | "busy" | "failed">("idle");
  const restart = () => {
    setState("busy");
    coreJson<AppInfo>(`/api/apps/${encodeURIComponent(props.app.id)}/restart`, {
      method: "POST",
      json: {},
    }).then(
      // What it says next arrives as it changes, as any app's does.
      () => setState("idle"),
      () => setState("failed"),
    );
  };
  return (
    <Button
      lang={language}
      variant={props.variant ?? "default"}
      size={props.size}
      disabled={state === "busy"}
      aria-label={
        state === "failed"
          ? words.restartAgain(props.app.name)
          : words.restartApp(props.app.name)
      }
      onClick={restart}
    >
      {state === "failed" ? shellWords[language].tryAgain : words.restart}
    </Button>
  );
}

// What its notice says, and whether it's something wrong. Nothing for an app
// that's running, or still on its way up for the first time.
function noticeOf(
  language: Language,
  app: AppInfo,
  permissionsAre: "below" | "settings",
  deviceCount: number,
) {
  const all = appStateWords[language];
  const words = all.notice;
  const { name } = app;
  const update = app.run?.update;
  const canShowProgress =
    app.state === "starting" ||
    app.state === "waiting" ||
    app.state === "restarting";
  if (update?.stage === "updating" && canShowProgress) {
    // A new build of the version it runs restarts rather than updates.
    const restarts = isRebuild(update);
    const back =
      deviceCount > 0 ? words.devicesBack(name) : words.startsOnceDone;
    if (isWaitingForUpdateTurn(app)) {
      return {
        Icon: Hourglass,
        title: restarts
          ? words.restartWaits(name)
          : words.updateWaits(name, update.to),
        line: back,
      };
    }
    return {
      Icon: RotateCw,
      title: restarts
        ? words.restartsAfterUpdate(name)
        : words.updatingTo(name, update.to),
      line: back,
    };
  }
  // Someone just asked, and it hasn't stopped yet.
  if (
    update?.stage === "goingBack" &&
    (canShowProgress || app.state === "running")
  ) {
    return {
      Icon: RotateCw,
      title: words.goingBackTo(name, update.to),
      line: words.startsOnceDataIsBack,
    };
  }
  if (update?.stage === "wentBack" && app.state === "running") {
    return {
      Icon: Info,
      title: wentBackWords(language, app, update),
      line: update.chosen
        ? words.staysOn(app.version)
        : update.triesAgain
          ? words.triesAgain
          : words.notTriedAgain,
    };
  }
  switch (app.state) {
    case "off":
      return {
        Icon: Power,
        title: words.off(name),
        line: offWords(all, app, deviceCount),
      };
    case "stopped":
      return {
        Icon: TriangleAlert,
        title: words.notRunning(name),
        line: words.notStoppedCleanly,
      };
    case "failed":
      return {
        Icon: TriangleAlert,
        title: words.notRunning(name),
        line: words.givenUp(whyItStopped(language, app, "inline")),
      };
    case "paused": {
      const paused = pausedFor(app);
      const below = permissionsAre === "below";
      const permission = paused && permissionWords(language, paused.id).title;
      return {
        Icon: Info,
        title: words.paused(name),
        line: permission
          ? below
            ? words.needsBelow(permission)
            : words.needsInSettings(permission)
          : below
            ? words.needsOffBelow
            : words.needsOffInSettings,
      };
    }
    case "waiting":
      return {
        Icon: Hourglass,
        title: waitingTitle(language, app),
        line: words.startsOnceItCan,
      };
    case "restarting":
    case "starting":
      // A first start someone added shows on its pages, which open onto it,
      // and one that failed says why there; its settings say it beside their
      // head. A first start as the core starts goes on as it was.
      if (app.run?.isFirstStart === true) {
        if (permissionsAre === "below") return null;
        if (isAdding(app)) {
          return {
            Icon: RotateCw,
            title: words.adding(name),
            line: words.opensHere,
            isUnderWay: true,
          };
        }
        if (app.state === "starting" && !app.run.lastFailure) return null;
      }
      return {
        Icon: RotateCw,
        title: startingTitle(language, app),
        line: app.run?.lastFailure
          ? words.restartsAfter(whyItStopped(language, app, "standalone"))
          : words.startsAgain,
      };
    default:
      return null;
  }
}

/**
 * What needs someone while the app isn't running, above its pages and on its
 * settings page, which says so at once: paused, with what it needs and where to
 * turn that back on; on its way back, saying why; or stopped, with what starts it
 * again.
 */
export function AppNotice(props: {
  app: AppInfo;
  /** "below" on its settings page, "settings" elsewhere. */
  permissionsAre: "below" | "settings";
  /** Opens its settings, where a page's way out isn't lost by it. */
  openSettings?: () => void;
  openStatus: () => void;
  /** How many devices it brings, where the caller knows. */
  deviceCount?: number;
}) {
  const { language, words } = useWords(appStateWords);
  const { app, permissionsAre } = props;
  const onItsSettings = permissionsAre === "below";
  if (!onItsSettings && looksRunning(app) && !isFirstStarting(app)) {
    return null;
  }
  const notice = noticeOf(
    language,
    app,
    permissionsAre,
    props.deviceCount ?? 0,
  );
  if (!notice) return null;
  const { Icon, title, line } = notice;
  let action: ReactNode = null;
  if ("isUnderWay" in notice) {
    action = null;
  } else if (app.state === "off") {
    action = <TurnOnButton app={app} />;
  } else if (app.state === "failed") {
    action = <RestartButton app={app} />;
  } else if (app.state === "stopped") {
    action = (
      <Button variant="outline" onClick={props.openStatus}>
        {words.notice.openSystem}
      </Button>
    );
  } else if (props.openSettings) {
    action = (
      <Button variant="outline" onClick={props.openSettings}>
        {words.notice.openSettings}
      </Button>
    );
  }
  return (
    <NoticeCard
      lang={language}
      Icon={Icon}
      isWrong={isGivenUp(app)}
      title={title}
      line={line}
      action={action}
      isUnderWay={"isUnderWay" in notice}
    />
  );
}

// On its way up for the first time, not as an update: its pages say so,
// though they show as for a running app meanwhile.
function isFirstStarting(app: AppInfo) {
  return (
    (app.state === "starting" || app.state === "restarting") &&
    app.run?.isFirstStart === true &&
    app.run.update?.stage !== "updating" &&
    app.run.update?.stage !== "goingBack"
  );
}

/**
 * Whether someone added it and its first start hasn't returned, with nothing
 * gone wrong yet: its pages say it's being added until it runs. A first
 * start as the core starts isn't one, though it's first for the supervisor.
 */
function isAdding(app: AppInfo) {
  return (
    isFirstStarting(app) &&
    app.state === "starting" &&
    app.run?.isAdding === true &&
    !app.run.lastFailure
  );
}

// A bar for a step whose length nobody knows: a segment that slides across
// and starts again, moved by its transform alone, and held still in the
// middle under Reduce motion, as an app's own steps show.
function UnderWayBar(props: { label: string }) {
  const segment = useRef<HTMLSpanElement>(null);
  const isStill = useReducedMotion();
  useEffect(() => {
    if (isStill || !segment.current?.animate) return;
    // The segment is 30% of the track: from wholly before it to wholly past.
    const sliding = segment.current.animate(
      [{ transform: "translateX(-100%)" }, { transform: "translateX(334%)" }],
      { duration: 1600, easing: "ease-in-out", iterations: Infinity },
    );
    return () => sliding.cancel();
  }, [isStill]);
  return (
    <div
      className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10"
      role="progressbar"
      aria-label={props.label}
    >
      <span
        ref={segment}
        className={`block h-full w-[30%] rounded-full bg-foreground ${isStill ? "ml-[35%]" : ""}`}
      />
    </div>
  );
}

/** The card a notice stands on. */
export function NoticeCard(props: {
  Icon: LucideIcon;
  /** The language of its words, where they aren't the page's. */
  lang?: string;
  isWrong?: boolean;
  title: string;
  line: string;
  action?: ReactNode;
  /** Something under way whose length nobody knows, shown with its bar. */
  isUnderWay?: boolean;
}) {
  const { Icon } = props;
  return (
    <div
      role="status"
      lang={props.lang}
      className="flex shrink-0 flex-wrap items-center gap-3 rounded-lg bg-card px-4 py-3.5 text-card-foreground"
    >
      <Icon
        aria-hidden="true"
        className={
          props.isWrong ? "size-5 shrink-0 text-destructive" : "size-5 shrink-0"
        }
      />
      <span className="flex min-w-[min(220px,100%)] flex-1 flex-col gap-px leading-tight">
        <span className="text-sm font-medium">{props.title}</span>
        <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
          {props.line}
        </span>
        {props.isUnderWay && <UnderWayBar label={props.title} />}
      </span>
      {props.action}
    </div>
  );
}

/**
 * Around one of the app's pages: while the app isn't running, the page
 * stays in view, dimmed, and nothing on it can be pressed, since the core
 * would refuse it all. It is always there, so the page keeps what it holds
 * as the app pauses and starts again.
 */
export function WhileNotRunning(props: {
  app: AppInfo;
  className: string;
  children: ReactNode;
}) {
  const running = looksRunning(props.app);
  return (
    <div
      inert={!running}
      className={running ? props.className : `${props.className} opacity-50`}
    >
      {props.children}
    </div>
  );
}
