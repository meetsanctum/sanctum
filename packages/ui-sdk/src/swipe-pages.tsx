import { cn } from "cn";
import type { LucideIcon } from "lucide-react";
import {
  createContext,
  startTransition,
  useContext,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { ScrollArea } from "./components/ui/scroll-area";
import { isMotionReduced } from "./reduce-motion";

// Pages side by side: a finger swipes between them, and so does a mouse;
// along the bottom a tab for each, an icon with a dot under the current one,
// which a click or the arrow keys change too. One page has no tabs. They
// fill their parent's height, an overlay's glass edge to edge, each page in
// the middle of the room above the tabs, and only a page taller than that
// room scrolls, on its own. Tabs too many for the width scroll sideways,
// fading out at the sides, and the current one is always in view.

// How far a press moves before it is a swipe, and how far a swipe goes to
// turn the page, in px.
const swipeAfter = 10;
const turnAfter = 60;
// How long the pages slide to their places, in ms, and how: their
// duration-300 and ease-[cubic-bezier(0.22,1,0.36,1)].
const slide = 300;
const slideEase = "cubic-bezier(0.22,1,0.36,1)";
// How far the tabs fade out at the sides, and the room kept for it either
// side of them, in px.
const tabsFade = 24;

export type SwipePage = {
  id: string;
  label: string;
  /** The label's language when it differs from the surrounding page. */
  labelLang?: string;
  icon: LucideIcon;
  content: ReactNode;
  /** Shown faded, as an offline light's controls are. */
  muted?: boolean;
};

const SwipePageSelected = createContext(true);

/** Whether the page this is on is the one on show, or true outside SwipePages. */
export function useSwipePageSelected(): boolean {
  return useContext(SwipePageSelected);
}

// Each page scrolls on its own, its thumb showing only while it scrolls.
// Radix sizes the box inside the viewport to its content; it fills the
// viewport at least, so a short page sits in the middle. What scrolls past
// the top or bottom fades out over 40 px, as the pages' sides do, which a
// page's own room hides at either end: 24 px around it and its content's
// 16. Its size is a container's, so a page can fit what it holds to the
// height it is given (`cqh`).
const pageScroll = cn(
  "@container-size h-full",
  "[&>[data-slot=scroll-area-viewport]>div]:flex! [&>[data-slot=scroll-area-viewport]>div]:min-h-full",
  "[&>[data-slot=scroll-area-viewport]]:[mask-image:linear-gradient(to_bottom,transparent,black_40px,black_calc(100%-40px),transparent)] reduce-effects:[&>[data-slot=scroll-area-viewport]]:[mask-image:none]",
);

type Swipe = {
  pointerId: number;
  x: number;
  y: number;
  active: boolean;
  /** How far the last move went sideways. */
  across: number;
};

function applyDragStyle(section: HTMLElement, offset: number | null) {
  section.style.translate = offset === null ? "" : `${offset}px`;
  section.style.transition = offset === null ? "" : "none";
  section.style.willChange = offset === null ? "" : "transform";
}

export function SwipePages(props: {
  label: string;
  pages: SwipePage[];
  /** The page it opens on, by its id: the first unless said. */
  initial?: string;
  /** The page on show, including when it first opens, told in a transition once the pages start to slide. */
  onPageChange?: (id: string) => void;
  /**
   * A page to show as its tab's press would, each time a new one is given,
   * as a link on another page asks: focus goes to its tab.
   */
  show?: { id: string };
}) {
  const { pages } = props;
  const parentPageSelected = useSwipePageSelected();
  const [chosen, setChosen] = useState(() => {
    const index = Math.max(
      0,
      pages.findIndex((each) => each.id === props.initial),
    );
    return { id: pages[index]?.id, index };
  });
  // A capability or an app can add or remove pages while the detail is open.
  const selectedIndex = pages.findIndex((each) => each.id === chosen.id);
  const page =
    selectedIndex >= 0
      ? selectedIndex
      : Math.min(chosen.index, pages.length - 1);
  const swipe = useRef<Swipe | null>(null);
  // A swipe moves the pages straight away, by each page's own style, for
  // each move of the finger: drawing them again, or a value or selector
  // reaching every element on every page, would have a weak device look
  // at all of them again each time. While a finger moves them each page
  // is a layer of its own, so the device moves what it drew; when it lets
  // go they slide to their places.
  const cell = useRef<HTMLDivElement>(null);
  const sections = useRef<(HTMLElement | null)[]>([]);
  const dragOffset = useRef<number | null>(null);
  // Under Reduce motion the pages change in place, but those a finger or a
  // mouse swiped slide on to their places when it lets go, as its own
  // movement carried on: stopping them where it left them would have the
  // page jump.
  const glide = useRef<ReturnType<typeof setTimeout>>(undefined);
  const endGlide = () => {
    clearTimeout(glide.current);
    glide.current = undefined;
    for (const section of sections.current) {
      if (section) section.style.transition = "";
    }
  };
  useEffect(() => () => clearTimeout(glide.current), []);
  const follow = (dx: number | null) => {
    if (glide.current !== undefined) endGlide();
    dragOffset.current = dx;
    const element = cell.current;
    if (!element) return;
    if (dx === null) delete element.dataset.swiping;
    else element.dataset.swiping = "";
    for (const section of sections.current) {
      if (section) applyDragStyle(section, dx);
    }
  };
  const swiped = useRef(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabRow = useRef<HTMLDivElement>(null);
  const id = useId();
  const pageId = pages[page]?.id;
  const announcePage = useEffectEvent((id: string) => props.onPageChange?.(id));
  // The page on show draws at once, and the others once it has painted,
  // so what opens draws only what is seen first: on a slow tablet a
  // device's history and activity cost as much as the rest together.
  const [drawsAll, setDrawsAll] = useState(false);
  // The page the pages slide away from stays reachable until they have
  // slid, while the one they slide to is reachable at once, so a tap on it
  // lands there: making a page unreachable has every element on it looked
  // at again, which on a slow device would hold the slide back.
  const [leaving, setLeaving] = useState<string>();
  useEffect(() => {
    if (leaving === undefined) return;
    const later = setTimeout(() => setLeaving(undefined), slide);
    return () => clearTimeout(later);
  }, [leaving, page]);
  // A swipe under way, and the slide back or on once it lets go: the pages
  // fade at their sides only while they move, so a page that reaches the
  // sides, such as a picture edge to edge, shows whole once it is still.
  const [moving, setMoving] = useState(false);
  const stillAgain = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(stillAgain.current), []);
  const setPage = (index: number) => {
    if (index !== page) {
      setDrawsAll(true);
      const slides = !isMotionReduced() || glide.current !== undefined;
      setLeaving(slides ? pages[page]?.id : undefined);
    }
    setChosen({ id: pages[index]?.id, index });
  };
  const selectTab = (index: number) => {
    if (glide.current !== undefined) endGlide();
    setPage(index);
  };
  const showAsked = useEffectEvent((id: string) => {
    const index = pages.findIndex((each) => each.id === id);
    if (index < 0) return;
    selectTab(index);
    tabs.current[index]?.focus();
  });
  useEffect(() => {
    if (props.show) showAsked(props.show.id);
  }, [props.show]);
  useEffect(() => {
    if (drawsAll) return;
    let later: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      later = setTimeout(() => setDrawsAll(true));
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(later);
    };
  }, [drawsAll]);

  // What the page change starts around the pages, such as a device's
  // detail taking the page's colour, waits while they slide, so a slow
  // device starts sliding them at once.
  useEffect(() => {
    if (pageId !== undefined) startTransition(() => announcePage(pageId));
  }, [pageId]);

  // The current tab scrolls into view, clear of the fade, however the page
  // was chosen: a swipe, a click or a key. Only tabs too many for the width
  // are measured for it, as the row's size says when it changes: measuring
  // as the page changes would have a slow device lay the detail out before
  // the pages start to slide.
  const tabsOverflow = useRef(false);
  const showTab = useEffectEvent(() => {
    const row = tabRow.current;
    const tab = tabs.current[page];
    if (!row || !tab || !tabsOverflow.current) return;
    const start = tab.offsetLeft - tabsFade;
    const end = tab.offsetLeft + tab.offsetWidth + tabsFade;
    if (start < row.scrollLeft) row.scrollLeft = start;
    else if (end > row.scrollLeft + row.clientWidth) {
      row.scrollLeft = end - row.clientWidth;
    }
  });
  useEffect(() => showTab(), [page]);
  const hasTabs = pages.length > 1;
  useEffect(() => {
    const row = tabRow.current;
    if (!hasTabs || !row) return;
    // Without a way to hear of the row's size, every page change measures.
    if (typeof ResizeObserver === "undefined") {
      tabsOverflow.current = true;
      showTab();
      return;
    }
    const resized = new ResizeObserver(() => {
      tabsOverflow.current = row.scrollWidth > row.clientWidth;
      showTab();
    });
    resized.observe(row);
    if (row.firstElementChild) resized.observe(row.firstElementChild);
    return () => resized.disconnect();
  }, [hasTabs]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.isPrimary === false) return;
    swiped.current = false;
    // The scrollbar owns its drag and capture until release, even when
    // the pointer moves sideways off its track.
    if (
      event.target instanceof Element &&
      event.target.closest("[data-slot=scroll-area-scrollbar]")
    )
      return;
    if (pages.length < 2 || event.button !== 0) {
      return;
    }
    swipe.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      active: false,
      across: 0,
    };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const at = swipe.current;
    if (!at || at.pointerId !== event.pointerId) return;
    const across = event.clientX - at.x;
    const down = event.clientY - at.y;
    if (!at.active) {
      // A mostly vertical move scrolls the page instead.
      if (Math.abs(down) > swipeAfter && Math.abs(down) > Math.abs(across)) {
        swipe.current = null;
        swiped.current = true;
        return;
      }
      if (Math.abs(across) < swipeAfter) return;
      at.active = true;
      swiped.current = true;
      setDrawsAll(true);
      clearTimeout(stillAgain.current);
      setMoving(true);
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    at.across = across;
    // Past the first or last page it follows a third as far.
    const edge =
      (page === 0 && across > 0) || (page === pages.length - 1 && across < 0);
    follow(edge ? across / 3 : across);
  };
  const finish = (at: Swipe, across: number) => {
    swipe.current = null;
    if (!at.active) return;
    follow(null);
    stillAgain.current = setTimeout(() => setMoving(false), slide);
    if (isMotionReduced()) {
      for (const section of sections.current) {
        if (!section) continue;
        section.style.transition = ["transform", "translate"]
          .map((property) => `${property} ${slide}ms ${slideEase}`)
          .join(", ");
      }
      glide.current = setTimeout(endGlide, slide);
    }
    if (across < -turnAfter) setPage(Math.min(pages.length - 1, page + 1));
    else if (across > turnAfter) setPage(Math.max(0, page - 1));
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const at = swipe.current;
    if (!at || at.pointerId !== event.pointerId) return;
    finish(at, event.clientX - at.x);
  };
  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    const at = swipe.current;
    if (at?.pointerId !== event.pointerId) return;
    // A vertical move has already left the swipe to scrolling, so a cancel
    // once it is under way comes from around the page, such as a host app
    // that reports a lifted finger as cancelled: it ends where the last
    // move left it.
    finish(at, at.across);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const next =
      event.key === "ArrowLeft"
        ? page - 1
        : event.key === "ArrowRight"
          ? page + 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? pages.length - 1
              : null;
    if (next === null || next < 0 || next >= pages.length) return;
    event.preventDefault();
    selectTab(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerLeave={(event) => {
          // Before capture starts, the mouse can release outside the pages.
          if (
            swipe.current?.pointerId === event.pointerId &&
            !swipe.current.active
          ) {
            swipe.current = null;
          }
        }}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onLostPointerCapture={(event) => {
          // A finger's press holds an implicit capture on what it touched,
          // which ends with a lostpointercapture bubbling up here when the
          // swipe takes capture: only the pages' own loss ends the swipe.
          if (event.target === event.currentTarget) onPointerCancel(event);
        }}
        onClickCapture={(event) => {
          // A swipe that ends over a button does not press it.
          const moved = swiped.current;
          swiped.current = false;
          if (!moved || event.detail === 0) return;
          event.stopPropagation();
          event.preventDefault();
        }}
        // The pages span their parent and fade out over their last 40 px at
        // the sides as they move aside, so the one on show, its content well
        // inside, is never faded, and once they are still they don't fade.
        className={cn(
          "min-h-0 flex-1 overflow-hidden [touch-action:pan-y]",
          pages.length > 1 &&
            (moving || leaving !== undefined) &&
            "[mask-image:linear-gradient(to_right,transparent,black_40px,black_calc(100%-40px),transparent)] reduce-effects:[mask-image:none]",
        )}
      >
        {/* The pages share one cell, the room above the tabs, each moved
            aside by its distance from the page on show, and a swipe moves
            them all by its own. */}
        <div
          ref={cell}
          data-slot="swipe-pages-grid"
          className="grid h-full grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)]"
        >
          {pages.map((each, index) => (
            <section
              key={each.id}
              ref={(element) => {
                sections.current[index] = element;
                if (element && dragOffset.current !== null) {
                  applyDragStyle(element, dragOffset.current);
                }
              }}
              id={`${id}-${each.id}`}
              data-slot="swipe-page"
              // The page on show, even while the one it replaced slides
              // away; an overlay keeps a column round its content.
              data-current={index === page ? "" : undefined}
              role={pages.length > 1 ? "tabpanel" : undefined}
              aria-label={
                pages.length > 1 || each.labelLang ? undefined : each.label
              }
              aria-labelledby={
                pages.length > 1 || each.labelLang
                  ? `${id}-${each.id}-tab`
                  : undefined
              }
              // Only the page on show can be reached, and the one left
              // until the pages have slid.
              inert={index !== page && each.id !== leaving}
              style={{
                transform: `translateX(${(index - page) * 100}%)`,
              }}
              className="col-start-1 row-start-1 min-h-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
            >
              {pages.length === 1 && each.labelLang && (
                <span hidden id={`${id}-${each.id}-tab`} lang={each.labelLang}>
                  {each.label}
                </span>
              )}
              {(drawsAll || index === page) && (
                <ScrollArea type="scroll" className={pageScroll}>
                  <div className="flex min-w-0 flex-1 flex-col items-center justify-center ps-[calc(24px+env(safe-area-inset-left))] pe-[calc(24px+env(safe-area-inset-right))] py-6 sm:ps-[calc(48px+env(safe-area-inset-left))] sm:pe-[calc(48px+env(safe-area-inset-right))]">
                    {/* Centred, with 16 px of its own around it, and no
                        wider than the room, so a page that can narrow does;
                        one that can't overflows both sides alike. */}
                    <div
                      data-slot="swipe-page-content"
                      data-muted={each.muted ? "" : undefined}
                      className="flex max-w-full flex-col items-center p-4 data-muted:opacity-50"
                    >
                      <SwipePageSelected.Provider
                        value={parentPageSelected && index === page}
                      >
                        {each.content}
                      </SwipePageSelected.Provider>
                    </div>
                  </div>
                </ScrollArea>
              )}
            </section>
          ))}
        </div>
      </div>
      {pages.length > 1 && (
        <div
          ref={tabRow}
          data-slot="swipe-pages-tab-row"
          className="relative shrink-0 overflow-x-auto pt-2 pb-[calc(24px+env(safe-area-inset-bottom))] [mask-image:linear-gradient(to_right,transparent,black_24px,black_calc(100%-24px),transparent)] reduce-effects:[mask-image:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div
            role="tablist"
            data-slot="swipe-pages-tabs"
            aria-label={props.label}
            onKeyDown={onKeyDown}
            // Centred while they fit; from the start once they don't.
            className="mx-auto flex w-max gap-5 px-6"
          >
            {pages.map((each, index) => {
              const Icon = each.icon;
              const current = index === page;
              return (
                <button
                  key={each.id}
                  ref={(element) => {
                    tabs.current[index] = element;
                  }}
                  type="button"
                  role="tab"
                  id={`${id}-${each.id}-tab`}
                  aria-label={each.label}
                  lang={each.labelLang}
                  aria-selected={current}
                  aria-controls={`${id}-${each.id}`}
                  tabIndex={current ? 0 : -1}
                  onClick={() => selectTab(index)}
                  className="group relative grid size-11 place-items-center rounded-full text-white/45 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 aria-selected:text-white"
                >
                  <Icon aria-hidden="true" className="size-5" />
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-current opacity-0 transition-opacity group-aria-selected:opacity-100"
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
