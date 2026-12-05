import type {
  Language,
  NotificationBarStarting,
  NotificationBarUpdating,
} from "@meetsanctum/app-sdk";
import {
  ArrowDownToLine,
  Check,
  ChevronRight,
  CircleAlert,
  LoaderCircle,
  RotateCcw,
} from "lucide-react";

import type { en } from "./notification-bar-words.en";

// Sanctum's own items on the notification bar: its apps starting, and its
// update. Each is a mark, a few words, a value in the muted colour on the
// same line, and a › since pressing it opens a page: Settings → Apps, or
// Updates in Settings → System. While there is a share to show, a thin line
// under the words fills with it.

type Mark = "download" | "working" | "done" | "back" | "failed";

export type SanctumView = {
  kind: "sanctum";
  id: string;
  mark: Mark;
  text: string;
  value?: string;
  /** How far it has come, from 0 to 1, where that is known. */
  progress?: number;
  opens: "apps" | "updates";
  /** A screen reader hears it at once, not when it's next quiet. */
  isUrgent: boolean;
};

export function sanctumView(
  item: NotificationBarStarting | NotificationBarUpdating,
  language: Language,
  words: typeof en,
): SanctumView {
  if (item.kind === "starting") {
    const isDone = item.started >= item.total;
    return {
      kind: "sanctum",
      id: item.id,
      mark: isDone ? "done" : "working",
      text: isDone ? words.allRunning : words.startingApps,
      // It counts the app under way, so it never says 0.
      value: isDone
        ? undefined
        : words.appsCount(Math.min(item.started + 1, item.total), item.total),
      progress: isDone ? undefined : item.started / item.total,
      opens: "apps",
      isUrgent: false,
    };
  }
  const base = { kind: "sanctum", id: item.id, opens: "updates" } as const;
  switch (item.step) {
    case "downloading": {
      const share = item.share ?? 0;
      return {
        ...base,
        mark: "download",
        text: words.updating,
        // Never 100% before it's done. The core sends shares such as 0.29,
        // which times 100 is 28.999… as a float.
        value: new Intl.NumberFormat(language, {
          style: "percent",
          maximumFractionDigits: 0,
        }).format(Math.floor(share * 100 + 1e-6) / 100),
        progress: share,
        isUrgent: false,
      };
    }
    case "backingUp":
      return {
        ...base,
        mark: "working",
        text: words.updating,
        isUrgent: false,
      };
    case "goingBack":
      return {
        ...base,
        mark: "back",
        text: words.didntWork,
        value: words.goingBack,
        isUrgent: true,
      };
    case "updated":
      return { ...base, mark: "done", text: words.updated, isUrgent: false };
    case "failed":
      return { ...base, mark: "failed", text: words.didntWork, isUrgent: true };
  }
}

/** What a screen reader hears of it: "Starting apps, 3 of 7". */
export const sanctumLabel = (view: SanctumView) =>
  [view.text, view.value].filter(Boolean).join(", ");

/**
 * The item alone on the bar: its mark, words, value and a ›, with the
 * progress line under them. In front of others on the bar it has no ›,
 * since the bar then opens the list, and no line; in the list's row the ›
 * sits at the row's end.
 */
export function SanctumContent(props: {
  view: SanctumView;
  layout: "bar" | "front" | "row";
}) {
  const { view, layout } = props;
  const parts = (
    <>
      <MarkIcon mark={view.mark} />
      <span
        className={`flex min-w-0 items-baseline gap-2 text-sm leading-5 ${layout === "row" ? "grow" : ""}`}
      >
        <span className="truncate">{view.text}</span>
        {view.value && (
          <span className="shrink-0 text-[var(--graphite-on-carbon)] tabular-nums">
            {view.value}
          </span>
        )}
      </span>
      {layout !== "front" && (
        <ChevronRight
          aria-hidden="true"
          className="size-[18px] shrink-0 opacity-60"
        />
      )}
    </>
  );
  if (layout !== "bar") return parts;
  return (
    <>
      <span className="flex min-w-0 items-center gap-2.5">{parts}</span>
      {view.progress !== undefined && (
        <span aria-hidden="true" className="notification-bar-progress">
          <i style={{ transform: `scaleX(${view.progress})` }} />
        </span>
      )}
    </>
  );
}

/** The item's mark, 18 px: also what stands for it as a square on the bar. */
export function MarkIcon(props: { mark: Mark }) {
  const className = "size-[18px] shrink-0";
  switch (props.mark) {
    case "download":
      return <ArrowDownToLine aria-hidden="true" className={className} />;
    case "working":
      // It stands still under Reduce motion.
      return (
        <LoaderCircle
          aria-hidden="true"
          className={`${className} motion-safe:animate-spin`}
        />
      );
    case "done":
      return (
        <Check
          aria-hidden="true"
          className={`${className} text-[var(--leaf-on-carbon)]`}
        />
      );
    case "back":
      return <RotateCcw aria-hidden="true" className={className} />;
    case "failed":
      return <CircleAlert aria-hidden="true" className={className} />;
  }
}
