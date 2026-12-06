import type {
  ClientInfo,
  PersonInfo,
  WallDisplays,
} from "@meetsanctum/auth-protocol";
import { Button, PageBar, useHomeClock, useWords } from "@meetsanctum/ui-sdk";
import { House } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ApproveDevice } from "./approve-device";
import { Avatar, Section } from "./components";
import { coreJson, CoreError } from "./core-fetch";
import { DeviceIcon } from "./device-icon";
import {
  linkedDevicesWords,
  listSeenText,
  whoseText,
} from "./linked-devices-words";
import { deviceKindName } from "./platforms";
import { ClientDetails, type ClientChange } from "./settings-client-details";
import { settingsTitles } from "./settings-title-words";
import { WallDisplaysSection } from "./settings-wall-displays";
import { everyWhileShown } from "./while-shown";

// Settings → Linked Devices: every device that shows the home, the one the
// page is open on in a card of its own, then the others. Each is one line:
// the symbol of its kind, its name, whose it is and the day it was last
// seen, never a time, since shared screens show this page too; the line
// opens its Details, with the rest and what can be done to it. Every device
// sees and manages every linked device and adds shared ones.

export function ClientsSection(props: {
  // The way back of Settings' Linked Devices page, which it is the whole of.
  page?: ReactNode;
}) {
  const { language, words } = useWords(linkedDevicesWords);
  const { words: titles } = useWords(settingsTitles);
  const [clients, setClients] = useState<ClientInfo[]>();
  const [people, setPeople] = useState<PersonInfo[]>([]);
  const [displays, setDisplays] = useState<WallDisplays | null>(null);
  const [opened, setOpened] = useState<string>();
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

  const update = useCallback(
    () => void refresh().catch(() => undefined),
    [refresh],
  );

  // A change saved in Details shows at once, a read already on its way is
  // let go, since it can hold the old value, and the list read afresh, in
  // case another client changed something meanwhile.
  const changed = (change: ClientChange) => {
    lastAppliedRefresh.current = ++refreshId.current;
    setClients((current) =>
      current?.map((client) =>
        client.id === change.id ? { ...client, ...change } : client,
      ),
    );
    update();
  };

  // A device approved here shows up once it collects its token, and
  // last-seen times move on.
  useEffect(() => {
    update();
    const stopPolling = everyWhileShown(5_000, update);
    return () => stopPolling();
  }, [update]);

  const displaysOff = displays?.on === false;
  const personOf = (client: ClientInfo) =>
    people.find(({ id }) => id === client.personId);
  const list = (shown: readonly ClientInfo[]) => (
    // The person and the day show only where the list has room for them,
    // as one line; else the name alone, and Details says the rest.
    <ul
      lang={language}
      className="@container m-0 -mx-2.5 -my-2 flex list-none flex-col p-0"
    >
      {shown.map((client) => (
        <ClientRow
          key={client.id}
          client={client}
          person={personOf(client)}
          displaysOff={displaysOff}
          onOpen={() => setOpened(client.id)}
        />
      ))}
    </ul>
  );
  const current = clients?.filter((client) => client.current) ?? [];
  const others = clients?.filter((client) => !client.current) ?? [];
  // A device signed out elsewhere closes its Details as it leaves the list.
  const open = clients?.find(({ id }) => id === opened);

  return (
    <>
      <PageBar
        title={titles.linkedDevices}
        titleLang={language}
        leading={props.page}
      >
        <Button onClick={() => setAdding(true)}>{words.addShared}</Button>
      </PageBar>
      {current.length > 0 && (
        <Section
          id="settings-this-device"
          title={words.thisDevice}
          titleLang={language}
        >
          {list(current)}
        </Section>
      )}
      {others.length > 0 && (
        <Section
          id="settings-other-devices"
          title={words.otherDevices}
          titleLang={language}
        >
          {list(others)}
        </Section>
      )}
      <ClientDetails
        client={open}
        person={open && personOf(open)}
        displaysOff={displaysOff}
        onClose={() => setOpened(undefined)}
        onChanged={changed}
        onSignedOut={update}
      />
      <ApproveDevice
        open={adding}
        onOpenChange={setAdding}
        onApproved={update}
      />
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

// One device: the whole line is the button that opens its Details, named
// by everything the line says, since two people's devices can share a
// name, such as two Macs called MacBook Air.
function ClientRow(props: {
  client: ClientInfo;
  person: PersonInfo | undefined;
  displaysOff: boolean;
  onOpen: () => void;
}) {
  const { client, person } = props;
  const clock = useHomeClock();
  const { words } = useWords(linkedDevicesWords);
  const whose = whoseText(clock.language, client, person);
  const seen = listSeenText(clock, client, undefined, props.displaysOff);
  return (
    <li>
      <Button
        variant="row"
        size="row"
        type="button"
        onClick={props.onOpen}
        aria-label={words.detailsOf(
          client.name,
          deviceKindName(clock.language, client),
          whose,
          seen,
        )}
      >
        <DeviceIcon
          device={client}
          className="size-5 shrink-0 text-muted-foreground"
        />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {client.name}
        </span>
        <span className="hidden w-36 shrink-0 items-center gap-2 @min-[520px]:flex">
          {person ? (
            <Avatar name={person.name} colour={person.colour} size="sm" />
          ) : (
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-foreground/8">
              <House className="size-3.5" />
            </span>
          )}
          <span className="truncate text-sm">{whose}</span>
        </span>
        <span className="hidden w-32 shrink-0 truncate text-[13px] font-medium text-muted-foreground @min-[520px]:block">
          {seen}
        </span>
        <span className="shrink-0 text-sm font-medium text-(--action)">
          {words.details}
        </span>
      </Button>
    </li>
  );
}
