import type {
  AppInfo,
  DeviceInfo,
  Language,
  Places,
} from "@meetsanctum/app-sdk";
import type { ClientInfo, Me, PersonInfo } from "@meetsanctum/auth-protocol";
import {
  useTemperatureUnit,
  useWords,
  type LiveFeed,
} from "@meetsanctum/ui-sdk";
import {
  Bot,
  Sparkles,
  Gauge,
  House,
  Layers,
  LayoutGrid,
  Lightbulb,
  List,
  MonitorSmartphone,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";

import { AreaGroup, AreaRow } from "./components";
import { useAgents } from "./agents/data";
import { assistantAppsOf } from "./agents/sentences";
import { useModels } from "./models/data";
import { sourceName } from "./models/sentences";
import { coreJson } from "./core-fetch";
import { maintenanceHint } from "./maintenance";
import { peopleSummary } from "./people/sentences";
import { SummaryLine, summarySpoken } from "./settings-status";
import type { SystemStatus } from "./system-status";
import { useMinuteClock } from "./device-firmware";
import { settingsTitles } from "./settings-title-words";
import { settingsWords } from "./settings-words";

// Settings' first page: what needs attention, while anything does, then a
// row for each of its areas, each opening that area's page. A row says in a
// few words how its area stands, in counts and states that change seldom,
// so the page stays calm on a shared tablet. The areas come in groups:
// the home, what's due and what happened, the apps with the AI agents, and
// the devices that open Sanctum with Sanctum itself.

/** One of Settings' areas, by the page it opens. */
type SettingsArea =
  | "household"
  | "people"
  | "rooms"
  | "devices"
  | "maintenance"
  | "activity"
  | "apps"
  | "agents"
  | "ai-models"
  | "clients"
  | "system";

// A time zone by its name in the screen's language, "Central European Time"
// or „Mitteleuropäische Zeit“ for Europe/Zurich, since the browser names no
// city in another language. One it names only by an offset, or not at all,
// goes by its city: "Europe/Zurich" is Zurich.
export function zoneName(language: Language, zone: string) {
  try {
    const name = new Intl.DateTimeFormat(language, {
      timeZone: zone,
      timeZoneName: "longGeneric",
    })
      .formatToParts(new Date())
      .find((part) => part.type === "timeZoneName")?.value;
    if (name && !/^(?:GMT|UTC)(?:[+\-−]|$)/u.test(name)) return name;
  } catch {
    // A zone the browser doesn't know goes by its city.
  }
  return zone.split("/").at(-1)!.replaceAll("_", " ");
}

type Words = (typeof settingsWords)[keyof typeof settingsWords];

// "3 rooms on 2 floors" while every room is on a floor and every floor has
// one, else the two apart: "3 rooms · 2 floors".
function describeRoomsAndFloors(words: Words, places: Places | undefined) {
  const rooms = places?.rooms ?? [];
  const floors = places?.floors.length ?? 0;
  const roomCount = rooms.length
    ? words.overview.rooms(rooms.length)
    : words.overview.noRooms;
  if (!floors) return roomCount;

  const floorIds = new Set(rooms.map((room) => room.floorId));
  return rooms.length && !floorIds.has(null) && floorIds.size === floors
    ? words.overview.roomsOnFloors(rooms.length, floors)
    : `${roomCount} · ${words.overview.floors(floors)}`;
}

export function SettingsOverview(props: {
  apps: readonly AppInfo[];
  devices: readonly DeviceInfo[];
  places: Places | undefined;
  live: LiveFeed;
  me?: Me;
  status: SystemStatus | undefined;
  statusFailed: boolean;
  open: (area: SettingsArea) => void;
}) {
  const { places } = props;
  const { language, words } = useWords(settingsWords);
  const timeZone = places?.home.timeZone;
  const timeZoneName = useMemo(
    () => (timeZone === undefined ? "" : zoneName(language, timeZone)),
    [language, timeZone],
  );
  const { words: titles } = useWords(settingsTitles);
  const { overview } = words;
  const now = useMinuteClock();
  const unit = useTemperatureUnit() ?? "celsius";
  const others = useOtherClients(props.live);
  const names = usePeopleNames(props.live);
  const { agents } = useAgents(props.live);
  const agentCount = (agents?.length ?? 0) + assistantAppsOf(props.apps).length;
  const models = useModels(props.live).info?.sources;
  const modelInUse = models?.find((source) => source.inUse);
  const updates = props.apps.filter((app) => app.waiting).length;
  const row = (
    area: SettingsArea,
    icon: LucideIcon,
    title: string,
    detail: ReactNode,
    spoken?: string,
  ) => (
    <AreaRow
      icon={icon}
      title={title}
      detail={detail}
      spoken={spoken}
      onOpen={() => props.open(area)}
    />
  );
  return (
    <nav
      aria-label={titles.settings}
      lang={language}
      className="flex shrink-0 flex-col gap-4"
    >
      <AreaGroup>
        {row(
          "household",
          House,
          titles.household,
          places
            ? [
                places.home.name,
                timeZoneName,
                words.units[places.home.temperatureUnit],
              ].join(" · ")
            : "",
        )}
        {row(
          "people",
          Users,
          titles.people,
          peopleSummary(language, names ?? []),
        )}
        {row(
          "rooms",
          Layers,
          titles.rooms,
          describeRoomsAndFloors(words, places),
        )}
        {row(
          "devices",
          Lightbulb,
          titles.devices,
          props.devices.length === 0
            ? overview.noneYet
            : words.devices(props.devices.length),
        )}
      </AreaGroup>
      <AreaGroup>
        {row(
          "maintenance",
          Wrench,
          titles.maintenance,
          maintenanceHint(language, props.devices, now) ?? overview.nothingToDo,
        )}
        {row("activity", List, titles.activity, overview.activity)}
      </AreaGroup>
      <AreaGroup>
        {row(
          "apps",
          LayoutGrid,
          titles.apps,
          [
            words.apps(props.apps.length),
            updates > 0 ? overview.updatesWaiting(updates) : null,
          ]
            .filter(Boolean)
            .join(" · "),
        )}
        {row(
          "agents",
          Bot,
          titles.agents,
          agentCount > 0
            ? overview.agents(agentCount)
            : agents
              ? overview.noneYet
              : "",
        )}
        {row(
          "ai-models",
          Sparkles,
          titles.models,
          models === undefined
            ? ""
            : modelInUse
              ? sourceName(language, modelInUse)
              : models.length === 0
                ? overview.noneYet
                : overview.noneInUse,
        )}
      </AreaGroup>
      <AreaGroup>
        {row(
          "clients",
          MonitorSmartphone,
          titles.linkedDevices,
          others === undefined
            ? (props.me?.client.name ?? "")
            : others === 0
              ? overview.thisDevice
              : overview.thisDeviceAndOthers(others),
        )}
        {row(
          "system",
          Gauge,
          titles.system,
          <SummaryLine
            status={props.status}
            failed={props.statusFailed}
            unit={unit}
            first
          />,
          summarySpoken(language, props.status, unit, props.statusFailed),
        )}
      </AreaGroup>
    </nav>
  );
}

// The household's names, once the core has said, read again with the shell.
function usePeopleNames(live: LiveFeed) {
  const [names, setNames] = useState<string[]>();
  useEffect(() => {
    let request = 0;
    const refresh = async () => {
      const current = ++request;
      try {
        const people = await coreJson<PersonInfo[]>("/api/people");
        if (current === request) setNames(people.map(({ name }) => name));
      } catch {
        // The next shell refresh can ask again.
      }
    };
    void refresh();
    const stop = live.subscribe({ refresh: () => void refresh() });
    return () => {
      request++;
      stop();
    };
  }, [live]);
  return names;
}

// How many clients there are besides this one, once the core has said.
function useOtherClients(live: LiveFeed) {
  const [others, setOthers] = useState<number>();
  useEffect(() => {
    let request = 0;
    const refresh = async () => {
      const current = ++request;
      try {
        const clients = await coreJson<ClientInfo[]>("/api/auth/clients");
        if (current === request) {
          setOthers(clients.filter((client) => !client.current).length);
        }
      } catch {
        // The next shell refresh can ask again.
      }
    };
    void refresh();
    const stop = live.subscribe({ refresh: () => void refresh() });
    return () => {
      request++;
      stop();
    };
  }, [live]);
  return others;
}
