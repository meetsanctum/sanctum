import { useWords } from "@meetsanctum/ui-sdk";
import { User, Users } from "lucide-react";

import type { FoundHost } from "../shell";
import { Sheet, SheetRow } from "./sheet";
import { authWords } from "./words";

// How this device joins a home: as someone's own, signed in with their
// username and password or joined with an invite code, or as a shared device such as a wall display,
// which nobody signs in on and another device approves. Both ways weigh the
// same here, so a wall display never opens on a password form.
export function WhoUses(props: {
  host: FoundHost;
  onBack: () => void;
  onPersonal: () => void;
  onShared: () => void;
}) {
  const { words } = useWords(authWords);
  return (
    <Sheet
      title={words.whoUses}
      subtitle={words.joins(props.host.name)}
      back={{ to: words.homes, onBack: props.onBack }}
    >
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        <li>
          <SheetRow
            icon={User}
            name={words.justMe}
            detail={words.justMeAbout}
            onClick={props.onPersonal}
          />
        </li>
        <li>
          <SheetRow
            icon={Users}
            name={words.everyone}
            detail={words.everyoneAbout}
            onClick={props.onShared}
          />
        </li>
      </ul>
    </Sheet>
  );
}
