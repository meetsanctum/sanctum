import { cn } from "cn";
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { WindowDragArea } from "./components";
import { KnotLoader } from "./knot-loader";

// A veil: frosted glass over the whole screen while it cannot be used,
// saying why calmly and keeping the page in place behind it. It covers the
// top bar too, since nothing there helps meanwhile, and on macOS its top
// strip still moves the window. It fades in after a moment
// (src/styles.css), so a blip passes unnoticed. The connection uses it
// (src/connection-veil.tsx), and so may anything else that holds the whole
// screen for a while.
//
// Its glass (VeilGlass) is the one look of whatever covers the whole
// screen: a veil, and an overlay such as a device's detail or Add devices
// (src/overlay.tsx), which renders it too. Over a White page it is deeper
// (src/shell-frame.css). Under Reduce effects, which takes its blur away, it
// is solid Carbon. The page behind stays drawn so its sidebar and buttons
// appear as soon as an overlay closes. The glass may take a colour (`tint`),
// such as what a media player plays, laid over its Carbon so the glass turns
// towards it without ceasing to be the veil.
export function VeilGlass({
  className,
  tint,
  children,
  ...props
}: ComponentProps<"div"> & { tint?: VeilTint | null }) {
  return (
    <div
      data-mode="evening"
      {...props}
      className={cn(
        "veil-glass fixed inset-0 bg-(--carbon)/60 text-white frosted reduce-effects:bg-(--carbon)",
        className,
      )}
    >
      <VeilTint tint={tint ?? null} />
      {children}
    </div>
  );
}

/**
 * What the veil's glass turns towards: one colour, or a field, a small
 * picture of colours (a data: URL) stretched over the whole glass, such as
 * the colours of what a media player plays where they sit in its picture.
 * Either is held dark enough for White text on the glass.
 */
export type VeilTint = { kind: "colour" | "field"; value: string };

// How long a new tint takes to come in, as the old one goes, in ms.
const tintFadeMs = 600;

// The veil's tint over its Carbon, behind what it holds: a colour at 45%,
// or a field at 70%, which spreads its colours thinner and so may lie
// stronger. A new one fades in on a layer of its own as the last fades out,
// by opacity alone, as the shell animates only transform and opacity. A
// field is a still picture with no blur of its own, so it stays under
// Reduce effects, on the solid Carbon.
function VeilTint(props: { tint: VeilTint | null }) {
  const [layers, setLayers] = useState<{ id: number; tint: VeilTint }[]>([]);
  const counter = useRef(0);
  const kind = props.tint?.kind;
  const value = props.tint?.value;
  useEffect(() => {
    const id = ++counter.current;
    setLayers((current) => {
      const last = current.at(-1)?.tint;
      if (last?.kind === kind && last?.value === value) return current;
      const kept = current.slice(-1);
      if (kind === undefined || value === undefined) return kept;
      return [...kept, { id, tint: { kind, value } }];
    });
    const timer = setTimeout(
      () => setLayers((current) => (kind ? current.slice(-1) : [])),
      tintFadeMs + 100,
    );
    return () => clearTimeout(timer);
  }, [kind, value]);
  return layers.map((layer, index) => {
    const isCurrent = index === layers.length - 1 && kind !== undefined;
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
            : {
                background: `color-mix(in oklab, ${layer.tint.value} 45%, transparent)`,
              }
        }
      />
    );
  });
}

export function Veil(props: {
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
  return (
    <VeilGlass
      lang={props.lang}
      className="veil z-20 flex flex-col items-center justify-center gap-5 p-6 text-center"
    >
      <WindowDragArea />
      <div role="status" className="flex flex-col items-center gap-2">
        {props.busy && <KnotLoader className="mb-1 size-7 text-white/65" />}
        <p className="m-0 text-[17px] leading-[27px]">{props.title}</p>
        {props.children && (
          <p className="m-0 max-w-sm text-sm text-white/65">{props.children}</p>
        )}
      </div>
      {props.action}
    </VeilGlass>
  );
}
