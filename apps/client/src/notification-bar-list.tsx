import { Button } from "@meetsanctum/ui-sdk";
import type { CSSProperties, Ref } from "react";

import {
  PlayingContent,
  PlayingPicture,
  playingLabel,
  type PlayingView,
} from "./notification-bar-playing";
import {
  MarkIcon,
  SanctumContent,
  sanctumLabel,
  type SanctumView,
} from "./notification-bar-sanctum";
import type { en } from "./notification-bar-words.en";

// Several items on the notification bar. They share the one tab, set apart
// by space alone: the front item in full, the next two as squares, and the
// rest as a count. The whole tab is then one target, which opens the list:
// the same tab grown upward, with a row for each item in the order they had
// on the bar, the item in full and a › since a row opens its page. Under
// the list a light veil blurs the page's foot, so what is behind it and
// beside it doesn't compete with it.

/** An item as the bar shows it. */
export type BarView = PlayingView | SanctumView;

export const labelOf = (view: BarView, words: typeof en) =>
  view.kind === "sanctum" ? sanctumLabel(view) : playingLabel(view, words);

// How many items show as squares behind the front one; the rest are counted.
const squares = 2;

/** What the tab shows while it holds several items. */
export function SeveralContent(props: { views: readonly BarView[] }) {
  const [front, ...rest] = props.views;
  const behind = rest.slice(0, squares);
  const counted = rest.length - behind.length;
  if (!front) return null;
  return (
    <span className="flex min-w-0 items-center gap-5">
      <span className="flex min-w-0 items-center gap-2.5">
        {front.kind === "sanctum" ? (
          <SanctumContent view={front} layout="front" />
        ) : (
          <PlayingContent view={front} layout="bar" />
        )}
      </span>
      {behind.map((view) =>
        view.kind === "sanctum" ? (
          <span
            key={view.id}
            className="flex size-8 shrink-0 items-center justify-center"
          >
            <MarkIcon mark={view.mark} />
          </span>
        ) : (
          <PlayingPicture key={view.id} view={view} />
        ),
      )}
      {counted > 0 && (
        <span className="flex h-5 shrink-0 items-center rounded-full bg-white/12 px-2 text-xs tabular-nums">
          +{counted}
        </span>
      )}
    </span>
  );
}

export function BarList(props: {
  id: string;
  listRef: Ref<HTMLDivElement>;
  views: readonly BarView[];
  isOpen: boolean;
  label: string;
  words: typeof en;
  /** Frosted over a place, solid over an app's page, as the tab is. */
  isGlass: boolean;
  /** What pressing a row does, if it can open anything yet. */
  pressOf: (view: BarView) => (() => void) | undefined;
  close: () => void;
}) {
  return (
    <div
      id={props.id}
      ref={props.listRef}
      role="group"
      aria-label={props.label}
      className={`notification-bar-list ${props.isGlass ? "frosted" : ""}`}
      data-open={props.isOpen ? "" : undefined}
      inert={!props.isOpen}
    >
      <div className="notification-bar-rows">
        {props.views.map((view) => {
          const press = props.pressOf(view);
          return (
            <Button
              key={view.id}
              type="button"
              variant="notification-row"
              size="notification-row"
              aria-label={labelOf(view, props.words)}
              aria-disabled={press ? undefined : true}
              onClick={() => {
                if (!press) return;
                props.close();
                press();
              }}
            >
              {view.kind === "sanctum" ? (
                <SanctumContent view={view} layout="row" />
              ) : (
                <PlayingContent view={view} layout="row" />
              )}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * While the list is open: a clear layer over the whole screen, where a
 * press outside the list closes it and reaches nothing under it, and the
 * veil over the page's foot, the content area's width and about 100 px
 * above the list.
 */
export function BarVeil(props: {
  rows: number;
  isOpen: boolean;
  close: () => void;
}) {
  return (
    <>
      {props.isOpen && (
        <div
          aria-hidden="true"
          className="notification-bar-catch"
          onClick={props.close}
        />
      )}
      <div
        aria-hidden="true"
        className="notification-bar-veil frosted"
        data-open={props.isOpen ? "" : undefined}
        style={{ "--bar-rows": props.rows } as CSSProperties}
      />
    </>
  );
}
