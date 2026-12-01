import { cn } from "cn";
import { LoaderCircle } from "lucide-react";

import type { AppTone } from "./app-status-words";

// An app's state as a mark beside its word (app-status-words.ts): a dot in
// the tone's colour, or a spinner while it's under way.

const dots: Record<Exclude<AppTone, "underWay">, string> = {
  running: "bg-(--leaf)",
  quiet: "bg-muted-foreground",
  wrong: "bg-destructive",
};

export function AppStatusMark(props: { tone: AppTone; className?: string }) {
  return props.tone === "underWay" ? (
    <LoaderCircle
      aria-hidden="true"
      className={cn(
        "size-3 shrink-0 motion-safe:animate-spin",
        props.className,
      )}
    />
  ) : (
    <span
      aria-hidden="true"
      className={cn(
        "size-2 shrink-0 rounded-full",
        dots[props.tone],
        props.className,
      )}
    />
  );
}
