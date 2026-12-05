import type { Language } from "@meetsanctum/app-sdk";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { ChevronLeft } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

import { shellWords } from "./shell-words";
import { VeilGlass, type VeilTint } from "./veil";

// An overlay: the veil's frosted Carbon glass over the whole screen, the top bar too,
// with a header along its top and its pages (SwipePages) filling the rest,
// each in the middle of the room above their tabs, and a footer under them
// that stays put while they scroll. The header holds what it
// leads with, such as a device's Add to Home, the title, the line under it
// and Done, centred on the top bar's row, and in the desktop app on macOS
// moves the window between them (styles.css). The traffic lights hide until
// the overlay has gone (src/sidebar-state.ts), so nothing pushes what it
// leads with aside. A click or tap on the glass closes it, as Done and
// Escape do, but only well to the side of the page on show: a column from
// the header down to the tabs, the page's content and 96 px either side of
// it, keeps it open, and so do the row of tabs, a scrollbar and the footer.
// One that starts or ends on them does not close it either, so a slider let
// go outside it leaves it open.
// Escape leaves a chart's pin first (data-pinned, which the chart clears),
// then closes it. Focus goes back to what opened it. It fades in and out, and under Reduce
// effects appears and goes at once: on a slow device the fade drew the
// whole window over again for each of its frames.

// A press on these keeps the overlay open; the pages around them span the
// glass.
const content =
  "[data-slot=swipe-page-content], [data-slot=swipe-pages-tab-row], [data-slot=scroll-area-scrollbar], [data-slot=overlay-content], [data-slot=overlay-footer]";

// The page on show, whose content's column keeps the overlay open.
const shownPage = "[data-slot=swipe-page][data-current]";

// The room either side of a page's content that keeps the overlay open, so
// a click that just misses a narrow control, such as a volume rocker, does
// not close it. It follows the content's width: a switch's button keeps a
// narrow column, a list of activity a wide one.
const besideContent = 96;

// Where what is left of the glass either side of the column is narrower
// than this, as on a phone, only Done and Escape close the overlay.
const leastToClose = 48;

// Inside the overlay's content, which stays until its fade out has ended, so
// this says when it is really gone rather than when it starts to go.
function WhileCovering(props: { onCovering: (covering: boolean) => void }) {
  const { onCovering } = props;
  useEffect(() => {
    onCovering(true);
    return () => onCovering(false);
  }, [onCovering]);
  return null;
}

// While a modal dialog is open Radix turns pointer events off on <body>,
// so nothing outside it takes a press. Every element inherits that, so the
// whole screen behind would be styled again as an overlay opened and again
// as it went. The container keeps pointer events itself while any overlay's
// content is there (data-holds-pointer, shell-frame.css), with a barrier
// under the veil to catch presses if a modal menu takes over. Set
// from inside the content, which Radix's own layer contains: it is set
// before Radix turns them off and cleared after it turns them back on.
const holding = new WeakMap<HTMLElement, number>();
function HoldsPointer(props: { container: HTMLElement | null }) {
  const { container } = props;
  useEffect(() => {
    if (!container) return;
    holding.set(container, (holding.get(container) ?? 0) + 1);
    container.dataset.holdsPointer = "";
    return () => {
      const left = (holding.get(container) ?? 1) - 1;
      holding.set(container, left);
      if (left === 0) delete container.dataset.holdsPointer;
    };
  }, [container]);
  return null;
}

// The overlays open over a container, which says it is covered while any
// is (data-covered, shell-frame.css), from as one opens until as it starts
// to go.
const openOver = new WeakMap<HTMLElement, number>();
function useCovers(container: HTMLElement | null, open: boolean) {
  useLayoutEffect(() => {
    if (!container || !open) return;
    openOver.set(container, (openOver.get(container) ?? 0) + 1);
    container.dataset.covered = "";
    return () => {
      const left = (openOver.get(container) ?? 1) - 1;
      openOver.set(container, left);
      if (left === 0) delete container.dataset.covered;
    };
  }, [container, open]);
}

/** How the header's Back shows, as the room it has allows. */
export type BackShows = "page" | "back" | "chevron";

/**
 * The widths of a header's parts, unclipped, as they would be laid out: the
 * room between its padding, the gap between its columns, and Back's for
 * each way it shows with words.
 */
export type HeaderWidths = {
  room: number;
  gap: number;
  title: number;
  done: number;
  back: Record<Exclude<BackShows, "chevron">, number>;
};

/**
 * How Back shows so the title fits whole, centred between sides as wide as
 * the wider of Back and Done: named for its page, then "Back", then its
 * chevron alone. Where even the chevron leaves too little, the header's grid
 * moves the title off centre, and it ends in an ellipsis only if that is
 * too little too.
 */
export function fitBack(widths: HeaderWidths): BackShows {
  const fits = (back: number) =>
    widths.title + 2 * widths.gap + 2 * Math.max(back, widths.done) <=
    widths.room;
  if (fits(widths.back.page)) return "page";
  if (fits(widths.back.back)) return "back";
  return "chevron";
}

type OverlayBack = {
  to: string;
  onBack: () => void;
  ref?: Ref<HTMLButtonElement>;
};

type OverlayLeading =
  | {
      /** What the header starts with, opposite Done. */
      leading?: ReactNode;
      back?: never;
    }
  | {
      leading?: never;
      /**
       * The way back to the page it is named for. Where the header has too
       * little room, it says "Back", then shows its chevron alone.
       */
      back: OverlayBack;
    };

const titleType = "text-xl leading-7 font-normal";

function OverlayBackButton({ children, ...props }: ComponentProps<"button">) {
  return (
    <Button
      {...props}
      variant="outline"
      size={children == null ? "bar" : "back"}
    >
      <ChevronLeft data-icon="inline-start" aria-hidden="true" />
      {children}
    </Button>
  );
}

type OverlayProps = {
  container: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  /** Lets an inline editor handle Escape before the overlay closes. */
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  /** Says it has come over the window, or has gone, its fade out ended. */
  onCovering: (covering: boolean) => void;
  title: string;
  titleLang?: Language;
  /** Before the title, such as an app's icon. */
  titleIcon?: ReactNode;
  /** What takes focus as it opens, in place of its first button. */
  initialFocus?: RefObject<HTMLElement | null>;
  /** The line under the title, in Silver. */
  subtitle?: ReactNode;
  /** Uses the primary button style when closing is the main action. */
  isDonePrimary?: boolean;
  /** Under the pages, along the bottom, however far they scroll. */
  footer?: ReactNode;
  /** What the veil's glass turns towards, such as what a player plays. */
  tint?: VeilTint | null;
  /**
   * A panel along its start edge, beside the header and the pages, such as
   * the chat's conversations: the overlay makes room for it from 640 px
   * wide, and on a narrower screen it covers them. Null while it's hidden.
   */
  aside?: ReactNode;
  children: ReactNode;
} & OverlayLeading;

export function Overlay(props: OverlayProps) {
  const { onClose } = props;
  const { language, words } = useWords(shellWords);
  useCovers(props.container, props.open);
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [backShows, setBackShows] = useState<BackShows>("page");
  const backTo = props.back?.to;
  // Measured as the header is laid out and each time its size changes,
  // never while it stays as it is: how Back shows, and the header's height
  // on the glass (`--overlay-header`), so a page can line up with what lies
  // behind the header, such as a picture edge to edge in its backdrop.
  useLayoutEffect(() => {
    const element = header;
    if (!element) return;
    const measure = () => {
      element.parentElement?.style.setProperty(
        "--overlay-header",
        `${element.offsetHeight}px`,
      );
      if (backTo === undefined) return;
      const style = getComputedStyle(element);
      const width = (part: string) =>
        element.querySelector(`[data-measure=${part}]`)?.getBoundingClientRect()
          .width ?? 0;
      setBackShows(
        fitBack({
          room:
            element.clientWidth -
            (parseFloat(style.paddingInlineStart) || 0) -
            (parseFloat(style.paddingInlineEnd) || 0),
          gap: parseFloat(style.columnGap) || 0,
          title: width("title"),
          done: width("done"),
          back: { page: width("back-page"), back: width("back-word") },
        }),
      );
    };
    measure();
    let isMeasuring = true;
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(element);
    // The title and labels widen as Inter replaces the fallback font.
    void document.fonts?.ready.then(() => {
      if (isMeasuring) measure();
    });
    return () => {
      isMeasuring = false;
      observer?.disconnect();
    };
  }, [header, backTo, props.title, language, props.open]);
  const opener = useRef<HTMLElement | null>(null);
  const glass = useRef<HTMLDivElement>(null);
  // Whether the press now under way started, and so far ended, on the
  // glass.
  const fromGlass = useRef(false);
  // Whether a press at x on this target closes the overlay: on the glass,
  // on nothing that keeps it open, and to the side of the page's column.
  const onGlass = (target: EventTarget | null, x: number) => {
    const around = glass.current;
    if (
      !(target instanceof Element) ||
      !around?.contains(target) ||
      target.closest(content) !== null
    )
      return false;
    const page = around.querySelector(shownPage);
    const shown = page?.querySelector("[data-slot=swipe-page-content]");
    const grid = page?.closest("[data-slot=swipe-pages-grid]");
    if (!page || !shown || !grid) return true;
    const room = around.getBoundingClientRect();
    const bounds = shown.getBoundingClientRect();
    // The page and its content slide together. Keep the column where the
    // page rests in the grid.
    const slide =
      page.getBoundingClientRect().left - grid.getBoundingClientRect().left;
    const start = bounds.left - slide - besideContent;
    const end = bounds.right - slide + besideContent;
    if (start - room.left < leastToClose || room.right - end < leastToClose)
      return false;
    return x < start || x > end;
  };

  return (
    <DialogPrimitive.Root
      open={props.open}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPrimitive.Portal container={props.container}>
        <DialogPrimitive.Content
          asChild
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (
              event.target instanceof Element &&
              event.target.closest("[data-pinned]")
            ) {
              event.preventDefault();
              return;
            }
            props.onEscapeKeyDown?.(event);
          }}
          onOpenAutoFocus={(event) => {
            opener.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
            const first = props.initialFocus?.current;
            if (first) {
              event.preventDefault();
              first.focus();
            }
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            opener.current?.focus();
          }}
        >
          {/* The veil's glass, in Evening over a page in either mode. Over
              the top bar, whose strip on macOS would otherwise still move
              the window under the overlay; its header moves it instead. */}
          <VeilGlass
            tint={props.tint}
            className={`overlay z-10 flex flex-col outline-none [-webkit-app-region:no-drag] animation-duration-200 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0 reduce-effects:data-open:animate-none reduce-effects:data-closed:animate-none ${props.aside ? "sm:ps-70" : ""}`}
          >
            <WhileCovering onCovering={props.onCovering} />
            <HoldsPointer container={props.container} />
            {props.aside}
            {/* Its sides keep their buttons' width, and the title takes what
              is left, ending in an ellipsis where it does not fit. A Back
              gives up its words before the title does (fitBack). It is
              centred on the top bar's row, which a phone's has higher. */}
            {/* Behind the header and the pages, edge to edge at the top:
                what a page puts there of its own, such as Playing's picture
                on a narrow or upright screen. */}
            <div
              data-slot="overlay-backdrop"
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0"
            />
            <header
              ref={setHeader}
              className="overlay-header relative grid shrink-0 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-3 ps-[calc(24px+env(safe-area-inset-left))] pe-[calc(24px+env(safe-area-inset-right))] pt-[calc(13px+env(safe-area-inset-top))] pb-4 max-sm:pt-[calc(10px+env(safe-area-inset-top))]"
            >
              <div className="flex justify-start">
                {props.back ? (
                  <OverlayBackButton
                    ref={props.back.ref}
                    lang={language}
                    aria-label={words.backTo(props.back.to)}
                    onClick={props.back.onBack}
                  >
                    {backShows === "page"
                      ? props.back.to
                      : backShows === "back"
                        ? words.back
                        : null}
                  </OverlayBackButton>
                ) : (
                  props.leading
                )}
              </div>
              <div className="flex min-w-0 flex-col items-center gap-0.5 text-center">
                {props.titleIcon ? (
                  <div className="flex max-w-full min-w-0 items-center gap-2.5">
                    {props.titleIcon}
                    <DialogPrimitive.Title
                      lang={props.titleLang}
                      className={`m-0 min-w-0 truncate ${titleType}`}
                    >
                      {props.title}
                    </DialogPrimitive.Title>
                  </div>
                ) : (
                  <DialogPrimitive.Title
                    lang={props.titleLang}
                    className={`m-0 max-w-full truncate ${titleType}`}
                  >
                    {props.title}
                  </DialogPrimitive.Title>
                )}
                {props.subtitle && (
                  <p className="m-0 text-[13px] leading-[18px] font-medium text-(--silver)">
                    {props.subtitle}
                  </p>
                )}
              </div>
              <div className="flex justify-end">
                <DialogPrimitive.Close asChild>
                  <Button
                    data-measure="done"
                    lang={language}
                    variant={props.isDonePrimary ? "default" : "outline"}
                  >
                    {words.done}
                  </Button>
                </DialogPrimitive.Close>
              </div>
              {/* What the header's parts would take, unclipped, out of
                  sight, to choose how Back shows. */}
              {props.back && (
                <div
                  aria-hidden="true"
                  inert
                  className="invisible absolute start-0 top-0 size-0 overflow-hidden"
                >
                  <div className="flex w-max">
                    <span
                      data-measure="title"
                      lang={props.titleLang}
                      className={`${titleType} whitespace-nowrap`}
                    >
                      {props.title}
                    </span>
                    <OverlayBackButton
                      data-measure="back-page"
                      tabIndex={-1}
                      lang={language}
                    >
                      {props.back.to}
                    </OverlayBackButton>
                    <OverlayBackButton
                      data-measure="back-word"
                      tabIndex={-1}
                      lang={language}
                    >
                      {words.back}
                    </OverlayBackButton>
                  </div>
                </div>
              )}
            </header>
            <div
              ref={glass}
              data-slot="overlay-glass"
              // In the capture phase, since a slider keeps its presses to
              // itself.
              onPointerDownCapture={(event) => {
                fromGlass.current = onGlass(event.target, event.clientX);
              }}
              onPointerUpCapture={(event) => {
                // A touch stays with where it began, so what is under the
                // finger as it lifts says where it ended.
                const under =
                  document.elementFromPoint?.(event.clientX, event.clientY) ??
                  event.target;
                fromGlass.current &&= onGlass(under, event.clientX);
              }}
              onClick={(event) => {
                const close =
                  fromGlass.current && onGlass(event.target, event.clientX);
                fromGlass.current = false;
                if (close) onClose();
              }}
              className="flex min-h-0 flex-1 flex-col"
            >
              {props.children}
              {props.footer && (
                <div
                  data-slot="overlay-footer"
                  className="shrink-0 ps-[calc(24px+env(safe-area-inset-left))] pe-[calc(24px+env(safe-area-inset-right))] pt-2 pb-[calc(24px+env(safe-area-inset-bottom))]"
                >
                  {props.footer}
                </div>
              )}
            </div>
          </VeilGlass>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
