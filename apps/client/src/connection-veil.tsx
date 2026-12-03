import { Button, Problem, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useState } from "react";

import { forgetHost } from "./auth/session";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "./components/ui/dialog";
import { connectionWords } from "./connection-words";
import type { StoredHost } from "./shell";
import { Veil } from "./veil";

// Connecting until the screen first reaches the home; found once the host
// has answered as itself, while its core is not up yet; away whenever the
// core stops answering after that; updating while an update restarts it;
// restarting, shutting down and off once someone restarted or shut down
// the machine from System (power-notice.ts).
export type ConnectionState =
  | "connecting"
  | "found"
  | "away"
  | "updating"
  | "restarting"
  | "shuttingDown"
  | "off";

// How long the home may go unanswered before the veil says so and offers a
// way out. Connecting: three of the stored host's tries
// (src/auth/session.ts), so a host that is still starting or a device still
// joining the Wi-Fi passes unnoticed. Away: longer than the core is gone
// while an update restarts it, which counts afresh once the core reports
// the update, so it never shows during one. Restarting: a Pi taking long
// over starting again.
export const notAnsweringAfterMs = {
  connecting: 30_000,
  away: 120_000,
  restarting: 300_000,
};

// The connection veil covers the screen while it cannot reach the home:
// connecting until it first has, and away whenever the core stops answering
// after that. It keeps looking whatever happens here, and lifts once the
// home answers. During an update the core restarts on purpose, and it says
// that instead. After a while without an answer it says the home is not
// answering and offers to choose another home, for a host replaced by new
// hardware or a device that belongs to another home now; never during an
// update, nor once the host has answered as itself. A restart says so, and
// a shutdown how to start it again, which lifts once it answers.
export function ConnectionVeil(props: {
  state: ConnectionState;
  host: StoredHost;
  // The home answered with its own certificate, but it isn't valid now:
  // almost always a clock that is wrong.
  certificateNotValid?: boolean;
  onForgotten: () => void;
}) {
  const { state, host } = props;
  const { language, words } = useWords(connectionWords);
  const [waited, setWaited] = useState(false);

  // Each state counts from its own start, so an update's restarts start the
  // count again.
  useEffect(() => {
    setWaited(false);
    if (state !== "connecting" && state !== "away" && state !== "restarting") {
      return;
    }
    const timer = window.setTimeout(
      () => setWaited(true),
      notAnsweringAfterMs[state],
    );
    return () => window.clearTimeout(timer);
  }, [state]);

  // Every state is the same veil, so it does not fade in again in between.
  if (state === "updating") {
    return (
      <Veil busy lang={language} title={words.updating}>
        {words.updatingLine}
      </Veil>
    );
  }
  if (state === "shuttingDown") {
    return (
      <Veil busy lang={language} title={words.shuttingDown}>
        {words.shuttingDownLine}
      </Veil>
    );
  }
  if (state === "off") {
    return (
      <Veil
        lang={language}
        title={words.off}
        action={
          <ChooseAnotherHome host={host} onForgotten={props.onForgotten} />
        }
      >
        {words.offLine}
      </Veil>
    );
  }
  if (state === "restarting" && !waited) {
    return (
      <Veil busy lang={language} title={words.restarting}>
        {words.restartingLine}
      </Veil>
    );
  }
  if (props.certificateNotValid) {
    return (
      <Veil busy lang={language} title={words.certificate}>
        {words.certificateLine(host.name)}
      </Veil>
    );
  }
  if (waited) {
    const [before, wifi, after] = words.stillLooking(host.name);
    return (
      <Veil
        busy
        lang={language}
        title={words.notAnswering}
        action={
          <ChooseAnotherHome host={host} onForgotten={props.onForgotten} />
        }
      >
        {before}
        <span className="whitespace-nowrap">{wifi}</span>
        {after}
      </Veil>
    );
  }
  return state === "away" ? (
    <Veil busy lang={language} title={words.reconnecting}>
      {words.reconnectingLine}
    </Veil>
  ) : (
    <Veil busy lang={language} title={words.connecting}>
      {words.connectingLine}
    </Veil>
  );
}

// Choosing another home forgets this one on the device alone, after a
// confirmation: the host cannot be reached to sign the device out, so its
// client stays in that host's Settings → Linked Devices until someone signs
// it out there. Shared devices get the same way out, since they have no account
// menu; forgetting leaves their client shared, and the device pairs again
// from the start.
export function ChooseAnotherHome(props: {
  host: StoredHost;
  onForgotten: () => void;
  // A link on a screen of its own (auth/CertificateChanged.tsx).
  variant?: "outline" | "link";
}) {
  const { host, onForgotten } = props;
  const { language, words } = useWords(connectionWords);
  const [confirming, setConfirming] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [before, page, after] = words.forgetLine(host.name);

  const forget = async () => {
    setForgetting(true);
    setProblem(undefined);
    try {
      await forgetHost(host);
    } catch {
      // Forgetting it only changes this device's storage.
      setProblem(words.notSaved);
      setForgetting(false);
      return;
    }
    onForgotten();
  };

  return (
    <Dialog
      open={confirming}
      onOpenChange={(open) => {
        // Forgetting goes on once confirmed, so the dialog stays until then.
        if (forgetting) return;
        setConfirming(open);
        setProblem(undefined);
      }}
    >
      <DialogTrigger asChild>
        <Button
          lang={language}
          variant={props.variant ?? "outline"}
          size={props.variant === "link" ? "lg" : "default"}
        >
          {words.chooseAnother}
        </Button>
      </DialogTrigger>
      <DialogContent lang={language} showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{words.forgetTitle}</DialogTitle>
          <DialogDescription>
            {before}
            <span className="whitespace-nowrap">{page}</span>
            {after}
          </DialogDescription>
        </DialogHeader>
        {problem && (
          <Problem title={words.notForgotten(host.name)}>{problem}</Problem>
        )}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline" disabled={forgetting}>
              {words.cancel}
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            disabled={forgetting}
            onClick={() => void forget()}
          >
            {words.forget}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
