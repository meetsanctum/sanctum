import type {
  AppInfo,
  RequestStep,
  RequestStepIcon,
} from "@meetsanctum/app-sdk";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import {
  Check,
  ChevronDown,
  CircleAlert,
  LoaderCircle,
  Sparkle,
  Zap,
} from "lucide-react";
import { createContext, useContext, useEffect, useId, useState } from "react";

import { AppIcon } from "../app-icon";
import { categoryLooks } from "../category-looks";
import { summarize } from "./actions-summary";
import { actionsWords } from "./actions-words";

// What the Assistant did for a request, above its reply: one line with the
// icons of what it touched (a device's category glyph in its colour, an
// app's own icon for its work) and "Changed 2 things", "Checked Back Door"
// or, while it works, "Working on it"; a bolt and Fast for a fast command;
// and "· 1 didn't work" with the alert icon when something failed. It
// opens to a plain list, with no card, one entry per thing it did in the
// Assistant's words and "Thinking" with its seconds wherever its model
// worked; an entry that changed devices opens again to each one's state
// before and after. It's open while the request works and when something
// failed, and closed otherwise, until it's pressed. A fast command's list
// ends with what Fast means. What the model thought is never shown.
//
// Only what's under way moves: a spinner, an entry's words pulsing in
// opacity and Thinking's seconds, once a second. Under Reduce motion the
// spinner and the pulse stand still, and a chevron turns at once.

/** The home's apps, for the icons of their work. */
export const ChatApps = createContext<readonly AppInfo[]>([]);

/** Whether a request's steps make a line: any while it works, else an action. */
export const showsActions = (
  steps: readonly RequestStep[],
  running: boolean,
) =>
  running ? steps.length > 0 : steps.some((step) => step.kind === "action");

export function TurnActions(props: {
  steps: readonly RequestStep[];
  running: boolean;
  /** A fast command's, done without the AI model. */
  fast: boolean;
}) {
  const { words } = useWords(actionsWords);
  const summary = summarize(props.steps);
  const [chosen, setChosen] = useState<boolean>();
  const open = chosen ?? (props.running || summary.failed > 0);
  const list = useId();
  const firstAction = props.steps.find((step) => step.kind === "action");
  const [onlyChecked] = summary.checked;
  const said = props.running
    ? words.working
    : summary.changed > 0
      ? words.changed(summary.changed)
      : summary.checked.length === 1 && onlyChecked
        ? onlyChecked.text
        : summary.checked.length > 1
          ? words.checked(summary.checked.length)
          : summary.failed > 0
            ? words.nothingWorked(summary.failed)
            : (firstAction?.text ?? words.working);
  const showsFailed =
    !props.running &&
    summary.failed > 0 &&
    (summary.changed > 0 || summary.checked.length > 0);
  return (
    <div className="flex flex-col items-start gap-0.5 self-stretch">
      <Button
        variant="ghost"
        size="line"
        aria-expanded={open}
        aria-controls={list}
        onClick={() => setChosen(!open)}
        className="text-[13px] leading-[18px]"
      >
        {summary.icons.length > 0 && (
          <span aria-hidden="true" className="flex items-center gap-0.75">
            {summary.icons.map((icon) => (
              <StepIcon key={iconKey(icon)} icon={icon} size="small" />
            ))}
          </span>
        )}
        <span className="text-(--silver)">{said}</span>
        {props.fast && !props.running && (
          <>
            <span aria-hidden="true" className="text-(--silver)">
              ·
            </span>
            <span className="flex items-center gap-1 text-(--silver)">
              <Zap aria-hidden="true" className="size-3.5" />
              {words.fast}
            </span>
          </>
        )}
        {showsFailed && (
          <>
            <span aria-hidden="true" className="text-(--silver)">
              ·
            </span>
            <span className="flex items-center gap-1">
              <CircleAlert aria-hidden="true" className="size-3.5" />
              {words.didntWork(summary.failed)}
            </span>
          </>
        )}
        <Chevron open={open} />
      </Button>
      <ul
        id={list}
        hidden={!open}
        // While it works, each entry is said once as it comes, never the
        // seconds as they tick.
        {...(props.running ? { "aria-live": "polite" as const } : {})}
        className="m-0 mb-1 flex list-none flex-col gap-0.5 p-0 text-[14px] leading-5"
      >
        {props.steps.map((step, index) => (
          <Entry
            // Steps only grow, so each keeps its place.
            key={index}
            step={step}
            running={props.running}
          />
        ))}
        {props.fast && !props.running && (
          <li className="flex min-h-9 items-center gap-2.5 py-1">
            <span
              aria-hidden="true"
              className="flex size-6 shrink-0 items-center justify-center rounded-[7px] bg-foreground/8 [&_svg]:size-3.5"
            >
              <Zap />
            </span>
            <span className="text-(--silver)">{words.fastDetail}</span>
          </li>
        )}
      </ul>
    </div>
  );
}

const iconKey = (icon: RequestStepIcon) =>
  icon.kind === "app" ? `app ${icon.app}` : `category ${icon.category}`;

function Chevron(props: { open: boolean }) {
  return (
    <ChevronDown
      aria-hidden="true"
      className={`size-3.5 text-(--silver) motion-safe:transition-transform ${props.open ? "" : "-rotate-90 rtl:rotate-90"}`}
    />
  );
}

// A device's category glyph in its colour on a quiet square, or an app's
// own icon: 22 px on the line, 24 px in the list.
function StepIcon(props: {
  icon: RequestStepIcon | "thinking" | undefined;
  size: "small" | "large";
}) {
  const apps = useContext(ChatApps);
  const box =
    props.size === "small"
      ? "size-5.5 rounded-[6px] [&_svg]:size-3.25"
      : "size-6 rounded-[7px] [&_svg]:size-3.5";
  const { icon } = props;
  if (icon && icon !== "thinking" && icon.kind === "app") {
    const app = apps.find((each) => each.id === icon.app);
    if (app?.icon) {
      return (
        <AppIcon
          appId={app.id}
          icon={app.icon}
          className={props.size === "small" ? "size-5.5" : "size-6"}
        />
      );
    }
  }
  const look =
    icon && icon !== "thinking" && icon.kind === "category"
      ? categoryLooks[icon.category]
      : undefined;
  const Glyph = look?.icon ?? (icon === "thinking" ? Sparkle : undefined);
  return (
    <span
      aria-hidden="true"
      className={`flex shrink-0 items-center justify-center bg-foreground/8 ${box}`}
      style={look ? { color: look.colour } : undefined}
    >
      {Glyph && <Glyph className="text-current" />}
    </span>
  );
}

function Entry(props: { step: RequestStep; running: boolean }) {
  const { words } = useWords(actionsWords);
  const { step } = props;
  const underWay = props.running && step.state === "running";
  const failed = step.kind === "action" && step.state === "failed";
  const devices = step.kind === "action" ? (step.devices ?? []) : [];
  const [chosen, setChosen] = useState<boolean>();
  const open = chosen ?? failed;
  const details = useId();
  const seconds = useSeconds(step, underWay);

  const mark = underWay ? (
    <LoaderCircle
      aria-hidden="true"
      className="size-3.5 text-(--silver) motion-safe:animate-spin"
    />
  ) : failed ? (
    <CircleAlert role="img" aria-label={words.failed} className="size-4" />
  ) : props.running ? (
    <Check
      role="img"
      aria-label={words.done}
      className="size-3.5 text-(--pewter)"
    />
  ) : null;
  const text = (
    <span
      className={`${failed ? "text-foreground" : "text-(--silver)"} ${underWay ? "motion-safe:animate-pulse" : ""}`}
    >
      {step.kind === "thinking" ? words.thinking : step.text}
    </span>
  );
  const time =
    step.kind === "thinking" && seconds !== undefined ? (
      <span
        // Read once it's done, not as it ticks.
        aria-hidden={underWay ? true : undefined}
        className="text-(--pewter) tabular-nums"
      >
        {words.seconds(seconds)}
      </span>
    ) : null;
  const icon = (
    <StepIcon
      icon={step.kind === "thinking" ? "thinking" : step.icon}
      size="large"
    />
  );

  if (devices.length === 0) {
    return (
      <li className="flex min-h-9 items-center gap-2.5 py-1">
        {icon}
        {text}
        {time}
        {mark}
      </li>
    );
  }
  return (
    <li className="flex flex-col">
      <Button
        variant="ghost"
        size="line"
        aria-expanded={open}
        aria-controls={details}
        onClick={() => setChosen(!open)}
        className="gap-2.5"
      >
        {icon}
        {text}
        {mark}
        <Chevron open={open} />
      </Button>
      <ul
        id={details}
        hidden={!open}
        className="m-0 mb-1 flex list-none flex-col gap-0.5 p-0 ps-8.5 text-[13px] leading-5 text-(--pewter)"
      >
        {devices.map((device, index) => (
          <li key={index}>
            {device.before === undefined
              ? `${device.name}: ${device.after}`
              : `${device.name}: ${device.before} → ${device.after}`}
          </li>
        ))}
      </ul>
    </li>
  );
}

// A thinking step's seconds: as the Assistant gives them once it's done,
// and counted here, once a second, while it's under way.
function useSeconds(step: RequestStep, underWay: boolean) {
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  const ticking = step.kind === "thinking" && underWay;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [ticking]);
  if (step.kind !== "thinking") return undefined;
  if (step.seconds !== undefined) return step.seconds;
  return ticking ? Math.max(1, Math.round((now - since) / 1_000)) : undefined;
}
