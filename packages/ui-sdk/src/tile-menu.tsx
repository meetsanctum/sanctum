import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { DropdownMenu } from "radix-ui";

import { Button } from "./components/ui/button";

// A tile's menu is a sibling of its primary action, so opening it never
// activates the tile. The menu takes focus and returns it on dismissal. Its
// button takes the colour around it, the tile's ink.
export function TileMenu(props: {
  label: string;
  items: readonly {
    label: string;
    icon: LucideIcon;
    onSelect: () => void;
    destructive?: boolean;
    disabled?: boolean;
  }[];
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          type="button"
          variant="bare"
          size="scene-menu"
          className="text-current hover:bg-current/10 hover:text-current active:bg-current/15"
          aria-label={props.label}
        >
          <EllipsisVertical aria-hidden="true" className="size-5" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          collisionPadding={8}
          className="z-50 max-h-(--radix-dropdown-menu-content-available-height) min-w-44 overflow-y-auto rounded-md bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 reduce-effects:shadow-none"
        >
          {props.items.map(
            ({ label, icon: Icon, onSelect, destructive, disabled }) => (
              <DropdownMenu.Item
                key={label}
                disabled={disabled}
                onSelect={onSelect}
                data-variant={destructive ? "destructive" : "default"}
                className="flex min-h-11 cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none focus:bg-accent dark:focus:bg-foreground/6 data-[variant=destructive]:text-destructive data-disabled:pointer-events-none data-disabled:opacity-50"
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </DropdownMenu.Item>
            ),
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
