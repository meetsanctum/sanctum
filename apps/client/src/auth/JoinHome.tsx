import {
  isUsername,
  normaliseUsername,
  pairingCodeAlphabet,
  pairingCodeLength,
} from "@meetsanctum/auth-protocol";
import {
  Button,
  FieldProblem,
  InputOTP,
  InputOTPGroup,
  InputOTPSeparator,
  InputOTPSlot,
  useWords,
} from "@meetsanctum/ui-sdk";
import type { Language } from "@meetsanctum/app-sdk";
import { ArrowUpRight } from "lucide-react";
import { useId, useRef, useState, type FormEvent } from "react";

import { Avatar } from "../components";
import { CoreError } from "../core-fetch";
import { getShell, type FoundHost, type StoredHost } from "../shell";
import { checkHost, type CheckedHost } from "./device";
import {
  checkInviteCode,
  finishJoin,
  JoinError,
  type CheckedCode,
} from "./join";
import {
  credentialProblem,
  problemText,
  type CredentialProblem,
} from "./problems";
import { rememberSignIn } from "./session";
import { Busy, Sheet, SheetActions, SheetField, SheetStatus } from "./sheet";
import { StorageNotice, useSecureStorage } from "./SignIn";
import { useAuthAttempt } from "./use-auth-attempt";
import { authWords } from "./words";

// Joining a home with an invite code someone at home made: the code first,
// checked as its last character lands, then Welcome, where the person
// chooses how they'll sign in. Their password never leaves this device.
// After a reset, the same steps choose a new password, the username kept
// unless they change it. Forgot your password? on the sign-in screen opens
// the same steps for a recovery code or a code someone at home made, and
// welcomes the person back.

const half = pairingCodeLength / 2;
const slots = Array.from({ length: pairingCodeLength }, (_, index) => index);

// How to make a code on Sanctum itself, for someone with no other way in.
export const forgottenPasswordDocs =
  "https://docs.meetsanctum.com/people/forgotten-password/#on-sanctum-itself";

// A suggested username from a name: Maya Keller is maya.
export function suggestedUsername(name: string) {
  const first = name.trim().split(/\s+/)[0] ?? "";
  const suggestion = normaliseUsername(
    first.normalize("NFKD").replace(/[^A-Za-z0-9_.]/g, ""),
  );
  return isUsername(suggestion) ? suggestion : "";
}

type Step =
  | { name: "code" }
  | { name: "welcome"; code: CheckedCode; checkedHost: CheckedHost };

export function JoinHome(props: {
  host: FoundHost;
  // Opened from Forgot your password?, for a recovery or password code.
  forgot?: boolean;
  onBack: () => void;
  onJoined: (host: StoredHost) => void;
}) {
  const { words } = useWords(authWords);
  const [step, setStep] = useState<Step>({ name: "code" });
  const [notice, setNotice] = useState<string>();
  if (step.name === "welcome") {
    return (
      <Welcome
        host={props.host}
        code={step.code}
        checkedHost={step.checkedHost}
        onBack={() => setStep({ name: "code" })}
        onExpired={() => {
          setNotice(words.codeProblems.tookTooLong);
          setStep({ name: "code" });
        }}
        onJoined={props.onJoined}
      />
    );
  }
  return (
    <EnterCode
      host={props.host}
      forgot={props.forgot}
      notice={notice}
      onBack={props.onBack}
      onChecked={(code, checkedHost) => {
        setNotice(undefined);
        setStep({ name: "welcome", code, checkedHost });
      }}
    />
  );
}

function codeProblemText(language: Language, error: unknown) {
  const words = authWords[language].codeProblems;
  if (error instanceof JoinError) {
    return error.code === "outdated" ? words.outdated : words.doesntWork;
  }
  if (error instanceof CoreError) {
    if (error.code === "invite_ended") {
      return words.ended;
    }
    if (error.code === "too_many_attempts") {
      return words.tooMany;
    }
  }
  return problemText(language, error);
}

function EnterCode(props: {
  host: FoundHost;
  forgot?: boolean;
  notice?: string;
  onBack: () => void;
  onChecked: (code: CheckedCode, checkedHost: CheckedHost) => void;
}) {
  const { language, words } = useWords(authWords);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string | undefined>(props.notice);
  const [working, setWorking] = useState(false);
  const attempt = useAuthAttempt();
  const input = useRef<HTMLInputElement>(null);
  const problemId = useId();
  const hintId = useId();

  const check = async (typed: string) => {
    if (working || typed.length < pairingCodeLength) return;
    setProblem(undefined);
    setWorking(true);
    const signal = attempt.start();
    try {
      const checkedHost = await checkHost(props.host, signal);
      const checked = await checkInviteCode({
        url: props.host.url,
        signal,
        host: {
          hostId: props.host.id,
          homeId: checkedHost.homeId,
          pin: checkedHost.pin,
        },
        code: typed,
      });
      signal.throwIfAborted();
      props.onChecked(checked, checkedHost);
    } catch (error) {
      if (signal.aborted) return;
      setProblem(codeProblemText(language, error));
      setWorking(false);
      // The characters stay, selected, so a typo is fixed in place.
      requestAnimationFrame(() => {
        input.current?.focus();
        input.current?.select();
      });
    }
  };

  return (
    <Sheet
      title={
        props.forgot ? words.forgotPassword : words.joinHome(props.host.name)
      }
      subtitle={props.forgot ? words.enterRecovery : words.enterInvite}
      back={{
        onBack: () => {
          attempt.cancel();
          props.onBack();
        },
      }}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void check(code);
        }}
      >
        <div className="flex flex-col items-center gap-2">
          <InputOTP
            ref={input}
            aria-label={
              props.forgot ? words.recoveryOrPasswordCode : words.inviteCode
            }
            aria-describedby={problem ? `${hintId} ${problemId}` : hintId}
            aria-invalid={problem ? true : undefined}
            maxLength={pairingCodeLength}
            value={code}
            readOnly={working}
            filter={(typed) =>
              [...typed.toUpperCase()]
                .filter((char) => pairingCodeAlphabet.includes(char))
                .join("")
            }
            onChange={(next) => {
              setCode(next);
              setProblem(undefined);
            }}
            onComplete={(full: string) => void check(full)}
            enterKeyHint="go"
            autoComplete="one-time-code"
            autoFocus
          >
            <InputOTPGroup>
              {slots.slice(0, half).map((index) => (
                <InputOTPSlot key={index} index={index} />
              ))}
            </InputOTPGroup>
            <InputOTPSeparator />
            <InputOTPGroup>
              {slots.slice(half).map((index) => (
                <InputOTPSlot key={index} index={index} />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <p
            id={hintId}
            className="m-0 text-center text-[13px] leading-[18px] text-muted-foreground"
          >
            {words.codeHint}
          </p>
        </div>
        {working && <SheetStatus>{words.checkingCode}</SheetStatus>}
        {problem && <FieldProblem id={problemId}>{problem}</FieldProblem>}
        {props.forgot && (
          <div className="flex flex-col items-center gap-1 pt-2 text-center">
            <p className="m-0 text-[13px] leading-[18px] text-balance text-muted-foreground">
              {words.noCode}
            </p>
            {/* For no one else at home: a code made on Sanctum itself. The
                docs open in the browser. */}
            <Button asChild variant="link" size="sm">
              <a href={forgottenPasswordDocs} target="_blank" rel="noreferrer">
                {words.howToMakeCode}
                <ArrowUpRight data-icon="inline-end" aria-hidden="true" />
              </a>
            </Button>
          </div>
        )}
      </form>
    </Sheet>
  );
}

function Welcome(props: {
  host: FoundHost;
  code: CheckedCode;
  checkedHost: CheckedHost;
  onBack: () => void;
  onExpired: () => void;
  onJoined: (host: StoredHost) => void;
}) {
  const { language, words } = useWords(authWords);
  const { person, username: current } = props.code.checked;
  const [username, setUsername] = useState(
    current ?? suggestedUsername(person.name),
  );
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<CredentialProblem>();
  const [working, setWorking] = useState(false);
  const secure = useSecureStorage();
  const attempt = useAuthAttempt();
  const problemId = useId();
  const about = (field: CredentialProblem["field"]) =>
    problem?.field === field ? problemId : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (working) return;
    const invalid = credentialProblem(language, username, password);
    setProblem(invalid);
    if (invalid) return;
    setWorking(true);
    const signal = attempt.start();
    try {
      const shell = getShell();
      const joined = await finishJoin({
        url: props.host.url,
        signal,
        code: props.code,
        username,
        password,
        client: {
          name: await shell.deviceName(),
          platform: shell.platform,
        },
      });
      const stored = await rememberSignIn(
        props.host,
        joined,
        props.checkedHost,
        signal,
      );
      signal.throwIfAborted();
      props.onJoined(stored);
    } catch (error) {
      if (signal.aborted) return;
      setWorking(false);
      if (error instanceof CoreError && error.code === "username_taken") {
        setProblem({
          field: "username",
          text: words.codeProblems.usernameTaken,
        });
        return;
      }
      if (error instanceof CoreError && error.code === "expired") {
        props.onExpired();
        return;
      }
      if (error instanceof CoreError && error.code === "invite_ended") {
        setProblem({
          text: words.codeProblems.ended,
        });
        return;
      }
      setProblem({ text: problemText(language, error) });
    }
  };

  const problemLine = (field: CredentialProblem["field"]) =>
    problem && problem.field === field ? (
      <FieldProblem id={problemId}>{problem.text}</FieldProblem>
    ) : null;

  // Someone who already signs in chooses a new password.
  const back = current !== null;
  return (
    <Sheet
      title={back ? words.welcomeBack(person.name) : words.welcome(person.name)}
      subtitle={
        back ? words.chooseNewPassword : words.chooseSignIn(props.host.name)
      }
      back={{
        disabled: working,
        onBack: () => {
          attempt.cancel();
          props.onBack();
        },
      }}
    >
      <form className="flex flex-col gap-5" onSubmit={submit}>
        <div className="flex justify-center">
          <Avatar name={person.name} colour={person.colour} size="lg" />
        </div>
        <SheetField
          label={words.username}
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          hint={words.usernameHint}
          problemId={about("username")}
          required
        />
        {problemLine("username")}
        <SheetField
          label={back ? words.newPassword : words.password}
          type="password"
          revealable
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          hint={words.passwordHint}
          problemId={about("password")}
          required
          autoFocus
        />
        {problemLine("password")}
        {problemLine(undefined)}
        <StorageNotice secure={secure} />
        <SheetActions>
          <Button
            variant="default"
            size="lg"
            type="submit"
            className="mt-3 w-full"
            disabled={working}
          >
            {working ? (
              <Busy>{back ? words.signingIn : words.joining}</Busy>
            ) : back ? (
              words.signIn
            ) : (
              words.join
            )}
          </Button>
          <p className="m-0 text-center text-[13px] leading-[18px] text-muted-foreground">
            {words.dashboardNext(props.host.name)}
          </p>
        </SheetActions>
      </form>
    </Sheet>
  );
}
