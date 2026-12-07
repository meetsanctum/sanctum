import {
  AutoScroller,
  Cursor,
  Feedback,
  PointerActivationConstraints,
  PointerSensor,
  PreventSelection,
} from "@dnd-kit/dom";
import { DragDropProvider } from "@dnd-kit/react";
import { isSortable, useSortable } from "@dnd-kit/react/sortable";
import { useReducedMotion, useWords } from "@meetsanctum/ui-sdk";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { AppTile } from "./app-tile";
import type { ListedApp } from "./apps-page";
import { appsWords } from "./apps-words";

// While pinning, the pinned apps in their order, which the sidebar shows:
// each is dragged into another place, mouse, touch and pen alike, or moved
// one place with the arrow keys, and the new order is saved when it is let
// go. A press that moves less than a drag's distance is still a press, which
// unpins it, as in Edit Home. Esc during a drag puts the app back. Apps
// loads this module only once pinning opens, so the drag code costs nothing
// to the screens that never pin.

// How far a pointer moves before a press becomes a drag, in px.
const dragAfter = 8;

const sensors = [
  PointerSensor.configure({
    // Fresh for each press, since a constraint keeps the press's state.
    activationConstraints: () => [
      new PointerActivationConstraints.Distance({ value: dragAfter }),
    ],
    // The app's button, inside what is dragged, starts a drag too.
    preventActivation: () => false,
  }),
];

export function PinnedAppsGrid(props: {
  apps: ListedApp[];
  label: (app: ListedApp) => string;
  onPress: (app: ListedApp) => void;
  /** The pinned apps' ids in their new order. */
  onOrder: (ids: string[]) => void;
}) {
  const { words } = useWords(appsWords);
  const isStill = useReducedMotion();
  const hintId = useId();
  const [announcement, setAnnouncement] = useState("");
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  // The app the arrow keys just moved, whose button keeps focus though it
  // moved.
  const refocus = useRef<string | null>(null);
  // The library's plugins but its accessibility one: our own words say
  // what moved, in the person's language, where it would add English
  // announcements and a role description. Its drop animation follows
  // Reduce motion.
  const plugins = useMemo(
    () => [
      AutoScroller,
      Cursor,
      Feedback.configure({ dropAnimation: isStill ? null : undefined }),
      PreventSelection,
    ],
    [isStill],
  );

  useLayoutEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    const button = buttons.current.get(id);
    if (button && document.activeElement !== button) button.focus();
  });

  const ids = props.apps.map((app) => app.id);
  const place = (id: string, to: number) => {
    const from = ids.indexOf(id);
    if (from < 0 || to < 0 || to >= ids.length || from === to) return;
    const next = [...ids];
    next.splice(to, 0, ...next.splice(from, 1));
    setAnnouncement(
      words.page.moved(props.apps[from]!.name, to + 1, ids.length),
    );
    props.onOrder(next);
  };

  return (
    <DragDropProvider
      sensors={sensors}
      plugins={plugins}
      onDragEnd={(event) => {
        const { source } = event.operation;
        if (event.canceled || !isSortable(source)) return;
        place(String(source.id), source.index);
      }}
    >
      <ul className="m-0 grid w-full list-none grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-3 gap-y-7 p-0">
        {props.apps.map((app, index) => (
          <PinnedApp
            key={app.id}
            app={app}
            index={index}
            label={props.label(app)}
            describedBy={hintId}
            isStill={isStill}
            buttonRef={(element) => {
              if (element) buttons.current.set(app.id, element);
              else buttons.current.delete(app.id);
            }}
            onPress={() => props.onPress(app)}
            onKeyDown={(event) => {
              const by =
                event.key === "ArrowLeft" || event.key === "ArrowUp"
                  ? -1
                  : event.key === "ArrowRight" || event.key === "ArrowDown"
                    ? 1
                    : 0;
              if (by === 0) return;
              event.preventDefault();
              refocus.current = app.id;
              place(app.id, index + by);
            }}
          />
        ))}
      </ul>
      <span id={hintId} className="sr-only">
        {words.page.moveHint}
      </span>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </DragDropProvider>
  );
}

function PinnedApp(props: {
  app: ListedApp;
  index: number;
  label: string;
  describedBy: string;
  isStill: boolean;
  buttonRef: (element: HTMLButtonElement | null) => void;
  onPress: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  const { ref, isDragging } = useSortable({
    id: props.app.id,
    index: props.index,
    // Under Reduce motion the others step aside at once.
    transition: props.isStill ? null : undefined,
  });
  return (
    <li
      ref={ref}
      data-dragging={isDragging ? "" : undefined}
      className="flex min-w-0 cursor-grab touch-none justify-center data-dragging:opacity-80"
    >
      <AppTile
        ref={props.buttonRef}
        app={props.app}
        label={props.label}
        badge="unpin"
        describedBy={props.describedBy}
        onPress={props.onPress}
        onKeyDown={props.onKeyDown}
      />
    </li>
  );
}
