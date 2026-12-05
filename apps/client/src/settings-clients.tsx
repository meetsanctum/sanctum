import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type {
  ClientInfo,
  PersonInfo,
  SetClientDrawing,
  WallDisplays,
} from "@meetsanctum/auth-protocol";
import {
  Button,
  Input,
  Problem,
  useHomeClock,
  useWords,
} from "@meetsanctum/ui-sdk";
import { EllipsisVertical, Gauge, House, LogOut, Pencil } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { ApproveDevice } from "./approve-device";
import { useAuthAttempt } from "./auth/use-auth-attempt";
import { Avatar, Row, Section } from "./components";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "./components/ui/dropdown-menu";
import { coreJson, CoreError } from "./core-fetch";
import { problemReason } from "./device-parts";
import { linkedDevicesWords, usedText } from "./linked-devices-words";
import { firstName } from "./people/sentences";
import { platformName } from "./platforms";
import { ClientDrawing, drawnText } from "./settings-client-drawing";
import { settingsTitles } from "./settings-title-words";
import { WallDisplaysSection } from "./settings-wall-displays";
import { everyWhileShown } from "./while-shown";

// Settings → Linked Devices: every device that shows the home, with its
// person or Shared, its platform and when it was last used, in the words a
// person's page uses: to the day, never a time, since shared screens show
// this page too. Every device sees and manages every linked device and adds
// shared ones. Signing one out ends it at once.

// A client's line, in the clock's language: whose it is, its platform, when
// it was last used and what it draws with. A wall display says so in place
// of its platform, that wall displays are off while they are, and where it
// connects from, since it connects without encryption.
export function clientDetail(
  clock: HomeClock,
  client: ClientInfo,
  person: PersonInfo | undefined,
  now?: Date,
  displaysOff = false,
) {
  const words = linkedDevicesWords[clock.language];
  const display = client.transport === "display";
  return [
    client.kind === "shared" ? words.shared : (person?.name ?? words.personal),
    display
      ? words.wallDisplays.wallDisplay
      : platformName(clock.language, client.platform),
    display && displaysOff
      ? words.wallDisplays.off
      : usedText(clock, client, now),
    display && client.address
      ? words.wallDisplays.notEncrypted(client.address)
      : undefined,
    drawnText(clock.language, client),
  ]
    .filter(Boolean)
    .join(" · ");
}

type EditNameOrRemove = {
  action: "rename" | "remove";
  client: ClientInfo;
};
type Editing = EditNameOrRemove | { action: "drawing"; client: ClientInfo };

export function ClientsSection(props: {
  // The way back of Settings' Linked Devices page, which it is the whole of.
  page?: ReactNode;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(linkedDevicesWords);
  const { words: titles } = useWords(settingsTitles);
  const [clients, setClients] = useState<ClientInfo[]>();
  const [people, setPeople] = useState<PersonInfo[]>([]);
  const [displays, setDisplays] = useState<WallDisplays | null>(null);
  const [editing, setEditing] = useState<Editing>();
  const [adding, setAdding] = useState(false);
  const refreshId = useRef(0);
  const lastAppliedRefresh = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++refreshId.current;
    const [nextClients, nextPeople, nextDisplays] = await Promise.all([
      coreJson<ClientInfo[]>("/api/auth/clients"),
      coreJson<PersonInfo[]>("/api/people"),
      // A core without wall displays answers 404: no card. Another
      // failure keeps what was read last.
      coreJson<WallDisplays>("/api/displays").catch((error: unknown) =>
        error instanceof CoreError && error.status === 404 ? null : undefined,
      ),
    ]);
    if (id < lastAppliedRefresh.current) return;
    lastAppliedRefresh.current = id;
    setClients(nextClients);
    setPeople(nextPeople);
    if (nextDisplays !== undefined) setDisplays(nextDisplays);
  }, []);

  // A saved switch shows at once, a read already on its way is let go,
  // since it can hold the old value, and the list read afresh, in case
  // another client changed something meanwhile. Only the switch pressed is
  // taken from the save's answer: the other may have changed since.
  const drawingChanged = (saved: SetClientDrawing) => {
    lastAppliedRefresh.current = ++refreshId.current;
    setClients((current) =>
      current?.map((client) =>
        client.id === saved.id
          ? {
              ...client,
              reduceEffects: saved.reduceEffects ?? client.reduceEffects,
              reduceMotion: saved.reduceMotion ?? client.reduceMotion,
            }
          : client,
      ),
    );
    void refresh().catch(() => undefined);
  };

  const update = useCallback(
    () => void refresh().catch(() => undefined),
    [refresh],
  );

  // A device approved here shows up once it collects its token, and
  // last-seen times move on.
  useEffect(() => {
    update();
    const stopPolling = everyWhileShown(5_000, update);
    return () => stopPolling();
  }, [update]);

  return (
    <>
      <Section
        id="settings-clients"
        title={titles.linkedDevices}
        titleLang={language}
        action={
          <Button onClick={() => setAdding(true)}>{words.addShared}</Button>
        }
        page={props.page ?? null}
      >
        {clients && (
          <ul lang={language} className="m-0 flex list-none flex-col gap-3 p-0">
            {clients.map((client) => {
              const person = people.find(({ id }) => id === client.personId);
              return (
                <li key={client.id} className="flex items-center gap-3">
                  {person ? (
                    <Avatar name={person.name} colour={person.colour} />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="flex size-8 shrink-0 items-center justify-center rounded-full bg-foreground/8"
                    >
                      <House className="size-4" />
                    </span>
                  )}
                  <Row
                    title={client.name}
                    detail={clientDetail(
                      clock,
                      client,
                      person,
                      undefined,
                      displays?.on === false,
                    )}
                  />
                  <ClientMenu
                    client={client}
                    person={person?.name}
                    onEdit={(action) => setEditing({ action, client })}
                  />
                </li>
              );
            })}
          </ul>
        )}
        <ClientDrawing
          client={
            editing?.action === "drawing"
              ? (clients?.find(({ id }) => id === editing.client.id) ??
                editing.client)
              : undefined
          }
          onClose={() => setEditing(undefined)}
          onChanged={drawingChanged}
        />
        <EditClient
          editing={editing?.action === "drawing" ? undefined : editing}
          people={people}
          onClose={() => setEditing(undefined)}
          onDone={() => void refresh().catch(() => undefined)}
        />
        <ApproveDevice
          open={adding}
          onOpenChange={setAdding}
          onApproved={() => void refresh().catch(() => undefined)}
        />
      </Section>
      <WallDisplaysSection
        displays={displays}
        paired={(clients ?? []).filter(
          ({ transport }) => transport === "display",
        )}
        current={clients?.find(({ current }) => current)}
        onChanged={update}
      />
    </>
  );
}

// Named by the device and whose it is: two people's devices can share a
// name, such as two Macs called MacBook Air.
function ClientMenu(props: {
  client: ClientInfo;
  person?: string;
  onEdit: (action: Editing["action"]) => void;
}) {
  const { language, words } = useWords(linkedDevicesWords);
  const name = props.client.name;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          // Whose it is, as its detail line starts: shared, or a person.
          aria-label={
            props.client.kind === "shared"
              ? words.moreOfShared(name)
              : props.person
                ? words.moreOfPersons(name, props.person)
                : words.moreOf(name)
          }
          className="ms-auto"
        >
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent lang={language} align="end" className="w-44">
        <DropdownMenuItem onSelect={() => props.onEdit("rename")}>
          <Pencil />
          {words.rename}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => props.onEdit("drawing")}>
          <Gauge />
          {words.effectsAndMotion}
        </DropdownMenuItem>
        {/* Signing out of this device is in the account menu. */}
        {!props.client.current && (
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => props.onEdit("remove")}
          >
            <LogOut />
            {words.signOut}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Renaming a linked device, or signing it out after saying what that does.
function EditClient(props: {
  editing?: EditNameOrRemove;
  people: readonly PersonInfo[];
  onClose: () => void;
  onDone: () => void;
}) {
  // What the dialog showed stays while it closes.
  const last = useRef<EditNameOrRemove>(undefined);
  if (props.editing) last.current = props.editing;
  const editing = last.current;
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<{ title: string; reason: string }>();
  const [working, setWorking] = useState(false);
  const { start, cancel } = useAuthAttempt();
  const { language, words } = useWords(linkedDevicesWords);

  useEffect(() => {
    cancel();
    setName(props.editing?.client.name ?? "");
    setProblem(undefined);
    setWorking(false);
  }, [props.editing, cancel]);

  const close = () => {
    cancel();
    props.onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    const signal = start();
    setWorking(true);
    setProblem(undefined);
    try {
      await coreJson(
        editing.action === "rename"
          ? "/api/auth/clients/rename"
          : "/api/auth/clients/revoke",
        {
          method: "POST",
          signal,
          json:
            editing.action === "rename"
              ? { id: editing.client.id, name: name.trim() }
              : { id: editing.client.id },
        },
      );
      signal.throwIfAborted();
      props.onDone();
      props.onClose();
    } catch (error) {
      if (signal.aborted) return;
      setProblem({
        title:
          editing.action === "rename"
            ? words.notRenamed(editing.client.name)
            : words.notSignedOut(editing.client.name),
        reason: problemReason(language, error),
      });
      setWorking(false);
    }
  };

  const shared = editing?.client.kind === "shared";
  const person = props.people.find(({ id }) => id === editing?.client.personId);
  return (
    <Dialog
      open={!!props.editing}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent lang={language}>
        <form onSubmit={submit} className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle>
              {editing?.action === "rename"
                ? words.renameTitle
                : words.signOutTitle(editing?.client.name ?? "")}
            </DialogTitle>
            <DialogDescription>
              {editing?.action === "rename"
                ? words.renameAbout
                : shared
                  ? words.signOutShared
                  : person
                    ? words.signsInAgain(firstName(person.name))
                    : words.itsPersonSignsInAgain}
            </DialogDescription>
          </DialogHeader>
          {editing?.action === "rename" && (
            <Input
              aria-label={words.name}
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
              required
              autoFocus
            />
          )}
          {problem && <Problem title={problem.title}>{problem.reason}</Problem>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              {words.cancel}
            </Button>
            <Button
              type="submit"
              variant={editing?.action === "remove" ? "destructive" : "default"}
              disabled={
                working || (editing?.action === "rename" && !name.trim())
              }
            >
              {editing?.action === "rename" ? words.save : words.signOut}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
