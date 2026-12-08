import { cn } from "cn";
import type { CSSProperties, ComponentProps } from "react";

// An edge veil: a veil rising from the foot of the page, as the notification
// bar's list (notification-bar-list.tsx) and a room's lights' switch
// (room-lights-bar.tsx) lie on, so what scrolls or sits behind them doesn't
// compete with them while the top of the page stays as it is. A light blur
// with no tint, solid from its foot and fading out over its top `fade` px
// (edge-veil.css). Under Reduce effects, which takes its blur away, it is
// solid Carbon, fading the same way, as the veil over the whole screen
// (veil.tsx) is solid Carbon there. Where it sits and how high is its
// user's; it takes no presses.
export function EdgeVeil({
  className,
  fade,
  style,
  ...props
}: ComponentProps<"div"> & { fade: number }) {
  return (
    <div
      aria-hidden="true"
      {...props}
      className={cn("edge-veil frosted", className)}
      style={{ "--edge-veil-fade": `${fade}px`, ...style } as CSSProperties}
    />
  );
}
