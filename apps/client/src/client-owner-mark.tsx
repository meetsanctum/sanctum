import type { ClientInfo, PersonInfo } from "@meetsanctum/auth-protocol";
import { House } from "lucide-react";

import { Avatar } from "./components";

// Whose a linked device is, as a mark beside the words: the house for a
// shared device, its person's avatar in their colour, or a plain avatar
// for a personal device whose person isn't known.
export function ClientOwnerMark(props: {
  client: Pick<ClientInfo, "kind">;
  person?: PersonInfo;
}) {
  if (props.client.kind === "shared") {
    return (
      <span
        aria-hidden="true"
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/8"
      >
        <House className="size-3.5" />
      </span>
    );
  }
  return (
    <Avatar
      name={props.person?.name ?? ""}
      colour={props.person?.colour ?? "var(--pewter)"}
      size="sm"
    />
  );
}
