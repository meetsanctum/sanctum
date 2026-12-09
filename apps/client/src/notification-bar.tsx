import type { NotificationBarItem } from "@meetsanctum/app-sdk";
import { Button, useWords, type Tile } from "@meetsanctum/ui-sdk";
import { useEffect, useId, useRef, useState, type MouseEvent } from "react";

import { useHomeDevices } from "./home-devices";
import {
  isShownOn,
  markMachineSeen,
  type BarPage,
} from "./notification-bar-items";
import {
  BarContent,
  BarList,
  BarVeil,
  labelOf,
  SeveralContent,
  type BarView,
} from "./notification-bar-list";
import { machineTile, machineView } from "./notification-bar-machine";
import { playingView, rowsOf } from "./notification-bar-playing";
import { sanctumView } from "./notification-bar-sanctum";
import { notificationBarWords } from "./notification-bar-words";

// The notification bar: a tab that rises out of the window's frame at the
// bottom of the page when something is under way, and sinks back when
// nothing is left (notification-bar.css). It shows the items that belong
// to the page, front first, and pressing one only ever opens a page.
// Something playing shows its picture, with bars moving over it while it
// plays, what plays and where (notification-bar-playing.tsx). Sanctum's
// own items, its apps starting and its update, say how far they have come
// (notification-bar-sanctum.tsx). A washing machine, a dryer or a
// dishwasher says how long it has run, then that it has finished
// (notification-bar-machine.tsx). Several items share the tab, which then
// opens them as a list, its surface growing out of the tab's
// (notification-bar-list.tsx). A shared stream also opens the list, with a
// row for each player. Every veil covers it, as it covers the page; the
// list's own veil is the one under it.

/** Whether the bar has something to show on a page. */
export function hasBarItem(
  items: readonly NotificationBarItem[],
  page: BarPage,
): boolean {
  return items.some((item) => isShownOn(item, page));
}

// How long the tab takes to sink, which keeps what it showed meanwhile.
const sinkMs = 300;
// How long the list takes to close back into the tab, whose own surface
// then returns: --bar-closing in notification-bar.css.
const closeMs = 520;

export function NotificationBar(props: {
  items: readonly NotificationBarItem[];
  page: BarPage;
  isPlace: boolean;
  isVeiled: boolean;
  /** Opens a player's or a machine's page. */
  open: (tile: Tile) => void;
  /** Opens Updates in Settings → System. */
  openUpdates: () => void;
  /** Opens Settings → Apps. */
  openApps: () => void;
}) {
  const { language, words } = useWords(notificationBarWords);
  const { devices, tiles, places } = useHomeDevices();
  const rooms = places?.rooms ?? [];
  // A machine's minutes count on with its tile, which the tiles' clock
  // draws afresh each minute while one runs.
  const now = Date.now();
  const views: BarView[] = props.items
    .filter((item) => isShownOn(item, props.page))
    .flatMap((item): BarView | [] => {
      switch (item.kind) {
        case "playing":
          return playingView(
            item,
            { devices, tiles, rooms, language },
            props.page,
            words,
          );
        case "machine":
          return machineView(item, devices, words, now) ?? [];
        default:
          return sanctumView(item, language, words);
      }
    });
  const [view] = views;

  // What it showed stays while it sinks. The views are built afresh each
  // draw, so what they show is what counts.
  const [kept, setKept] = useState<readonly BarView[]>(views);
  const viewsKey = JSON.stringify(views);
  useEffect(() => {
    if (views.length > 0) {
      setKept(views);
      return;
    }
    const gone = setTimeout(() => setKept([]), sinkMs);
    return () => clearTimeout(gone);
  }, [viewsKey]);
  const shown = views.length > 0 ? views : kept;
  const isSeveral = shown.length > 1;
  // The list's rows: one an item, or one each player of an item that
  // several play. With two or more, the whole bar opens them.
  const rows = rowsOf(shown);
  const opensList = rows.length > 1;

  // Pressing an item opens its page; something playing waits for its
  // player's tile.
  const pressOf = (each: BarView) => {
    if (each.kind === "sanctum") {
      return each.opens === "apps" ? props.openApps : props.openUpdates;
    }
    if (each.kind === "machine") {
      const tile = machineTile(each, tiles);
      if (!tile) return undefined;
      return () => {
        props.open(tile);
        // Someone has seen that it finished, on every screen.
        if (each.isFinished) void markMachineSeen(each.id);
      };
    }
    const opens = each.opens;
    const tile =
      opens &&
      tiles.find(
        (one) =>
          one.kind === "media" &&
          one.deviceId === opens.device &&
          one.capabilityId === opens.capability,
      );
    return tile ? () => props.open(tile) : undefined;
  };

  // The list is open on the page it was opened on, while there are still
  // several rows and nothing covers the bar.
  const pageKey = JSON.stringify(props.page);
  const [openOn, setOpenOn] = useState<string | null>(null);
  const isOpen =
    openOn === pageKey && rowsOf(views).length > 1 && !props.isVeiled;
  if (openOn !== null && !isOpen) setOpenOn(null);
  const listId = useId();
  const barRef = useRef<HTMLElement>(null);
  const tabRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // The list's surface draws the tab from the moment it opens until it has
  // closed back into it.
  const [isMorphing, setMorphing] = useState(false);
  if (isOpen && !isMorphing) setMorphing(true);
  useEffect(() => {
    if (isOpen || !isMorphing) return;
    const closed = setTimeout(() => setMorphing(false), closeMs);
    return () => clearTimeout(closed);
  }, [isOpen, isMorphing]);

  // The surface grows from the tab's size and place to the list's, which
  // the stylesheet learns here whenever either changes size.
  useEffect(() => {
    const bar = barRef.current;
    const tab = tabRef.current;
    const list = listRef.current;
    if (!opensList || !bar || !tab || !list) return;
    if (typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const width = list.offsetWidth;
      const height = list.offsetHeight;
      if (width === 0 || height === 0) return;
      const set = (name: string, value: string) =>
        bar.style.setProperty(name, value);
      set("--bar-shift-x", `${(width - tab.offsetWidth) / 2}px`);
      set("--bar-shift-y", `${height - tab.offsetHeight}px`);
      set("--bar-scale-x", `${tab.offsetWidth / width}`);
      set("--bar-scale-y", `${tab.offsetHeight / height}`);
    };
    const sizes = new ResizeObserver(measure);
    sizes.observe(tab);
    sizes.observe(list);
    return () => sizes.disconnect();
  }, [opensList]);
  // A keyboard opens the list onto its first row. When it closes, focus
  // inside returns to the tab unless a veil covers it.
  const focusList = useRef(false);
  const close = () => setOpenOn(null);
  useEffect(() => {
    if (!isOpen) return;
    const list = listRef.current;
    if (focusList.current) {
      focusList.current = false;
      list?.querySelector<HTMLElement>("button")?.focus();
    }
    // Remember focus before rows can unmount and the browser drops it to
    // the body. A later focus elsewhere belongs to that control instead.
    let hadFocus = list?.contains(document.activeElement) ?? false;
    const onFocus = () => {
      hadFocus = list?.contains(document.activeElement) ?? false;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      close();
    };
    document.addEventListener("focusin", onFocus);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("keydown", onKey);
      if (!hadFocus) return;
      requestAnimationFrame(() => {
        const tab = tabRef.current;
        if (
          tab &&
          !tab.closest("[inert]") &&
          (document.activeElement === document.body ||
            list?.contains(document.activeElement))
        ) {
          tab.focus();
        }
      });
    };
  }, [isOpen]);

  const label =
    shown.length === 0
      ? undefined
      : isSeveral
        ? words.several(shown.map((each) => labelOf(each, words)))
        : opensList
          ? words.showPlayers(labelOf(shown[0]!, words))
          : labelOf(shown[0]!, words);
  const press = !view
    ? undefined
    : opensList
      ? (event: MouseEvent) => {
          // A click from a key has no pointer, and so no count of clicks.
          focusList.current = event.detail === 0;
          setOpenOn(pageKey);
        }
      : pressOf(view);

  // A screen reader hears each new item at the front once, and each step
  // of Sanctum's own as it comes, though not every count or share along
  // the way. A failed update it hears at once, wherever it stands on the
  // bar. Keep the live regions outside the inert bar so it can hear an
  // item as soon as the veil lifts.
  const urgent = views.find((each) => each.kind === "sanctum" && each.isUrgent);
  const heard = useHeardItem(
    view === urgent ? undefined : view,
    props.isVeiled,
    words,
  );
  const heardUrgent = useHeardItem(urgent, props.isVeiled, words);

  const [front] = shown;
  return (
    <>
      <span lang={language} className="sr-only" aria-live="polite">
        <span key={heard.key}>{heard.label}</span>
      </span>
      <span lang={language} className="sr-only" aria-live="assertive">
        <span key={heardUrgent.key}>{heardUrgent.label}</span>
      </span>
      {opensList && (
        <BarVeil rows={rows.length} isOpen={isOpen} close={() => close()} />
      )}
      {/* Dark on every page, as Carbon is by day, and in dark glass over a
          place. */}
      <section
        ref={barRef}
        lang={language}
        aria-label={words.bar}
        className="notification-bar"
        data-mode="evening"
        data-glass={props.isPlace ? "" : undefined}
        inert={props.isVeiled}
      >
        {front && (
          <Button
            ref={tabRef}
            type="button"
            variant="notification"
            size="notification"
            aria-label={label}
            aria-expanded={opensList ? isOpen : undefined}
            aria-controls={opensList ? listId : undefined}
            className="notification-bar-tab"
            data-glass={props.isPlace ? "" : undefined}
            data-leaving={views.length > 0 ? undefined : ""}
            data-open={isOpen ? "" : undefined}
            data-morph={opensList && isMorphing ? "" : undefined}
            inert={isOpen}
            aria-disabled={press ? undefined : true}
            tabIndex={press ? undefined : -1}
            onClick={press}
          >
            <span
              key={isSeveral ? "several" : front.id}
              className="notification-bar-tab-content flex min-w-0 animate-in items-center gap-2.5 fade-in duration-300"
            >
              {isSeveral ? (
                <SeveralContent views={shown} />
              ) : (
                <BarContent view={front} layout="bar" />
              )}
            </span>
          </Button>
        )}
        {opensList && (
          <BarList
            id={listId}
            listRef={listRef}
            views={rows}
            isOpen={isOpen}
            isMorphing={isMorphing}
            isLeaving={views.length === 0}
            label={words.list}
            words={words}
            isGlass={props.isPlace}
            pressOf={pressOf}
            close={() => close()}
          />
        )}
      </section>
    </>
  );
}

// Each live region remembers its own item, including across a veil.
function useHeardItem(
  told: BarView | undefined,
  isVeiled: boolean,
  words: Parameters<typeof labelOf>[1],
) {
  // Each step of Sanctum's own, and a machine's Finished, is heard anew.
  const key =
    told &&
    (told.kind === "sanctum"
      ? `${told.id}:${told.mark}`
      : told.kind === "machine"
        ? `${told.id}:${told.isFinished}`
        : told.id);
  const label = told && labelOf(told, words);
  const [heard, setHeard] = useState({ key: "", label: "" });
  if (!isVeiled && told && key !== heard.key && label) {
    setHeard({ key: key!, label });
  } else if (!told && heard.key) {
    setHeard({ key: "", label: "" });
  } else if (isVeiled && heard.label) {
    setHeard({ ...heard, label: "" });
  }
  return heard;
}
