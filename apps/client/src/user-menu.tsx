import type { PersonInfo } from "@meetsanctum/auth-protocol";
import { Button, useWords } from "@meetsanctum/ui-sdk";
import { LogOut, Settings, UserRound } from "lucide-react";
import { useEffect, useState } from "react";

import { Avatar } from "./components";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { shellWords } from "./shell-words";

export type Account = {
  person: PersonInfo;
  /** Opens the person's own page in Settings → People. */
  onProfile: () => void;
  onSettings: () => void;
  onSignOut: () => void;
};

// The signed-in person at the foot of the sidebar: their avatar alone, in
// the bottom left corner, named for screen readers and in its tooltip; the
// device needs no saying. Its menu opens upwards. Profile is the person's
// own page in Settings → People.
export function UserMenu(
  props: Account & {
    isInert?: boolean;
    onOpenChange?: (open: boolean) => void;
  },
) {
  const { person } = props;
  const { language, words } = useWords(shellWords);
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    if (props.isInert && isOpen) {
      setOpen(false);
      props.onOpenChange?.(false);
    }
  }, [props.isInert, isOpen, props.onOpenChange]);
  return (
    <DropdownMenu
      open={isOpen && !props.isInert}
      onOpenChange={(open) => {
        setOpen(open);
        props.onOpenChange?.(open);
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="avatar"
          lang={language}
          aria-label={words.menuOf(person.name)}
          title={person.name}
          className="mt-2 self-start"
        >
          <Avatar name={person.name} colour={person.colour} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        lang={language}
        side="top"
        align="start"
        sideOffset={8}
        className="w-56"
      >
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={props.onProfile}>
            <UserRound />
            {words.profile}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={props.onSettings}>
            <Settings />
            {words.settings}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        {/* Space, not a separator: no dividing lines. */}
        <DropdownMenuGroup className="mt-2">
          <DropdownMenuItem onSelect={props.onSignOut}>
            <LogOut />
            {words.signOut}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
