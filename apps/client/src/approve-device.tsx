import {
  formatPairingCode,
  normalisePairingCode,
  pairingCodeAlphabet,
  pairingCodeLength,
  type PairExchangeFailure,
  type PairExchangeStarted,
  type PairingRequestInfo,
  type WallDisplays,
} from "@meetsanctum/auth-protocol";
import type { Language } from "@meetsanctum/app-sdk";
import {
  Button,
  FieldProblem,
  Input,
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
  Problem,
  SegmentedControl,
  useWords,
} from "@meetsanctum/ui-sdk";
import { LockOpen } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { CoreError } from "./core-fetch";
import { problemReason } from "./device-parts";
import {
  approvePairing,
  lookupPairing,
  pairingExchange,
  waitForPairingPoll,
} from "./auth/pairing";
import { useAuthAttempt } from "./auth/use-auth-attempt";
import { authWords } from "./auth/words";
import { sharedDeviceName } from "./auth/words.en";
import { linkedDevicesWords } from "./linked-devices-words";
import { DeviceIcon } from "./device-icon";
import { Addresses, useDevicesWithoutApp } from "./devices-without-app";
import { platformName } from "./platforms";
import { shellWords } from "./shell-words";

// The approval screen, on every client: type the code a shared device shows,
// and the core checks that device through an exchange only the device
// showing the code can finish, on a connection to this host. Once it is
// checked, this client sees what asked, names it and approves it. The device
// then collects its token itself, and joins Settings → Linked Devices.
// Where the core takes devices without the app, it has two sides: With the
// app, and Without the app, which also gives the addresses to open on such
// a device, or, while they aren't allowed, asks to allow them first.

type Side = "with" | "without";

const nothing = () => undefined;

type Step =
  | { name: "code" }
  | {
      name: "details";
      code: string;
      exchange: PairExchangeStarted;
      request: PairingRequestInfo;
    }
  | { name: "done"; deviceName: string };

// How often the exchange is asked after, and how long at most: the core
// gives the device 30 seconds to answer each of its steps.
const exchangeMs = 1_000;
const exchangeLimitMs = 75_000;

const codeSlots = Array.from(
  { length: pairingCodeLength },
  (_, index) => index,
);
const codeMidpoint = pairingCodeLength / 2;
const lookAlikeCharacter = /[01ILOU]/;

class ExchangeFailed extends Error {
  constructor(readonly reason: PairExchangeFailure | "timeout") {
    super(reason);
  }
}

// What went wrong: with the code or name typed, said under its field, or
// with Sanctum, said as a notice of what didn't happen.
type Trouble = { field: string } | { title: string; reason: string };

function troubleOf(
  language: Language,
  error: unknown,
  step: "code" | "details",
  code: string | undefined,
  name: string,
): Trouble {
  const words = authWords[language].approve;
  const said = pairingErrorText(language, error, code);
  // On the name's step only the name is a field; what the code says there
  // is why the device wasn't approved.
  const isName = error instanceof CoreError && error.code === "invalid_request";
  const wrongConnection =
    error instanceof ExchangeFailed && error.reason === "channel_mismatch";
  if (said && ((step === "code" && !wrongConnection) || isName)) {
    return { field: said };
  }
  return {
    title: step === "code" ? words.notFound : words.notApproved(name),
    reason:
      said ??
      (error instanceof CoreError && error.code === "busy"
        ? words.cantCheckNow
        : problemReason(language, error)),
  };
}

function pairingErrorText(language: Language, error: unknown, code?: string) {
  const words = authWords[language].approve;
  if (error instanceof ExchangeFailed) {
    switch (error.reason) {
      case "wrong_code":
        return words.wrongCode;
      case "no_answer":
      case "timeout":
        return words.noAnswer;
      case "unchecked":
        return words.unchecked;
      case "channel_mismatch":
        return words.notDirect;
    }
  }
  if (error instanceof CoreError) {
    switch (error.code) {
      case "not_found":
        return words.noDeviceShowing(
          code ? formatPairingCode(code) : undefined,
        );
      case "too_many_attempts":
        return words.tooMany;
      case "invalid_request":
        return words.checkName;
    }
  }
  return undefined;
}

// The name a device suggests, unless it only names its kind: a browser
// can't tell what it runs on. A device suggests its name in English.
function suggestedName(request: PairingRequestInfo) {
  const name = request.suggestedName.trim();
  return name === platformName("en", request.platform) ||
    name === sharedDeviceName
    ? ""
    : name;
}

export function ApproveDevice(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onApproved: () => void;
  // Whether devices without the app are allowed, and where; null for a
  // core without them, which has no Without the app side.
  displays?: WallDisplays | null;
  // Reads them again, while a change to them takes effect.
  onDisplaysChanged?: () => void;
  // Opens on the Without the app side.
  withoutApp?: boolean;
  // Opens their page in Settings, where Home Assistant is turned on.
  onOpenWithoutApp?: () => void;
}) {
  const { language, words: auth } = useWords(authWords);
  const words = auth.approve;
  const shell = useWords(shellWords).words;
  const linkedDevices = useWords(linkedDevicesWords).words;
  const [step, setStep] = useState<Step>({ name: "code" });
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<Trouble>();
  // A character the code never uses was typed, and left out.
  const [lookAlike, setLookAlike] = useState(false);
  const [pasteNote, setPasteNote] = useState<string>();
  const [working, setWorking] = useState(false);
  const [side, setSide] = useState<Side>("with");
  const displays = props.displays ?? null;
  const allowing = useDevicesWithoutApp(
    displays,
    props.onDisplaysChanged ?? nothing,
  );
  // The core keeps a verified exchange for this approver while the device
  // is waiting, so use its IDs again if the approver goes back or reopens.
  const verified = useRef<{ code: string; exchange: PairExchangeStarted }>(
    undefined,
  );
  const { start, cancel } = useAuthAttempt();

  useEffect(() => {
    cancel();
    if (props.open) {
      setStep({ name: "code" });
      setCode("");
      setProblem(undefined);
      setLookAlike(false);
      setPasteNote(undefined);
      setWorking(false);
      setSide(props.withoutApp ? "without" : "with");
    }
  }, [props.open, props.withoutApp, cancel]);

  const run = async (
    action: (signal: AbortSignal) => Promise<void>,
    on: "code" | "details",
    typed?: string,
  ) => {
    const signal = start();
    setWorking(true);
    setProblem(undefined);
    try {
      await action(signal);
    } catch (error) {
      if (!signal.aborted)
        setProblem(troubleOf(language, error, on, typed, name.trim()));
    } finally {
      if (!signal.aborted) setWorking(false);
    }
  };

  // Looks the code up as soon as its last character is typed, or when the
  // form is sent again after a problem.
  const find = (typed: string) => {
    const normalised = normalisePairingCode(typed);
    if (!normalised || working) {
      return;
    }
    setPasteNote(undefined);
    void run(
      async (signal) => {
        const previous = verified.current;
        const exchange =
          previous?.code === normalised
            ? previous.exchange
            : await lookupPairing(normalised, signal);
        signal.throwIfAborted();
        const deadline = new AbortController();
        const checking = AbortSignal.any([signal, deadline.signal]);
        const timer = setTimeout(
          () => deadline.abort(new ExchangeFailed("timeout")),
          exchangeLimitMs,
        );
        try {
          for (;;) {
            checking.throwIfAborted();
            const status = await pairingExchange(exchange, checking);
            checking.throwIfAborted();
            if (status.status === "failed") {
              throw new ExchangeFailed(status.reason);
            }
            if (status.status === "verified") {
              verified.current = { code: normalised, exchange };
              setName(suggestedName(status.request));
              setStep({
                name: "details",
                code: normalised,
                exchange,
                request: status.request,
              });
              return;
            }
            await waitForPairingPoll(exchangeMs, checking);
          }
        } catch (error) {
          checking.throwIfAborted();
          if (
            verified.current?.exchange === exchange &&
            error instanceof CoreError &&
            error.code === "not_found"
          ) {
            verified.current = undefined;
          }
          throw error;
        } finally {
          clearTimeout(timer);
        }
      },
      "code",
      normalised,
    );
  };

  const approve = (event: FormEvent) => {
    event.preventDefault();
    const deviceName = name.trim();
    if (step.name !== "details" || working || !deviceName) return;
    void run(async (signal) => {
      await approvePairing({ ...step.exchange, name: deviceName }, signal);
      signal.throwIfAborted();
      verified.current = undefined;
      setStep({ name: "done", deviceName });
      props.onApproved();
    }, "details");
  };

  const named = step.name === "details" && suggestedName(step.request);
  // A device that asked on the display port is one without the app.
  const display =
    step.name === "details" && step.request.transport === "display";
  const platform =
    step.name === "details"
      ? platformName(language, step.request.platform)
      : "";
  const codeNote =
    pasteNote ?? (lookAlike && !problem ? words.lookAlike : undefined);
  const withoutApp = linkedDevices.withoutApp;
  const without = displays !== null && side === "without";
  const allowed = displays?.on === true && displays.port !== null;

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        cancel();
        props.onOpenChange(open);
      }}
    >
      <DialogContent lang={language}>
        {step.name === "code" && (
          <form
            onSubmit={(event: FormEvent) => {
              event.preventDefault();
              find(code);
            }}
            className="flex flex-col gap-5"
          >
            <DialogHeader>
              <DialogTitle>{linkedDevices.addShared}</DialogTitle>
            </DialogHeader>
            {displays && (
              <SegmentedControl
                fill
                label={withoutApp.kind}
                options={[
                  { value: "with", label: withoutApp.withApp },
                  { value: "without", label: withoutApp.withoutApp },
                ]}
                value={side}
                onValueChange={(next: Side) => {
                  setSide(next);
                  setProblem(undefined);
                }}
              />
            )}
            <div className="flex flex-col gap-3">
              <DialogDescription>
                {!without
                  ? words.about
                  : allowed
                    ? withoutApp.openAbout
                    : withoutApp.allowFirst}
              </DialogDescription>
              {without && allowed && <Addresses displays={displays} />}
              {without &&
                allowed &&
                displays.homeAssistantPort === null &&
                props.onOpenWithoutApp && (
                  <p className="m-0 text-[13px] leading-[18px] font-medium text-muted-foreground">
                    {withoutApp.homeAssistantNeeded}{" "}
                    <Button
                      type="button"
                      variant="link"
                      className="h-auto p-0 text-[13px]"
                      onClick={props.onOpenWithoutApp}
                    >
                      {withoutApp.turnItOn}
                    </Button>
                  </p>
                )}
              {without && !allowed && (
                <div className="flex items-center gap-3 rounded-md bg-foreground/6 p-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-foreground/8 text-muted-foreground">
                    <LockOpen aria-hidden="true" className="size-5" />
                  </span>
                  <span className="text-[13px] leading-[18px] font-medium text-muted-foreground">
                    {withoutApp.notEncryptedNote}
                  </span>
                </div>
              )}
            </div>
            {without && !allowed ? (
              <>
                <p
                  role="status"
                  className="m-0 text-sm font-medium empty:hidden"
                >
                  {allowing.restarting ? withoutApp.restarting : ""}
                </p>
                {allowing.problem && (
                  <FieldProblem>{allowing.problem.text}</FieldProblem>
                )}
                <DialogFooter>
                  <Button
                    type="button"
                    disabled={allowing.restarting}
                    onClick={() =>
                      void allowing.change({ on: true, homeAssistant: false })
                    }
                  >
                    {withoutApp.allowNow}
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <>
                <InputOTP
                  aria-label={words.codeShown}
                  aria-invalid={
                    problem && "field" in problem ? true : undefined
                  }
                  maxLength={pairingCodeLength}
                  value={code}
                  readOnly={working}
                  filter={(typed) => {
                    const upper = typed.toUpperCase();
                    setPasteNote(undefined);
                    setLookAlike(lookAlikeCharacter.test(upper));
                    return [...upper]
                      .filter((char) => pairingCodeAlphabet.includes(char))
                      .join("");
                  }}
                  onPaste={(event) => {
                    if (working) return;
                    const text = event.clipboardData.getData("text/plain");
                    const completeCode = normalisePairingCode(text);
                    if (completeCode) {
                      event.preventDefault();
                      setCode(completeCode);
                      setLookAlike(false);
                      find(completeCode);
                      return;
                    }
                    const input = event.currentTarget;
                    const pasted = text.toUpperCase().replace(/[\s-]/g, "");
                    const selectionStart = input.selectionStart ?? 0;
                    const selectionEnd =
                      input.selectionEnd ?? input.value.length;
                    const nextLength =
                      input.value.length -
                      (selectionEnd - selectionStart) +
                      pasted.length;
                    const fits = nextLength <= pairingCodeLength;
                    const invalidCharacters = [...pasted].filter(
                      (char) => !pairingCodeAlphabet.includes(char),
                    );
                    if (!fits || invalidCharacters.length > 0) {
                      event.preventDefault();
                      setPasteNote(
                        fits &&
                          invalidCharacters.every((char) =>
                            lookAlikeCharacter.test(char),
                          )
                          ? words.lookAlike
                          : words.notACode,
                      );
                    }
                  }}
                  onChange={(next) => {
                    setCode(next);
                    setProblem(undefined);
                  }}
                  onComplete={find}
                  enterKeyHint="go"
                  autoFocus
                >
                  <InputOTPGroup>
                    {codeSlots.slice(0, codeMidpoint).map((index) => (
                      <InputOTPSlot key={index} index={index} />
                    ))}
                  </InputOTPGroup>
                  <InputOTPSeparator />
                  <InputOTPGroup>
                    {codeSlots.slice(codeMidpoint).map((index) => (
                      <InputOTPSlot key={index} index={index} />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
                {codeNote && (
                  <p
                    role="status"
                    className="m-0 text-sm text-muted-foreground"
                  >
                    {codeNote}
                  </p>
                )}
                <TroubleLine trouble={problem} />
                <DialogFooter>
                  <Button
                    type="submit"
                    disabled={working || code.length < pairingCodeLength}
                  >
                    {working ? words.finding : words.find}
                  </Button>
                </DialogFooter>
              </>
            )}
          </form>
        )}
        {step.name === "details" && (
          <form onSubmit={approve} className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{words.title}</DialogTitle>
              <DialogDescription>{words.seesEverything}</DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-3 rounded-md bg-foreground/6 p-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-foreground/8 text-muted-foreground">
                <DeviceIcon device={step.request} className="size-5" />
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">
                  {named || platform}
                </span>
                <span className="text-[13px] text-muted-foreground tabular-nums">
                  {named && `${platform} · `}
                  {words.code} {formatPairingCode(step.code)}
                </span>
                {/* A wall display connects without encryption: from where. */}
                {display && (
                  <span className="text-[13px] text-muted-foreground tabular-nums">
                    {linkedDevices.withoutApp.notEncrypted(
                      step.request.address,
                    )}
                  </span>
                )}
              </span>
            </div>
            <label className="flex flex-col gap-2">
              <span className="text-[13px] font-medium text-muted-foreground">
                {shell.name}
              </span>
              <Input
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
                placeholder={words.namePlaceholder}
                required
                autoFocus
              />
            </label>
            <TroubleLine trouble={problem} />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  cancel();
                  setWorking(false);
                  setProblem(undefined);
                  setStep({ name: "code" });
                }}
              >
                {shell.back}
              </Button>
              <Button type="submit" disabled={working || !name.trim()}>
                {working ? words.approving : words.approve}
              </Button>
            </DialogFooter>
          </form>
        )}
        {step.name === "done" && (
          <div className="flex flex-col gap-5">
            <DialogHeader>
              <DialogTitle>{words.approved(step.deviceName)}</DialogTitle>
              <DialogDescription>{words.showsSoon}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => props.onOpenChange(false)}>
                {shell.done}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function TroubleLine(props: { trouble?: Trouble }) {
  const { trouble } = props;
  if (!trouble) return null;
  return "field" in trouble ? (
    <FieldProblem>{trouble.field}</FieldProblem>
  ) : (
    <Problem title={trouble.title}>{trouble.reason}</Problem>
  );
}
