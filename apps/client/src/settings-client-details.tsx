import type {
  ClientInfo,
  PersonInfo,
  SetClientDrawing,
} from "@meetsanctum/auth-protocol";
import {
  Button,
  Input,
  Problem,
  Switch,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { Lock, LockOpen } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { useAuthAttempt } from "./auth/use-auth-attempt";
import { ClientOwnerMark } from "./client-owner-mark";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import { coreJson } from "./core-fetch";
import { problemReason } from "./device-parts";
import { isDrawingChoices } from "./effects";
import {
  lastSeenFact,
  linkedDevicesWords,
  whoseText,
} from "./linked-devices-words";
import { firstName } from "./people/sentences";
import { platformName } from "./platforms";

// Settings → Linked Devices → a device's Details: what is known of it, its
// name, which Rename turns into a field in place, its Reduce effects and
// Reduce motion and, under Extras, its big lights switch, applied as they
// are set, and signing it out, a step of its own in the same dialog. Any device does this to any device. Everything
// shown comes with the list, so its reading every few seconds keeps an
// open dialog current.

/** A change saved here, as the core now has it, for the list to show at once. */
export type ClientChange = { id: string } & Partial<
  Pick<
    ClientInfo,
    "name" | "reduceEffects" | "reduceMotion" | "bigLightsSwitch"
  >
>;

type DrawingChange = Omit<SetClientDrawing, "id">;
type Failure = { title: string; reason: string };

const label = "text-[13px] leading-[18px] font-medium text-muted-foreground";

export function ClientDetails(props: {
  /** The device whose Details are open, as the list last read it. */
  client?: ClientInfo;
  person?: PersonInfo;
  displaysOff: boolean;
  onClose: () => void;
  onChanged: (change: ClientChange) => void;
  onSignedOut: () => void;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<ClientInfo>(undefined);
  if (props.client) last.current = props.client;
  const client = last.current;
  const openId = props.client?.id;
  const clock = useHomeClock();
  const { language, words } = useWords(linkedDevicesWords);
  const [signingOut, setSigningOut] = useState(false);
  // The name being typed, while the title is a field.
  const [name, setName] = useState<string>();
  const [renameProblem, setRenameProblem] = useState<Failure>();
  const [signOutProblem, setSignOutProblem] = useState<Failure>();
  const [working, setWorking] = useState(false);
  // Drawing unmounts during sign-out, but its save still has to finish first.
  const savingDrawing = useRef(false);
  const { start: startRename, cancel: cancelRename } = useAuthAttempt();
  const { start: startSignOut, cancel: cancelSignOut } = useAuthAttempt();
  const renameButton = useRef<HTMLButtonElement>(null);
  const signOutButton = useRef<HTMLButtonElement>(null);
  // Where focus goes once the step or the field it was in is gone.
  const focusNext = useRef<"rename" | "signOut">(undefined);

  // Each opening starts on the details, with nothing typed.
  useLayoutEffect(() => {
    if (!openId) return;
    setSigningOut(false);
    setName(undefined);
    setRenameProblem(undefined);
    setSignOutProblem(undefined);
    setWorking(false);
    return () => {
      cancelRename();
      cancelSignOut();
    };
  }, [openId, cancelRename, cancelSignOut]);

  useEffect(() => {
    const target = focusNext.current;
    focusNext.current = undefined;
    if (target === "rename") renameButton.current?.focus();
    if (target === "signOut") signOutButton.current?.focus();
  });

  if (!client) return null;

  const isRenaming = name !== undefined;
  const dropName = () => {
    cancelRename();
    setName(undefined);
    setRenameProblem(undefined);
    setWorking(false);
    focusNext.current = "rename";
  };

  // Saves the typed name; true once it is saved, or when there was nothing
  // to save.
  const saveName = async () => {
    const typed = name?.trim();
    if (!typed || typed === client.name) {
      if (isRenaming) dropName();
      return true;
    }
    const signal = startRename();
    setWorking(true);
    setRenameProblem(undefined);
    try {
      await coreJson("/api/auth/clients/rename", {
        method: "POST",
        signal,
        json: { id: client.id, name: typed },
      });
      signal.throwIfAborted();
      props.onChanged({ id: client.id, name: typed });
      setName(undefined);
      setWorking(false);
      focusNext.current = "rename";
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      setRenameProblem({
        title: words.notRenamed(client.name),
        reason: problemReason(language, error),
      });
      setWorking(false);
      return false;
    }
  };

  const submitName = (event: FormEvent) => {
    event.preventDefault();
    void saveName();
  };

  // Leaving the field or Save drops the name, except for moves between
  // them or to Done.
  const leaveField = (event: FocusEvent<HTMLElement>) => {
    const to = event.relatedTarget;
    if (to instanceof HTMLElement && to.dataset.keepsName !== undefined) return;
    if (!working) dropName();
  };

  // Done keeps a typed name, as Done does everywhere.
  const done = async () => {
    if (isRenaming && !(await saveName())) return;
    props.onClose();
  };

  const confirmSignOut = async () => {
    const signal = startSignOut();
    setWorking(true);
    setSignOutProblem(undefined);
    try {
      await coreJson("/api/auth/clients/revoke", {
        method: "POST",
        signal,
        json: { id: client.id },
      });
      signal.throwIfAborted();
      props.onSignedOut();
      props.onClose();
    } catch (error) {
      if (signal.aborted) return;
      setSignOutProblem({
        title: words.notSignedOut(client.name),
        reason: problemReason(language, error),
      });
      setWorking(false);
    }
  };

  const backToDetails = () => {
    cancelSignOut();
    setSigningOut(false);
    setSignOutProblem(undefined);
    setWorking(false);
    focusNext.current = "signOut";
  };

  const encrypted = client.transport !== "display";
  const facts = words.facts;
  return (
    <Dialog
      open={!!props.client}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent
        lang={language}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        showCloseButton={false}
        // Only the sign-out step has a description.
        {...(!signingOut && { "aria-describedby": undefined })}
        // Escape closes the innermost first: the field, then the sign-out
        // step, then the dialog.
        onEscapeKeyDown={(event) => {
          if (isRenaming) {
            event.preventDefault();
            dropName();
          } else if (signingOut) {
            event.preventDefault();
            backToDetails();
          }
        }}
      >
        {signingOut ? (
          <>
            <DialogHeader>
              <DialogTitle>{words.signOutTitle(client.name)}</DialogTitle>
              <DialogDescription>
                {client.kind === "shared"
                  ? words.signOutShared
                  : props.person
                    ? words.signsInAgain(firstName(props.person.name))
                    : words.itsPersonSignsInAgain}
              </DialogDescription>
            </DialogHeader>
            {signOutProblem && (
              <Problem title={signOutProblem.title}>
                {signOutProblem.reason}
              </Problem>
            )}
            {/* No form: Return never signs a device out. */}
            <DialogFooter>
              <Button variant="outline" onClick={backToDetails} autoFocus>
                {words.cancel}
              </Button>
              <Button
                variant="destructive"
                disabled={working}
                onClick={() => void confirmSignOut()}
              >
                {words.signOut}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              {isRenaming ? (
                <form
                  onSubmit={submitName}
                  className="flex min-w-0 items-center gap-3"
                >
                  <DialogTitle className="sr-only">{client.name}</DialogTitle>
                  <Input
                    data-keeps-name=""
                    aria-label={words.newName}
                    value={name}
                    maxLength={60}
                    autoFocus
                    onFocus={(event) => event.currentTarget.select()}
                    onChange={(event) => setName(event.target.value)}
                    onBlur={leaveField}
                    className="min-w-0 flex-1 text-base font-medium"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    data-keeps-name=""
                    onBlur={leaveField}
                    // A press keeps focus in the field, so it isn't left.
                    onMouseDown={(event) => event.preventDefault()}
                    disabled={working || !name.trim()}
                  >
                    {words.save}
                  </Button>
                </form>
              ) : (
                <div className="flex min-w-0 items-center gap-3">
                  <DialogTitle className="min-w-0 flex-1 truncate leading-8">
                    {client.name}
                  </DialogTitle>
                  <Button
                    ref={renameButton}
                    variant="outline"
                    size="sm"
                    onClick={() => setName(client.name)}
                  >
                    {words.rename}
                  </Button>
                </div>
              )}
              {renameProblem && (
                <Problem title={renameProblem.title}>
                  {renameProblem.reason}
                </Problem>
              )}
            </div>
            <dl className="m-0 flex flex-col rounded-lg bg-card px-4 py-1.5 text-card-foreground">
              <Fact label={facts.belongsTo}>
                <span className="inline-flex items-center gap-2">
                  <ClientOwnerMark client={client} person={props.person} />
                  {whoseText(clock.language, client, props.person)}
                </span>
              </Fact>
              <Fact label={facts.device}>
                {platformName(clock.language, client.platform)}
              </Fact>
              <Fact label={facts.lastSeen}>
                {lastSeenFact(clock, client, undefined, props.displaysOff)}
              </Fact>
              <Fact label={facts.connection}>
                <span
                  className={`inline-flex items-center gap-1.5 font-medium ${encrypted ? "text-green" : "text-orange"}`}
                >
                  {encrypted ? (
                    <Lock aria-hidden="true" className="size-3.5" />
                  ) : (
                    <LockOpen aria-hidden="true" className="size-3.5" />
                  )}
                  {encrypted ? facts.encrypted : facts.notEncrypted}
                </span>
              </Fact>
              {client.address && (
                <Fact label={facts.address}>{client.address}</Fact>
              )}
              <Fact label={facts.added}>
                {clock.dayText(new Date(client.createdAt))}
              </Fact>
            </dl>
            <Drawing
              client={client}
              saving={savingDrawing}
              onChanged={props.onChanged}
            />
            {/* One line at every width: Sign out, or where to sign out,
                leading, and Done at the end. */}
            <div className="flex items-center gap-3">
              {client.current ? (
                // Signing out of this device is in the account menu.
                <p className={`m-0 flex-1 ${label}`}>{words.signOutHere}</p>
              ) : (
                <Button
                  ref={signOutButton}
                  variant="destructive"
                  className="me-auto"
                  onClick={() => {
                    setSigningOut(true);
                    setName(undefined);
                    setRenameProblem(undefined);
                  }}
                >
                  {words.signOut}
                </Button>
              )}
              <Button
                data-keeps-name=""
                className="ms-auto"
                onMouseDown={(event) => event.preventDefault()}
                disabled={working}
                onClick={() => void done()}
              >
                {words.drawing.done}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

// One fact: its label, then its value at the end of the line.
function Fact(props: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-4 py-2">
      <dt className="shrink-0 text-muted-foreground">{props.label}</dt>
      <dd className="m-0 min-w-0 text-end break-words">{props.children}</dd>
    </div>
  );
}

// Reduce effects and Reduce motion for the device, and under Extras its big
// lights switch, each a switch of its own, applied as set. One save at a
// time, so they reach the core in order; a press while one is on its way is
// let go. The switches stay enabled, so focus stays.
function Drawing(props: {
  client: ClientInfo;
  saving: RefObject<boolean>;
  onChanged: (change: ClientChange) => void;
}) {
  const { client } = props;
  const { language, words: all } = useWords(linkedDevicesWords);
  const words = all.drawing;
  const { saving } = props;
  const [pending, setPending] = useState<{
    id: string;
    change: DrawingChange;
  }>();
  const [problem, setProblem] = useState<Failure>();
  const id = useId();

  // A core from before the two were switches can't take them, and one
  // from before the big lights switch can't take that.
  const supported = isDrawingChoices(client);
  const extrasSupported = typeof client.bigLightsSwitch === "boolean";
  const draft = pending?.id === client.id ? pending.change : undefined;
  const effects = draft?.reduceEffects ?? client.reduceEffects;
  const motion = draft?.reduceMotion ?? client.reduceMotion;
  const bigSwitch = draft?.bigLightsSwitch ?? client.bigLightsSwitch;

  const save = async (change: DrawingChange) => {
    const canSave = "bigLightsSwitch" in change ? extrasSupported : supported;
    if (!canSave || saving.current) return;
    saving.current = true;
    const forId = client.id;
    setPending({ id: forId, change });
    setProblem(undefined);
    try {
      const saved = await coreJson<ClientInfo>("/api/auth/clients/drawing", {
        method: "POST",
        json: { id: forId, ...change } satisfies SetClientDrawing,
      });
      // Only the switch pressed is taken from the answer: the others may
      // have changed since.
      props.onChanged({
        id: saved.id,
        ...("reduceEffects" in change && {
          reduceEffects: saved.reduceEffects,
        }),
        ...("reduceMotion" in change && { reduceMotion: saved.reduceMotion }),
        ...("bigLightsSwitch" in change && {
          bigLightsSwitch: saved.bigLightsSwitch,
        }),
      });
    } catch (error) {
      const title =
        "reduceEffects" in change
          ? change.reduceEffects
            ? words.effectsNotOn
            : words.effectsNotOff
          : "reduceMotion" in change
            ? change.reduceMotion
              ? words.motionNotOn
              : words.motionNotOff
            : change.bigLightsSwitch
              ? words.bigLightsSwitchNotOn
              : words.bigLightsSwitchNotOff;
      setProblem({ title, reason: problemReason(language, error) });
    } finally {
      saving.current = false;
      setPending(undefined);
    }
  };

  return (
    <>
      <section
        aria-labelledby={`${id}-heading`}
        className="flex flex-col gap-2"
      >
        <h3 id={`${id}-heading`} className={`m-0 ${label}`}>
          {all.effectsAndMotion}
        </h3>
        <div className="flex flex-col gap-4 rounded-lg bg-card px-4 py-3.5 text-card-foreground">
          {supported ? (
            <>
              <Setting
                id={`${id}-effects`}
                title={words.reduceEffects}
                about={words.reduceEffectsAbout}
                on={effects}
                onChange={(on) => void save({ reduceEffects: on })}
              />
              <Setting
                id={`${id}-motion`}
                title={words.reduceMotion}
                about={words.reduceMotionAbout}
                on={motion}
                onChange={(on) => void save({ reduceMotion: on })}
              />
            </>
          ) : (
            <p className={`m-0 ${label}`}>{words.needsUpdate}</p>
          )}
        </div>
      </section>
      {/* A core from before both says to update once, above. */}
      {(supported || extrasSupported) && (
        <section
          aria-labelledby={`${id}-extras-heading`}
          className="flex flex-col gap-2"
        >
          <h3 id={`${id}-extras-heading`} className={`m-0 ${label}`}>
            {all.extras}
          </h3>
          <div className="flex flex-col gap-4 rounded-lg bg-card px-4 py-3.5 text-card-foreground">
            {extrasSupported ? (
              <Setting
                id={`${id}-big-lights-switch`}
                title={words.bigLightsSwitch}
                about={words.bigLightsSwitchAbout}
                on={bigSwitch}
                onChange={(on) => void save({ bigLightsSwitch: on })}
              />
            ) : (
              <p className={`m-0 ${label}`}>{words.needsUpdate}</p>
            )}
          </div>
        </section>
      )}
      {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
    </>
  );
}

// One setting: its name and its switch, and under them what it does.
function Setting(props: {
  id: string;
  title: string;
  about: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={props.id} className="text-sm font-medium">
          {props.title}
        </label>
        <Switch
          id={props.id}
          aria-describedby={`${props.id}-about`}
          checked={props.on}
          onCheckedChange={props.onChange}
        />
      </div>
      <span id={`${props.id}-about`} className={label}>
        {props.about}
      </span>
    </div>
  );
}
