import { cn } from "cn";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { WindowDragArea } from "./components";

// A veil: frosted glass over the whole screen while it cannot be used,
// saying why calmly and keeping the page in place behind it. Its title is
// read from across the room: one line in the middle of the screen, as wide
// as the screen, in muted White. While something is under way a band of
// light passes over it (src/styles.css), and the line that says more, with
// the one way out, sits centred under it. The title leaves the middle only
// where what is under it would not fit, and the veil scrolls only where even
// that is not enough. It covers the top bar too, since nothing there helps
// meanwhile, and on macOS its top strip still moves the window. It fades in
// after a moment (src/styles.css), so a blip passes unnoticed. The
// connection uses it (src/connection-veil.tsx), and so may anything else
// that holds the whole screen for a while.
//
// Its glass (VeilGlass) is the one look of whatever covers the whole
// screen: a veil, and an overlay such as a device's detail or Add devices
// (src/overlay.tsx), which renders it too. Over a White page it is deeper
// (src/shell-frame.css). Under Reduce effects, which takes its blur away, it
// is solid Carbon. The page behind stays drawn so its sidebar and buttons
// appear as soon as an overlay closes. The glass may take a colour (`tint`),
// such as what a media player plays, laid over its Carbon so the glass turns
// towards it without ceasing to be the veil, or be solid, as a device's
// pages to read closely are, a page rather than something over the page.
export function VeilGlass({
  className,
  tint,
  children,
  ...props
}: ComponentProps<"div"> & { tint?: VeilTint | null }) {
  const layers = useTintLayers(tint ?? null);
  const current = layers.at(-1);
  const solid =
    tint?.kind === "solid" &&
    current?.tint.kind === tint.kind &&
    current.tint.value === tint.value &&
    current.settled;
  return (
    <div
      data-mode="evening"
      {...props}
      data-solid={solid || undefined}
      className={cn(
        "veil-glass fixed inset-0 bg-(--carbon)/60 text-white frosted data-solid:[-webkit-backdrop-filter:none] data-solid:backdrop-filter-none reduce-effects:bg-(--carbon)",
        className,
      )}
    >
      <VeilTint tint={tint ?? null} layers={layers} />
      {children}
    </div>
  );
}

/**
 * What the veil's glass turns towards: one colour, or a field, a small
 * picture of colours (a data: URL) stretched over the whole glass, such as
 * the colours of what a media player plays where they sit in its picture.
 * Either is held dark enough for White text on the glass. Solid covers the
 * glass with one colour whole, such as Carbon.
 */
export type VeilTint = { kind: "colour" | "field" | "solid"; value: string };

/** The veil as a solid Carbon page, as Reduce effects draws it. */
export const solidCarbon: VeilTint = { kind: "solid", value: "var(--carbon)" };

// How long a new tint takes to come in, as the old one goes, in ms.
const tintFadeMs = 600;

type TintLayer = {
  id: number;
  tint: VeilTint;
  fadeIn: boolean;
  settled: boolean;
};

function useTintLayers(tint: VeilTint | null) {
  const [layers, setLayers] = useState<TintLayer[]>(() =>
    tint ? [{ id: 0, tint, fadeIn: false, settled: true }] : [],
  );
  const counter = useRef(0);
  const kind = tint?.kind;
  const value = tint?.value;
  const previous = useRef({ kind, value });
  useEffect(() => {
    if (previous.current.kind === kind && previous.current.value === value) {
      return;
    }
    previous.current = { kind, value };
    const id = ++counter.current;
    setLayers((current) => {
      const kept = current.slice(-1);
      if (kind === undefined || value === undefined) {
        return kept.map((layer) => ({ ...layer, settled: false }));
      }
      return [
        ...kept,
        { id, tint: { kind, value }, fadeIn: true, settled: false },
      ];
    });
    const timer = setTimeout(
      () =>
        setLayers((current) =>
          kind
            ? current.slice(-1).map((layer) => ({ ...layer, settled: true }))
            : [],
        ),
      tintFadeMs + 100,
    );
    return () => clearTimeout(timer);
  }, [kind, value]);
  return layers;
}

// The veil's tint over its Carbon, behind what it holds: a colour at 45%,
// a field at 70%, which spreads its colours thinner and so may lie
// stronger, or a solid colour whole. A new one fades in on a layer of its own as the last fades out,
// by opacity alone, as the shell animates only transform and opacity. A
// field is a still picture with no blur of its own, so it stays under
// Reduce effects, on the solid Carbon.
function VeilTint({
  tint,
  layers,
}: {
  tint: VeilTint | null;
  layers: TintLayer[];
}) {
  return layers.map((layer, index) => {
    const isCurrent = index === layers.length - 1 && tint !== null;
    const isField = layer.tint.kind === "field";
    return (
      <span
        key={layer.id}
        aria-hidden="true"
        data-tint={layer.tint.value}
        className={cn(
          "pointer-events-none absolute inset-0 -z-10 transition-opacity duration-600 reduce-effects:transition-none",
          isCurrent
            ? cn(
                layer.fadeIn &&
                  "animate-in fade-in-0 duration-600 reduce-effects:animate-none",
                isField && "opacity-70",
              )
            : "opacity-0",
        )}
        style={
          isField
            ? {
                backgroundImage: `url("${layer.tint.value}")`,
                backgroundPosition: "center",
                backgroundSize: "100% 100%",
              }
            : layer.tint.kind === "solid"
              ? { background: layer.tint.value }
              : {
                  background: `color-mix(in oklab, ${layer.tint.value} 45%, transparent)`,
                }
        }
      />
    );
  });
}

export function Veil(props: {
  // One line, short enough to stay large on a phone.
  title: string;
  // A line under the title, where the title alone doesn't say enough.
  children?: ReactNode;
  // Something is under way, and the screen comes back by itself.
  busy?: boolean;
  // A way out, at most one primary action.
  action?: ReactNode;
  // The language its words are in.
  lang?: string;
}) {
  const title = useFittedTitle(props.title);
  // The rows above and below the title share what is left equally, so the
  // title stays in the middle until what is under it needs more than half.
  // At line-height 1.2 Inter's line box reaches its descenders, and its
  // middle is the middle of the capitals, as at line-height 1.
  return (
    <VeilGlass lang={props.lang} className="veil z-20 overflow-hidden">
      <WindowDragArea />
      <div
        role="status"
        className="absolute inset-0 grid grid-cols-1 grid-rows-[1fr_auto_1fr] overflow-x-hidden overflow-y-auto pt-[env(safe-area-inset-top)] text-center"
      >
        <div className="row-start-2 px-5 sm:px-10">
          <div
            ref={title}
            className="relative inline-block align-top text-[12vw] leading-[1.2] font-semibold tracking-[-0.022em] whitespace-nowrap"
          >
            <p className="m-0 text-white/40">{props.title}</p>
            {props.busy && (
              <span aria-hidden="true" className="veil-shimmer">
                <span>{props.title}</span>
              </span>
            )}
          </div>
        </div>
        <div className="row-start-3 flex flex-col items-center gap-3 px-5 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] sm:gap-4 sm:px-10 sm:pt-6 sm:pb-[calc(32px+env(safe-area-inset-bottom))]">
          {props.children && (
            <p className="m-0 max-w-[30rem] text-sm text-white/65 sm:text-[17px] sm:leading-[27px]">
              {props.children}
            </p>
          )}
          {props.action && (
            <div aria-live="off" className="flex">
              {props.action}
            </div>
          )}
        </div>
      </div>
    </VeilGlass>
  );
}

// The veil's title on one line as wide as the room between its margins:
// measured at 100 px and scaled to fit, but never taller than half the
// screen, so a short word on a wide, low window leaves room under it. It
// is measured again when the window changes size and once Inter has loaded,
// and only then, so nothing runs while the veil is still. Until it is
// measured, its class sets it from the screen's width.
function useFittedTitle(title: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current;
    const room = element?.parentElement;
    if (!element || !room) return;
    const fit = () => {
      const style = getComputedStyle(room);
      const width =
        room.clientWidth -
        (parseFloat(style.paddingLeft) || 0) -
        (parseFloat(style.paddingRight) || 0);
      element.style.fontSize = "100px";
      const measured = element.offsetWidth;
      element.style.fontSize =
        width > 0 && measured > 0
          ? `${Math.min((100 * width) / measured, window.innerHeight / 2)}px`
          : "";
    };
    fit();
    let current = true;
    void document.fonts?.ready.then(() => current && fit());
    window.addEventListener("resize", fit);
    return () => {
      current = false;
      window.removeEventListener("resize", fit);
    };
  }, [title]);
  return ref;
}
