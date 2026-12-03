import {
  type AppInfo,
  type DeviceOffer,
  registerPermission,
} from "@meetsanctum/app-sdk";
import { Button, buttonVariants } from "@meetsanctum/ui-sdk";
import { cn } from "cn";
import { Radio, Wifi } from "lucide-react";
import { useLayoutEffect, useReducer, useRef, type ReactNode } from "react";

import { offerFoundWords } from "./add-devices-offer";
import { givenUpWords } from "./app-state-words.en";
import { looksRunning, startingTitle, waitingTitle } from "./app-state";
import {
  appBriefWord,
  appStatus,
  isInUpdate,
  leadingAppWord,
} from "./app-status-words";
import { productName } from "./brand";
import type { InstalledAppsStatus } from "./installed-apps";
import { isWaitingForSetUp, type ServiceNotSetUp } from "./system-status";

// Add devices' first page: what are you adding? A card for each way the home
// can add devices, side by side: the devices drivers found, with how many,
// and each radio that lets new devices join, by its app's name. The whole
// card is what you press; its Start says so. An app the home could add for
// devices found on its network says how many, and pressing it opens its add
// sheet. A radio the home never set up stays in place, dimmed, saying what
// to plug in. On a phone the cards stack. With no way at all, it says which
// apps that add devices aren't running, or that the home has none, and opens
// Apps, where they are added and started.

/** A way to add devices, as the first page offers it. */
export type Way =
  // How many can be added, of all those listed.
  | { kind: "found"; count: number; listed: number }
  // A radio, by its app's id.
  | { kind: "join"; driver: string; name: string }
  // An app the home could add for devices found on its network.
  | { kind: "offer"; offer: DeviceOffer }
  // A radio whose app waits for what the home never set up.
  | { kind: "notSetUp"; name: string; fix: string }
  // A way whose app is on its way back by itself, as after an update: what
  // drivers find, or a radio by its app's name with what it's doing.
  | { kind: "away"; finds: true; name: string; word: string }
  | { kind: "away"; finds: false; driver: string; name: string; word: string };

const heading =
  "m-0 text-center text-[28px] leading-9 font-semibold tracking-[-0.015em] max-sm:text-2xl";

export function ChoosePage(props: {
  ways: readonly Way[];
  // What the dimmed ways wait for (awayWords).
  line?: string;
  apps: readonly AppInfo[];
  appsStatus?: InstalledAppsStatus;
  onChoose: (way: Way, button: HTMLButtonElement) => void;
  // Opens Apps, where an app that adds devices is added or started.
  onOpenApps?: () => void;
}) {
  if (props.ways.length === 0) {
    // Until the home's apps are known it can't say which, so it says
    // nothing rather than that there are none.
    if (props.appsStatus === "loading") return null;
    const words =
      props.appsStatus === "failed"
        ? {
            title: "This home's apps didn't load",
            line: "Open Apps to see which are running.",
            needsSomeone: true,
          }
        : noWayWords(props.apps);
    return (
      <div className="flex flex-col items-center gap-8 pt-[max(2rem,8vh)] text-center">
        <div role="status" className="flex flex-col items-center gap-3">
          <h3 className={heading}>{words.title}</h3>
          {words.line && (
            <p className="m-0 max-w-120 text-base text-(--silver)">
              {words.line}
            </p>
          )}
        </div>
        {words.needsSomeone && props.onOpenApps && (
          <Button onClick={props.onOpenApps}>Open Apps</Button>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-9 pt-[max(2rem,8vh)]">
      <div className="flex flex-col items-center gap-3 text-center">
        <h3 className={heading}>What are you adding?</h3>
        <p
          role="status"
          id="add-devices-away"
          className="m-0 max-w-120 text-base text-(--silver) empty:hidden"
        >
          {props.line}
        </p>
      </div>
      <ul className="m-0 flex w-full list-none flex-col gap-3.5 p-0 sm:flex-row sm:flex-wrap sm:justify-center sm:gap-5">
        {props.ways.map((way, index) => (
          <li
            key={
              way.kind === "join" || (way.kind === "away" && !way.finds)
                ? `join-${way.driver}`
                : way.kind === "offer"
                  ? `offer-${way.offer.app}`
                  : way.kind === "away"
                    ? "found"
                    : way.kind
            }
            style={{ animationDelay: `${80 + index * 80}ms` }}
            className="flex motion-safe:animate-in motion-safe:fill-mode-both motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:duration-500 motion-reduce:animate-in motion-reduce:fill-mode-both motion-reduce:fade-in-0 sm:w-66"
          >
            <WayCard way={way} onChoose={props.onChoose} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function WayCard(props: {
  way: Way;
  onChoose: (way: Way, button: HTMLButtonElement) => void;
}) {
  const { way } = props;
  // One on its way back stays where a keyboard and a screen reader find it,
  // with what it waits for; one never set up can't be pressed at all.
  const isAway = way.kind === "away";
  const isOff = way.kind === "notSetUp" || isAway;
  const badge =
    way.kind === "found"
      ? way.count > 0
        ? `${way.count} found`
        : way.listed > 0
          ? null
          : "None found"
      : way.kind === "notSetUp"
        ? "Not set up"
        : null;
  return (
    <Button
      variant={isOff ? "choice-unavailable" : "choice"}
      size="choice"
      disabled={way.kind === "notSetUp"}
      aria-disabled={isAway || undefined}
      aria-describedby={isAway ? "add-devices-away" : undefined}
      onClick={(event) => {
        if (!isAway) props.onChoose(way, event.currentTarget);
      }}
      className="group/way"
    >
      <Round dim={isOff}>
        {way.kind === "found" ||
        way.kind === "offer" ||
        (way.kind === "away" && way.finds) ? (
          <Wifi className="size-8.5" strokeWidth={1.75} />
        ) : (
          <Radio className="size-8.5" strokeWidth={1.75} />
        )}
      </Round>
      <span
        className={cn(
          "mt-5.5 text-[19px] leading-6 font-semibold tracking-[-0.01em]",
          isOff && "opacity-60",
        )}
      >
        {way.kind === "found"
          ? "Devices found"
          : way.kind === "offer"
            ? way.offer.name
            : way.name}
      </span>
      <span className="mt-1.5 max-w-48 text-sm leading-5 text-(--silver)">
        {way.kind === "found" || (way.kind === "away" && way.finds)
          ? "Already on your Wi‑Fi"
          : way.kind === "join" || way.kind === "away"
            ? "Lights, sensors and remotes"
            : way.kind === "offer"
              ? offerFoundWords(way.offer)
              : way.fix}
      </span>
      <span className="mt-auto flex w-full flex-col items-center gap-3.5 pt-4">
        <span className="flex h-6 items-center">
          {badge && (
            <span
              className={cn(
                "inline-flex h-6 items-center rounded-full px-2.75 text-[13px] font-semibold tabular-nums",
                way.kind === "found" && way.count > 0
                  ? "bg-white/16"
                  : "bg-white/8 text-(--silver)",
              )}
            >
              {badge}
            </span>
          )}
        </span>
        {isAway ? (
          <span className="flex h-11 items-center text-sm font-semibold text-(--silver)">
            {way.word}
          </span>
        ) : (
          // The card is the button; this says what pressing it does.
          <span
            aria-hidden="true"
            className={cn(
              buttonVariants({ variant: "default", size: "lg" }),
              "w-full font-semibold group-hover/way:bg-primary/80",
              isOff && "opacity-40",
            )}
          >
            {way.kind === "offer" ? `Add ${way.offer.name}` : "Start"}
          </span>
        )}
      </span>
    </Button>
  );
}

function Round(props: { dim: boolean; children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-19 shrink-0 items-center justify-center rounded-full bg-white/14 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.12)]",
        props.dim && "opacity-45",
      )}
    >
      {props.children}
    </span>
  );
}

/**
 * What the first page says with no way to add devices: each app that adds
 * them and isn't running, in the words its own notice uses, and what starts
 * it, which for one off, paused or given up on is someone, in Apps; or that
 * the home has none.
 */
export function noWayWords(apps: readonly AppInfo[]): {
  title: string;
  line?: string;
  needsSomeone: boolean;
} {
  const adders = apps.filter((app) =>
    app.requests.some((request) => request.id === registerPermission),
  );
  if (adders.length === 0) {
    return {
      title: "No app in this home adds devices yet",
      line: "Add one in Apps, such as Zigbee or ESPHome.",
      needsSomeone: true,
    };
  }
  const notRunning = adders.filter((app) => !looksRunning(app));
  if (notRunning.length === 0) {
    // Each is running and offers no way yet: nothing to name or start.
    return { title: "Nothing can add devices right now", needsSomeone: false };
  }
  const stuck = notRunning.filter(startsInApps);
  const rest = notRunning.filter((app) => !startsInApps(app));
  const words = [...stuck, ...rest].map(stateWords);
  if (stuck.length > 0) {
    const them =
      stuck.length === notRunning.length
        ? stuck.length === 1
          ? "it"
          : "them"
        : listed(stuck.map((app) => app.name));
    words.push(
      stuck.every((app) => app.state === "off")
        ? `Turn ${them} on in Apps.`
        : `Start ${them} again in Apps.`,
    );
  } else if (rest.every((app) => app.state !== "stopped")) {
    words.push(
      rest.length === 1
        ? "It shows here once it's running."
        : "They show here once they're running.",
    );
  }
  return {
    title: "No app that adds devices is running",
    line: words.join(" "),
    needsSomeone: stuck.length > 0,
  };
}

// A driver that isn't running but comes back by itself: starting,
// restarting, updating or waiting for something other than what the home
// never set up. One that needs someone to start it isn't.
function isAway(app: AppInfo, notSetUp: readonly ServiceNotSetUp[]) {
  return (
    app.adds !== undefined &&
    (app.state === "starting" ||
      app.state === "restarting" ||
      app.state === "waiting") &&
    !isWaitingForSetUp(app, notSetUp)
  );
}

/**
 * The ways of drivers on their way back by themselves, which Add devices
 * keeps in place, dimmed: what drivers find, while one that finds is away
 * and none that finds runs, and each radio by its app's name.
 */
export function awayWays(
  apps: readonly AppInfo[],
  drivers: readonly string[],
  finders: readonly string[],
  notSetUp: readonly ServiceNotSetUp[],
  previousRadios?: ReadonlySet<string>,
) {
  const away = apps.filter((app) => isAway(app, notSetUp));
  const finding = away.filter(
    (app) => app.adds?.finds && !finders.includes(app.id),
  );
  type Radio = Extract<Way, { kind: "away"; finds: false }>;
  const joining = apps.flatMap((app) => {
    if (!app.adds?.joins || drivers.includes(app.id)) return [];
    const waitingForPairing =
      app.state === "running" && previousRadios?.has(app.id);
    if (!waitingForPairing && !away.includes(app)) return [];
    const way: Radio = {
      kind: "away",
      finds: false,
      driver: app.id,
      name: app.name,
      word: waitingForPairing ? "Waiting" : appBriefWord(appStatus(app).brief),
    };
    return [{ app, way }];
  });
  return {
    found:
      finding.length > 0 && finders.length === 0
        ? ({
            kind: "away",
            finds: true,
            name: "Devices found",
            word:
              leadingAppWord(finding.map((app) => appStatus(app).brief)) ??
              "Waiting",
          } as const)
        : undefined,
    finding,
    joins: joining.map(({ way }) => way),
    joining: joining.map(({ app }) => app),
  };
}

const radioGraceMs = 1_000;

export function useAwayWays(
  open: boolean,
  apps: readonly AppInfo[],
  drivers: readonly string[],
  finders: readonly string[],
  notSetUp: readonly ServiceNotSetUp[],
) {
  const previousRadios = useRef(new Set<string>());
  const radioTimeouts = useRef(
    new Map<string, ReturnType<typeof setTimeout>>(),
  );
  const [, refresh] = useReducer((revision: number) => revision + 1, 0);
  const away = awayWays(
    apps,
    drivers,
    finders,
    notSetUp,
    open ? previousRadios.current : undefined,
  );
  useLayoutEffect(() => {
    const shown = open ? away.joining : [];
    previousRadios.current = new Set(shown.map((app) => app.id));
    const waiting = new Set(
      shown.filter((app) => app.state === "running").map((app) => app.id),
    );
    const timeouts = radioTimeouts.current;
    for (const [id, timeout] of timeouts) {
      if (waiting.has(id)) continue;
      clearTimeout(timeout);
      timeouts.delete(id);
    }
    // Keep the card in place for the next pairing report, but drop it if
    // the running app still has no radio to offer.
    for (const id of waiting) {
      if (timeouts.has(id)) continue;
      const timeout = setTimeout(() => {
        timeouts.delete(id);
        previousRadios.current.delete(id);
        refresh();
      }, radioGraceMs);
      timeouts.set(id, timeout);
    }
  });
  useLayoutEffect(() => {
    const timeouts = radioTimeouts.current;
    return () => {
      for (const timeout of timeouts.values()) clearTimeout(timeout);
      timeouts.clear();
    };
  }, []);
  return away;
}

/**
 * What the dimmed ways wait for: every way, the apps they wait for, and
 * that the update brought it about where it did; or only what's found.
 */
export function awayWords(
  ways: readonly Way[],
  away: ReturnType<typeof awayWays>,
) {
  if (away.joining.some((app) => app.state === "running")) {
    return "Waiting for radios to be ready.";
  }
  const running = (apps: readonly AppInfo[]) =>
    `${listed(apps.map((app) => app.name))} ${apps.length === 1 ? "is" : "are"} running`;
  const showsFinding = away.found !== undefined && ways.includes(away.found);
  const apps = showsFinding
    ? [...new Set([...away.finding, ...away.joining])]
    : away.joining;
  if (apps.length === 0) return undefined;
  if (ways.every((way) => way.kind === "away")) {
    const updating = apps.some(isInUpdate)
      ? "Apps are restarting after the update. "
      : "";
    return `${updating}These are back once ${running(apps)}.`;
  }
  if (showsFinding && away.joins.length === 0)
    return `Found devices show once ${running(away.finding)}.`;
  return `The dimmed choices are back once ${running(apps)}.`;
}

// Off, paused or given up on after failing: it runs again once someone
// starts it, which its page in Apps offers.
const startsInApps = (app: AppInfo) =>
  app.state === "off" || app.state === "paused" || app.state === "failed";

const listed = (names: readonly string[]) =>
  names.length === 1
    ? names[0]!
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

function stateWords(app: AppInfo) {
  switch (app.state) {
    case "off":
      return `${app.name} is off.`;
    case "paused":
      return `${app.name} is paused.`;
    case "failed":
      return `${app.name} ${givenUpWords.inline}.`;
    case "stopped":
      return `${app.name} isn't running. It starts again when ${productName} restarts.`;
    case "waiting":
      return `${waitingTitle(app, `${app.name} is starting`)}.`;
    default:
      return `${startingTitle(app)}.`;
  }
}
