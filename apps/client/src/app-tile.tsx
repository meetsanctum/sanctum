import { Button } from "@meetsanctum/ui-sdk";
import { Minus, Plus } from "lucide-react";
import type { KeyboardEvent, Ref } from "react";

import { AppIcon } from "./app-icon";
import type { ListedApp } from "./apps-page";

// An app as Apps shows it: its icon with its name under it. While pinning,
// a − on a pinned one and a + on the rest, which are fainter.
export function AppTile(props: {
  app: ListedApp;
  label: string;
  badge?: "pin" | "unpin";
  onPress: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  describedBy?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { app } = props;
  const Badge = props.badge === "unpin" ? Minus : Plus;
  return (
    <Button
      ref={props.ref}
      variant="ghost"
      size="app"
      aria-label={props.label}
      aria-describedby={props.describedBy}
      onClick={props.onPress}
      onKeyDown={props.onKeyDown}
    >
      <span className="relative">
        <AppIcon
          appId={app.id}
          icon={app.icon}
          className={props.badge === "pin" ? "size-16 opacity-55" : "size-16"}
        />
        {props.badge && (
          <span
            aria-hidden="true"
            className="absolute -top-2 -left-2 grid size-6 place-items-center rounded-full bg-foreground text-background"
          >
            <Badge className="size-3.5" strokeWidth={2.5} />
          </span>
        )}
      </span>
      <span
        className={
          props.badge === "pin"
            ? "max-w-full truncate opacity-55"
            : "max-w-full truncate"
        }
      >
        {app.name}
      </span>
    </Button>
  );
}
