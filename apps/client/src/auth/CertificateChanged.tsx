import { Button, useWords } from "@meetsanctum/ui-sdk";
import { ShieldAlert } from "lucide-react";

import { ChooseAnotherHome } from "../connection-veil";
import type { StoredHost } from "../shell";
import { Sheet, SheetActions } from "./sheet";
import { authWords } from "./words";

// The host answered with a certificate from another CA. The shell refused
// the connection before anything was sent, and this device cannot tell a
// host restored onto new hardware from an impostor, so both get the same
// check as a first contact: a personal device signs in again, a shared one
// shows a new pairing code. Nothing trusts a new certificate silently.
export function CertificateChanged(props: {
  host: StoredHost;
  onCheck: () => void;
  // The old certificate may be back, as when an impostor left.
  onRetry: () => void;
  // This host was forgotten, as after it was reset or replaced and has to be
  // set up again or chosen anew.
  onForgotten: () => void;
}) {
  const { words } = useWords(authWords);
  const personal = props.host.kind === "personal";
  return (
    <Sheet
      glyph={ShieldAlert}
      warning
      title={words.checkThisIs(props.host.name)}
      subtitle={words.certificateChanged}
    >
      <div className="flex flex-col gap-2 text-center text-sm leading-5 text-muted-foreground">
        <p className="m-0">{words.expectedAfterMove}</p>
        <p className="m-0">
          {personal ? words.signInChecks : words.approveChecks}
        </p>
      </div>
      <SheetActions>
        <Button
          variant="default"
          size="lg"
          type="button"
          className="w-full"
          onClick={props.onCheck}
        >
          {personal ? words.signInAgain : words.showNewCode}
        </Button>
        <div className="flex flex-wrap justify-center gap-x-2">
          <Button
            type="button"
            variant="link"
            size="lg"
            onClick={props.onRetry}
          >
            {words.checkAgain}
          </Button>
          <ChooseAnotherHome
            host={props.host}
            onForgotten={props.onForgotten}
            variant="link"
          />
        </div>
      </SheetActions>
    </Sheet>
  );
}
