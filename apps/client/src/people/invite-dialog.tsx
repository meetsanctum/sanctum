import {
  formatInviteCode,
  type InviteInfo,
  type PersonInfo,
} from "@meetsanctum/auth-protocol";
import { Button, Problem, useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { useEffect, useRef, useState } from "react";

import { PairingCode } from "../auth/pairing-code";
import { Busy } from "../auth/sheet";
import { useAuthAttempt } from "../auth/use-auth-attempt";
import { useCopyCode } from "../auth/use-copy-code";
import { authWords } from "../auth/words";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { CoreError } from "../core-fetch";
import { problemReason } from "../device-parts";
import { shellWords } from "../shell-words";
import { makeInvite } from "./invites";
import { peopleWords } from "./people-words";
import { printRecoveryCode } from "./print-recovery";
import { firstName, untilText } from "./sentences";

// Inviting a person to sign in, making a code for a new password, or your
// own recovery code: this device makes the code and shows it once, in the
// boxes every code uses, with the steps on the person's own device and when
// it ends. Its text is for screen readers and Copy code, and shows only if
// copying fails. Nothing can show it again: New invite code makes another.
// Right after a person is added, it first asks whether they will sign in,
// since a child or a guest may not. A recovery code can also be printed.

export type Inviting = {
  person: PersonInfo;
  kind: InviteInfo["kind"];
  ask?: boolean;
  replacesInviteId?: string;
  // For the printed recovery code.
  username?: string;
};

type OpeningStage = "ask" | "replace" | "making";
type Stage =
  | { name: OpeningStage }
  | {
      name: "shown";
      code: string;
      endsAt: string;
      madeAt: string;
      signal: AbortSignal;
    }
  | { name: "failed"; problem: string; retry: boolean };

function openingStage(inviting: Inviting | undefined): OpeningStage {
  if (inviting?.ask) return "ask";
  if (inviting?.replacesInviteId) return "replace";
  return "making";
}

export function InviteDialog(props: {
  inviting: Inviting | undefined;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const clock = useHomeClock();
  const { language, words: people } = useWords(peopleWords);
  const { words: shell } = useWords(shellWords);
  const { words: auth } = useWords(authWords);
  const words = people.inviting;
  const steps = people.steps;
  // What it said stays while it closes.
  const last = useRef<Inviting>(undefined);
  if (props.inviting) last.current = props.inviting;
  const inviting = last.current;
  const [stage, setStage] = useState<Stage>({
    name: openingStage(props.inviting),
  });
  const clipboard = useCopyCode();
  const attempt = useAuthAttempt();

  const make = async (target: Inviting) => {
    const signal = attempt.start();
    setStage({ name: "making" });
    clipboard.reset();
    try {
      const made = await makeInvite(
        {
          personId: target.person.id,
          kind: target.kind,
          replacesInviteId: target.replacesInviteId,
        },
        signal,
      );
      signal.throwIfAborted();
      setStage({
        name: "shown",
        code: made.code,
        endsAt: made.info.endsAt,
        madeAt: made.info.createdAt,
        signal,
      });
      props.onRefresh();
    } catch (error) {
      if (signal.aborted) return;
      const code = error instanceof CoreError ? error.code : undefined;
      if (code === "invite_changed" || code === "invite_kind_changed") {
        setStage({
          name: "failed",
          problem:
            code === "invite_changed"
              ? words.activeCodeChanged
              : words.signInChanged(target.person.name),
          retry: false,
        });
        props.onRefresh();
      } else {
        setStage({
          name: "failed",
          problem:
            code === "not_found"
              ? words.noLongerInPeople(target.person.name)
              : problemReason(language, error),
          retry: code !== "not_found",
        });
      }
    }
  };

  // Each time it opens, it starts afresh: with its question, or straight
  // to making the code.
  const [shown, setShown] = useState(props.inviting);
  if (shown !== props.inviting) {
    setShown(props.inviting);
    if (props.inviting) {
      clipboard.reset();
      setStage({ name: openingStage(props.inviting) });
    }
  }
  const opened = props.inviting;
  useEffect(() => {
    if (opened && openingStage(opened) === "making") void make(opened);
    // Only when it opens: make is new on every render.
  }, [opened]);

  const close = () => {
    if (stage.name === "making") return;
    attempt.cancel();
    props.onClose();
  };

  if (!inviting) return null;
  const { person, kind } = inviting;
  const name = firstName(person.name);
  const reset = kind === "reset";
  const recovery = kind === "recovery";
  const replacing = !!inviting.replacesInviteId;
  const formatted = stage.name === "shown" ? formatInviteCode(stage.code) : "";
  const making = stage.name === "making";

  return (
    <Dialog
      open={!!props.inviting}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        lang={language}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={!making}
        onEscapeKeyDown={(event) => {
          if (making) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (making) event.preventDefault();
        }}
      >
        {stage.name === "ask" ? (
          <>
            <DialogHeader>
              <DialogTitle>{words.willSignIn(person.name)}</DialogTitle>
              <DialogDescription>{words.signingInLets(name)}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={close}>
                {words.notNow}
              </Button>
              <Button onClick={() => void make(inviting)}>
                {people.inviteToSignIn}
              </Button>
            </DialogFooter>
          </>
        ) : stage.name === "replace" ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {recovery ? words.replaceRecovery : words.replaceInvite(name)}
              </DialogTitle>
              <DialogDescription>{words.previousStops}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" autoFocus onClick={close}>
                {shell.cancel}
              </Button>
              <Button onClick={() => void make(inviting)}>
                {words.makeNewCode}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>
                {recovery
                  ? replacing
                    ? words.newRecoveryCode
                    : words.yourRecoveryCode
                  : reset
                    ? words.resetTitle(person.name)
                    : words.inviteTitle(person.name)}
              </DialogTitle>
              <DialogDescription>
                {recovery
                  ? stage.name === "shown"
                    ? [
                        replacing ? words.earlierCodeEnded : "",
                        words.recoveryLets,
                        words.worksOnceWithout,
                        words.cantSeeAgain,
                      ]
                        .filter(Boolean)
                        .join(" ")
                    : words.recoveryAbout
                  : stage.name === "shown"
                    ? [
                        reset ? words.giveReset(name) : words.give(name),
                        words.worksOnceUntil(
                          untilText(language, clock, stage.endsAt),
                        ),
                        words.cantSeeAgain,
                      ].join(" ")
                    : reset
                      ? words.resetLets(name)
                      : words.joinLets(name)}
              </DialogDescription>
            </DialogHeader>
            {stage.name === "making" && (
              <p
                role="status"
                className="m-0 flex items-center gap-2 text-sm text-muted-foreground"
              >
                <Busy>{auth.makingCode}</Busy>
              </p>
            )}
            {stage.name === "failed" && (
              <Problem
                title={
                  reset ? words.passwordCodeFailed : words.inviteCodeFailed
                }
              >
                {stage.problem}
              </Problem>
            )}
            {stage.name === "shown" && (
              <>
                <div className="flex flex-col items-center gap-2">
                  <PairingCode code={stage.code} />
                  {/* The boxes show it; the text is for screen readers, and
                      for copying by hand if Copy code fails. */}
                  <p
                    className={
                      clipboard.status === "failed"
                        ? "m-0 text-sm tracking-wider select-all"
                        : "sr-only"
                    }
                  >
                    <span className="sr-only">{auth.codeIs}</span>
                    <span ref={clipboard.codeText}>{formatted}</span>
                  </p>
                </div>
                {recovery ? (
                  <p className="m-0 text-sm text-muted-foreground">
                    {auth.saveIt}
                  </p>
                ) : (
                  <ol className="m-0 flex list-decimal flex-col gap-2 ps-5 text-sm">
                    <li>{steps.open(name)}</li>
                    <li>{reset ? steps.forgot : steps.invited}</li>
                    <li>{reset ? steps.newPassword : steps.join}</li>
                  </ol>
                )}
                <p
                  role="status"
                  className={
                    clipboard.status === "failed"
                      ? "m-0 text-sm text-muted-foreground"
                      : "sr-only"
                  }
                >
                  {clipboard.message}
                </p>
              </>
            )}
            {!making && (
              <DialogFooter>
                {stage.name === "failed" ? (
                  <>
                    <Button
                      variant={stage.retry ? "outline" : "default"}
                      onClick={close}
                    >
                      {stage.retry ? shell.cancel : shell.done}
                    </Button>
                    {stage.retry && (
                      <Button onClick={() => void make(inviting)}>
                        {shell.tryAgain}
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => {
                        if (stage.name === "shown")
                          void clipboard.copy(formatted, stage.signal);
                      }}
                    >
                      {clipboard.status === "copied"
                        ? auth.copied
                        : auth.copyCode}
                    </Button>
                    {recovery && stage.name === "shown" && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          printRecoveryCode({
                            clock,
                            person: person.name,
                            username: inviting.username ?? "",
                            code: formatted,
                            madeAt: stage.madeAt,
                          })
                        }
                      >
                        {auth.print}
                      </Button>
                    )}
                    <Button onClick={close}>{shell.done}</Button>
                  </>
                )}
              </DialogFooter>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
