import { Button } from "@meetsanctum/ui-sdk";
import type { CSSProperties, Ref } from "react";

import { EdgeVeil } from "./edge-veil";
import {
  MachineContent,
  MachineMark,
  type MachineView,
} from "./notification-bar-machine";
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
// the tab's surface grown upward and outward, with a row for each item in
// the order they had on the bar, the item in full and a › since a row opens
// its page. Under the list a light veil blurs the page's foot, so what is
// behind it and beside it doesn't compete with it.

/** An item as the bar shows it. */
export type BarView = PlayingView | SanctumView | MachineView;

export function labelOf(view: BarView, words: typeof en) {
  switch (view.kind) {
    case "sanctum":
      return sanctumLabel(view);
    case "machine":
      return view.label;
    case "playing":
      return playingLabel(view, words);
  }
}

/** The item in full: on the bar, in front of others, or as the list's row. */
export function BarContent(props: {
  view: BarView;
  layout: "bar" | "front" | "row";
}) {
  const { view, layout } = props;
  switch (view.kind) {
    case "sanctum":
      return <SanctumContent view={view} layout={layout} />;
    case "machine":
      return <MachineContent view={view} layout={layout} />;
    case "playing":
      return (
        <PlayingContent view={view} layout={layout === "row" ? "row" : "bar"} />
      );
  }
}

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
        <BarContent view={front} layout="front" />
      </span>
      {behind.map((view) =>
        view.kind === "playing" ? (
          <PlayingPicture key={view.id} view={view} />
        ) : (
          <span
            key={view.id}
            className="flex size-8 shrink-0 items-center justify-center"
          >
            {view.kind === "sanctum" ? (
              <MarkIcon mark={view.mark} />
            ) : (
              <MachineMark view={view} />
            )}
          </span>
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

type BarListProps = {
  id: string;
  listRef: Ref<HTMLDivElement>;
  views: readonly BarView[];
  isOpen: boolean;
  /** Open, or still closing back into the tab, which it then draws. */
  isMorphing: boolean;
  isLeaving: boolean;
  label: string;
  words: typeof en;
  /** Frosted over a place, solid over an app's page, as the tab is. */
  isGlass: boolean;
  /** What pressing a row does, if it can open anything yet. */
  pressOf: (view: BarView) => (() => void) | undefined;
  close: () => void;
};

export function BarList(props: BarListProps) {
  // The surface is cut by four nested layers, one for each corner, so it
  // grows from the tab's shape to the list's with its corners round
  // (notification-bar.css).
  return (
    <div
      id={props.id}
      ref={props.listRef}
      role="group"
      aria-label={props.label}
      className="notification-bar-list"
      data-open={props.isOpen ? "" : undefined}
      data-morph={props.isMorphing ? "" : undefined}
      data-leaving={props.isLeaving ? "" : undefined}
      inert={!props.isOpen}
      style={{ "--bar-rows": props.views.length } as CSSProperties}
    >
      <div aria-hidden="true" className="notification-bar-shadow" />
      <div className="notification-bar-corner" data-corner="top-left">
        <div className="notification-bar-corner" data-corner="top-right">
          <div className="notification-bar-corner" data-corner="bottom-left">
            <div className="notification-bar-corner" data-corner="bottom-right">
              <div className="notification-bar-content">
                <div
                  className={`notification-bar-fill ${props.isGlass ? "frosted" : ""}`}
                />
                <BarRows {...props} />
                <div
                  aria-hidden="true"
                  className="notification-bar-edge"
                  data-corner="top-left"
                />
                <div
                  aria-hidden="true"
                  className="notification-bar-edge"
                  data-corner="bottom-right"
                />
                <div
                  aria-hidden="true"
                  className="notification-bar-arc"
                  data-corner="top-right"
                />
                <div
                  aria-hidden="true"
                  className="notification-bar-arc"
                  data-corner="bottom-left"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function BarRows(props: BarListProps) {
  return (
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
            <BarContent view={view} layout="row" />
          </Button>
        );
      })}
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
      <EdgeVeil
        className="notification-bar-veil"
        fade={100}
        data-open={props.isOpen ? "" : undefined}
        style={{ "--bar-rows": props.rows } as CSSProperties}
      />
    </>
  );
}
