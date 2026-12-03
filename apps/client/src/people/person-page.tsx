import type {
  ChangePerson,
  ClientInfo,
  InviteInfo,
  Me,
  PersonInfo,
  RemoveLogin,
  RemovePerson,
} from "@meetsanctum/auth-protocol";
import {
  Button,
  Input,
  PageBar,
  Problem,
  useHomeClock,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import type { Language } from "@meetsanctum/app-sdk";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { ColourPicker } from "../colour-picker";
import { Avatar, BackButton, Row, Section } from "../components";
import { CoreError, coreJson } from "../core-fetch";
import { problemReason } from "../device-parts";
import { followsLanguages } from "../language";
import { linkedDevicesWords, usedText } from "../linked-devices-words";
import { platformName } from "../platforms";
import { settingsTitles } from "../settings-title-words";
import { shellWords } from "../shell-words";
import { ChangePassword } from "./change-password";
import { Confirm, type Asking } from "./confirm";
import { InviteDialog, type Inviting } from "./invite-dialog";
import { PersonLanguage } from "./person-language";
import { cancelInvite } from "./invites";
import { SignInCard } from "./sign-in-card";
import { devicesOf, holdsLastSignIn, signInOf, usePeople } from "./data";
import { peopleWords } from "./people-words";
import { agentsGoText, firstName, signsOutText } from "./sentences";

// A person's page in Settings → People: their name and colour, the language
// their own devices show where screens follow languages, how they sign in,
// the devices signed in as them, and at its foot removing their
// sign-in or them, each with a line on what it does. Removing either signs
// their devices out at once, so each asks first, naming what ends. The core
// keeps the home's last sign-in, and the page says so before anyone
// presses. On your own page, on a device signed in as you, Change password
// takes Reset password's place.

const label = "text-[13px] leading-[18px] font-medium text-muted-foreground";

export function PersonPage(props: {
  live: LiveFeed;
  personId: string;
  // Who this device is signed in as, if anyone.
  me?: Me;
  // Just added: asks whether they will sign in, once.
  ask?: boolean;
  // The home's language, which theirs is the same as until they pick one.
  homeLanguage?: Language;
  back: () => void;
  backTo?: string;
}) {
  const { data, failed, problem, refresh } = usePeople(props.live, true);
  const { language, words } = useWords(peopleWords);
  const { words: shell } = useWords(shellWords);
  const [asking, setAsking] = useState<Asking>();
  const [inviting, setInviting] = useState<Inviting>();
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);
  // Shown beside Password until the page is left.
  const [changed, setChanged] = useState(false);
  const changeTrigger = useRef<HTMLButtonElement>(null);
  const person = data?.people.find((each) => each.id === props.personId);
  const { back } = props;

  // A person just added: whether they will sign in, asked once.
  const asked = useRef(false);
  useEffect(() => {
    if (!props.ask || asked.current || !person) return;
    asked.current = true;
    setInviting({ person, kind: "invite", ask: true });
  }, [props.ask, person]);

  // Removed here or elsewhere: the page has nothing left to show.
  const gone = !!data && !person;
  useEffect(() => {
    if (gone) back();
  }, [gone, back]);

  const bar = (
    <PageBar
      title={person?.name ?? ""}
      leading={<BackButton to={props.backTo} onBack={back} />}
    />
  );
  const loadError = failed && (
    <div lang={language} className="flex shrink-0 flex-col items-start gap-2">
      <Problem
        title={
          person ? words.mayBeOutOfDate(person.name) : words.personNotLoaded
        }
      >
        {problem}
      </Problem>
      <Button variant="outline" onClick={() => void refresh()}>
        {shell.tryAgain}
      </Button>
    </div>
  );
  if (!data || !person)
    return (
      <>
        {bar}
        {loadError}
      </>
    );

  const signIn = signInOf(data, person.id);
  const devices = devicesOf(data.clients, person.id);
  const isLast = holdsLastSignIn(data, person.id);
  const own =
    props.me?.client.kind === "personal" && props.me.person?.id === person.id;
  const done = async () => {
    await refresh();
  };
  const askCancelCode = (code: InviteInfo, trigger: HTMLButtonElement) => {
    const reset = code.kind === "reset";
    setAsking({
      text: ({ people: words }) => ({
        title: reset ? words.cancelPasswordCodeTitle : words.cancelInviteTitle,
        description: reset ? words.passwordCodeStops : words.inviteCodeStops,
        confirm: reset ? words.cancelCode : words.cancelInvite,
        failed: reset
          ? words.passwordCodeNotCancelled(person.name)
          : words.inviteNotCancelled(person.name),
      }),
      trigger,
      run: async () => {
        try {
          await cancelInvite(code.personId, code.id);
        } finally {
          await done();
        }
      },
      problem: (error, { language, people: words }) =>
        error instanceof CoreError &&
        (error.code === "invite_changed" || error.code === "not_found")
          ? words.codeNoLongerActive
          : problemReason(language, error),
    });
  };

  function askRemoval(
    snapshot: NonNullable<typeof data>,
    target: PersonInfo,
    kind: "sign-in" | "person",
    trigger: HTMLButtonElement,
  ) {
    const signIn = signInOf(snapshot, target.id);
    const devices = devicesOf(snapshot.clients, target.id);
    const name = firstName(target.name);
    const removePerson = kind === "person";
    const endsReset = signIn.state === "signs-in" && !!signIn.reset;
    const endsInvite = signIn.state === "invited" && removePerson;
    setAsking({
      text: ({ language, people: words }) => ({
        title: removePerson
          ? words.removePersonTitle(target.name)
          : words.removeSignInTitle(target.name),
        description: [
          removePerson
            ? signIn.state === "signs-in" && words.signInEnds(name)
            : words.staysInPeople(name),
          signsOutText(language, devices),
          endsReset && words.passwordCodeStops,
          endsInvite && words.inviteCodeStops,
          removePerson && agentsGoText(language, snapshot.agents, target),
          removePerson && words.addAgain(name),
        ]
          .filter(Boolean)
          .join(" "),
        confirm: removePerson ? words.remove : words.removeSignIn,
        failed: removePerson
          ? words.personNotRemoved(target.name)
          : words.signInNotRemoved(target.name),
      }),
      trigger,
      run: async () => {
        if (removePerson) {
          await coreJson("/api/people/remove", {
            method: "POST",
            json: { id: target.id } satisfies RemovePerson,
          });
        } else {
          await coreJson("/api/auth/logins/remove", {
            method: "POST",
            json: { personId: target.id } satisfies RemoveLogin,
          });
        }
        await done();
      },
      problem: (error, { language }) =>
        lastSignInProblem(language, target, error),
    });
  }

  return (
    <div lang={language} className="contents">
      {bar}
      {loadError}
      <NameAndColour
        // A change saved elsewhere starts the fields afresh.
        key={`${person.name}|${person.colour}`}
        person={person}
        working={saving}
        onWorkingChange={setSaving}
        onSaved={done}
      />
      {followsLanguages() && (
        <PersonLanguage
          person={person}
          homeLanguage={props.homeLanguage}
          onSaved={done}
        />
      )}
      <SignInCard
        person={person}
        signIn={signIn}
        own={own}
        changed={changed}
        stale={failed}
        changeTrigger={changeTrigger}
        onChangePassword={() => setChanging(true)}
        onInvite={(kind) =>
          setInviting({
            person,
            kind,
            replacesInviteId:
              kind === "invite" && signIn.state === "invited"
                ? signIn.invite.id
                : kind === "recovery" && signIn.state === "signs-in"
                  ? signIn.recovery?.id
                  : undefined,
            username: signIn.state === "signs-in" ? signIn.username : undefined,
          })
        }
        onCancelCode={askCancelCode}
      />
      {(signIn.state === "signs-in" || devices.length > 0) && (
        <Devices
          person={person}
          devices={devices}
          stale={failed}
          onSignOut={(client, trigger) =>
            setAsking({
              text: ({ linked }) => ({
                title: linked.signOutTitle(client.name),
                description: linked.signsInAgain(firstName(person.name)),
                confirm: linked.signOut,
                failed: linked.notSignedOut(client.name),
              }),
              trigger,
              run: async () => {
                await coreJson("/api/auth/clients/revoke", {
                  method: "POST",
                  json: { id: client.id },
                });
                await done();
              },
              problem: (error, { language }) => problemReason(language, error),
            })
          }
        />
      )}
      <Removals
        person={person}
        own={own}
        signsIn={signIn.state === "signs-in"}
        hasDevices={devices.length > 0}
        isLast={isLast}
        stale={failed}
        onRemove={(kind, trigger) => askRemoval(data, person, kind, trigger)}
      />
      <Confirm asking={asking} onClose={() => setAsking(undefined)} />
      {own && signIn.state === "signs-in" && (
        <ChangePassword
          open={changing}
          onOpenChange={setChanging}
          username={signIn.username}
          trigger={changeTrigger}
          onChanged={() => {
            setChanged(true);
            // A code for a new password waiting for you ended with it.
            void refresh();
          }}
        />
      )}
      <InviteDialog
        inviting={inviting}
        onClose={() => setInviting(undefined)}
        onRefresh={() => void refresh()}
      />
    </div>
  );
}

function lastSignInProblem(
  language: Language,
  person: PersonInfo,
  error: unknown,
) {
  return error instanceof CoreError && error.code === "last_login"
    ? peopleWords[language].onlySignIn(person.name)
    : problemReason(language, error);
}

function NameAndColour(props: {
  person: PersonInfo;
  working: boolean;
  onWorkingChange: (working: boolean) => void;
  onSaved: () => Promise<void>;
}) {
  const ids = useId();
  const { language, words } = useWords(peopleWords);
  const { words: shell } = useWords(shellWords);
  const { person, working } = props;
  const [name, setName] = useState(person.name);
  const [colour, setColour] = useState(person.colour);
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const trimmed = name.trim();
  const changes: Omit<ChangePerson, "id"> = {
    ...(trimmed !== person.name && { name: trimmed }),
    ...(colour !== person.colour && { colour }),
  };
  const unchanged = Object.keys(changes).length === 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (working || !trimmed || unchanged) return;
    props.onWorkingChange(true);
    setProblem(undefined);
    try {
      await coreJson<PersonInfo>("/api/people/update", {
        method: "POST",
        json: { id: person.id, ...changes } satisfies ChangePerson,
      });
      await props.onSaved();
    } catch (error) {
      setProblem({
        title:
          changes.name && changes.colour
            ? words.changesNotSaved(person.name)
            : changes.name
              ? words.notRenamed(person.name)
              : words.colourNotChanged(person.name),
        reason: problemReason(language, error),
      });
    } finally {
      props.onWorkingChange(false);
    }
  };

  return (
    <Section id={`${ids}-name-and-colour`} title={words.nameAndColour}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex items-end gap-4">
          <span className="mb-0.5">
            <Avatar name={name} colour={colour} size="lg" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <label htmlFor={`${ids}-name`} className={label}>
              {shell.name}
            </label>
            <Input
              id={`${ids}-name`}
              value={name}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                setProblem(undefined);
              }}
              className="bg-background"
              disabled={working}
              required
            />
          </div>
        </div>
        <ColourPicker
          legend={words.colour}
          name={`${ids}-colour`}
          value={colour}
          onChange={(value) => {
            setColour(value);
            setProblem(undefined);
          }}
          surface="var(--card)"
          disabled={working}
        />
        {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
        <Button
          type="submit"
          className="self-start"
          disabled={working || !trimmed || unchanged}
        >
          {shell.save}
        </Button>
      </form>
    </Section>
  );
}

// At the page's foot, what removes: the sign-in, while there is one, and
// the person. Each says what it does under it; the home's last sign-in
// keeps both dimmed in place, with why.
function Removals(props: {
  person: PersonInfo;
  own: boolean;
  signsIn: boolean;
  hasDevices: boolean;
  isLast: boolean;
  stale: boolean;
  onRemove: (kind: "sign-in" | "person", trigger: HTMLButtonElement) => void;
}) {
  const { words } = useWords(peopleWords);
  const { person, own, isLast } = props;
  const name = firstName(person.name);
  const noteId = `${person.id}-last`;
  const signOut = own ? words.yourDevicesSignOut : words.devicesSignOut(name);
  const removal = (
    kind: "sign-in" | "person",
    action: string,
    description: string,
  ) => (
    <div className="flex flex-col items-start gap-2">
      <Button
        variant="destructive"
        disabled={isLast || props.stale}
        aria-describedby={isLast ? noteId : `${person.id}-remove-${kind}`}
        onClick={(event) => props.onRemove(kind, event.currentTarget)}
      >
        {action}
      </Button>
      {!isLast && (
        <p id={`${person.id}-remove-${kind}`} className={`m-0 ${label}`}>
          {description}
        </p>
      )}
    </div>
  );
  return (
    <div className="flex shrink-0 flex-col items-start gap-6">
      {props.signsIn &&
        removal(
          "sign-in",
          words.removeSignIn,
          [
            own ? words.youStayButCantSignIn : words.staysButCantSignIn(name),
            props.hasDevices && signOut,
          ]
            .filter(Boolean)
            .join(" "),
        )}
      {removal(
        "person",
        words.removePerson(person.name),
        props.hasDevices
          ? own
            ? words.youLeaveAndSignOut
            : words.leavesAndSignOut(name)
          : own
            ? words.youLeave
            : words.leaves(name),
      )}
      {isLast && (
        <p id={noteId} className={`m-0 ${label}`}>
          {words.onlySignIn(person.name)}
        </p>
      )}
    </div>
  );
}

function Devices(props: {
  person: PersonInfo;
  devices: ClientInfo[];
  stale: boolean;
  onSignOut: (client: ClientInfo, trigger: HTMLButtonElement) => void;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(peopleWords);
  const { words: titles } = useWords(settingsTitles);
  const { words: linked } = useWords(linkedDevicesWords);
  return (
    <Section id={`${props.person.id}-devices`} title={titles.linkedDevices}>
      {props.devices.length === 0 ? (
        <p className={`m-0 ${label}`}>
          {words.noDevice(firstName(props.person.name))}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {props.devices.map((client) => (
            <li key={client.id} className="flex items-center gap-3">
              <Row
                title={client.name}
                detail={words.deviceLine(
                  platformName(language, client.platform),
                  usedText(clock, client, undefined, language),
                )}
              />
              {/* Signing out of this device is in the account menu. */}
              {!client.current && (
                <Button
                  variant="outline"
                  size="sm"
                  className="ms-auto"
                  aria-label={words.signOutDevice(client.name)}
                  disabled={props.stale}
                  onClick={(event) =>
                    props.onSignOut(client, event.currentTarget)
                  }
                >
                  {linked.signOut}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
