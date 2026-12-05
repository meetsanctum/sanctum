import {
  permissionWords,
  type AiCanUse,
  type Language,
  type AiOfferInfo,
  type Availability,
  type CapabilityKind,
  type DeviceInfo,
  type DeviceType,
  type Places,
} from "@meetsanctum/app-sdk";

import { pagesIn } from "./page-words.js";

// What `home_overview` answers an AI agent: the home's places, the devices
// whose kinds AI agents may see, its own name, and what it can't use. What's
// offered but switched off is listed with where it's decided, so the agent
// can tell the person why, in neutral words that never invite it to change
// that. The list carries core permission ids but omits household object
// names, ids and counts. What Sanctum keeps for people is listed by area,
// without naming actions. Switches and pages have labels in the home's language.

export type OverviewDevice = {
  id: string;
  name: string;
  type: DeviceType;
  roomId: string | null;
  availability: Availability;
  capabilities: {
    id: string;
    kind: CapabilityKind;
    features: unknown;
    state: unknown;
  }[];
};

export type NotAllowed = {
  /** The switch's label. Core areas keep their English title and path. */
  title: string;
  /** The core's area, by id, when the switch is one of the core's. */
  area?: string;
  /** Where it's decided, such as "Moods' settings". */
  where: string;
  /** The core switch and its page as shown in a home using another language. */
  localized?: { title: string; where: string };
  /** What it needs that's off, while it's on itself. */
  needs?: string[];
  /** Each blocking switch and the page it is on, in the home's language. */
  blockedBy?: { title: string; where: string }[];
};

export type HomeOverview = {
  agent: { name: string };
  home: Places["home"];
  floors: Places["floors"];
  rooms: Places["rooms"];
  zones: Places["zones"];
  devices: OverviewDevice[];
  notAllowed: NotAllowed[];
  notForAgents: { area: string; where: string }[];
};

// What Sanctum keeps for people, whatever is switched on.
export function notForAgentsIn(
  language: Language,
): HomeOverview["notForAgents"] {
  const pages = pagesIn(language);
  return [
    {
      area: "Adding, pairing, repairing, removing, renaming or moving devices, and a sensor's own settings",
      where: pages.devices,
    },
    {
      area: "Rooms, floors, zones, people and dashboards",
      where: pages.settings,
    },
    {
      area: "Adding, removing, updating or going back on apps, and deleting their data",
      where: pages.apps,
    },
    {
      area: "Sign-ins, pairing, clients, updates, restarts and backups",
      where: pages.settings,
    },
    {
      area: "Schedules, and what a remote's presses or motion do",
      where: pages.keepingApp,
    },
    { area: "Automations", where: pages.keepingApp },
  ];
}

/** A core area's switch, as people see it in a language. */
export const areaTitle = (id: string, language: Language) =>
  permissionWords(language, id).title;

export function notAllowedOf(
  canUse: AiCanUse,
  appName: (appId: string) => string | undefined,
  language: Language,
): NotAllowed[] {
  const pages = pagesIn(language);
  const areas = canUse.areas
    .filter((area) => !area.on)
    .map((area): NotAllowed => ({
      // Assistants that predate the area id identify it by these two labels.
      title: areaTitle(area.id, "en"),
      area: area.id,
      where: pagesIn("en").canUse,
      ...(language === "en"
        ? {}
        : {
            localized: {
              title: areaTitle(area.id, language),
              where: pages.canUse,
            },
          }),
    }));
  const offers = canUse.offers.flatMap((offer): NotAllowed[] => {
    if (offer.on && offer.missing.length === 0) return [];
    const name = appName(offer.app);
    if (name === undefined) return [];
    const item: NotAllowed = {
      title: offer.title,
      where: pages.appSettings(name),
    };
    if (offer.on) {
      item.blockedBy = blockedNeeds(canUse, offer, item.where, language).map(
        ({ title, where }) => ({ title, where }),
      );
      item.needs = item.blockedBy.map(({ title }) => title);
    }
    return [item];
  });
  return [...areas, ...offers];
}

/** A switch that holds an offer back: the core's area or the app's offer. */
type Blocker = {
  id: string;
  title: string;
  where: string;
  area: boolean;
};

// Follow unavailable offers to the switches that actually hold them back.
export function blockedNeeds(
  canUse: AiCanUse,
  offer: AiOfferInfo,
  where: string,
  language: Language,
) {
  const seen = new Set<string>();
  const blockers: Blocker[] = [];

  function visit(id: string) {
    if (seen.has(id)) return;
    seen.add(id);
    const item = canUse.offers.find(
      (other) => other.app === offer.app && other.id === id,
    );
    if (item?.on) {
      item.missing.forEach(visit);
      return;
    }
    if (item) blockers.push({ id, title: item.title, where, area: false });
    else if (canUse.areas.some((area) => area.id === id && !area.on)) {
      blockers.push({
        id,
        title: areaTitle(id, language),
        where: pagesIn(language).canUse,
        area: true,
      });
    }
  }

  offer.missing.forEach(visit);
  return blockers;
}

export function overviewDevice(device: DeviceInfo): OverviewDevice {
  return {
    id: device.id,
    name: device.name,
    type: device.shownAs ?? device.type,
    roomId: device.roomId,
    availability: device.availability,
    // Its state, without who set it: setBy names people and clients.
    capabilities: device.capabilities.map((capability) => ({
      id: capability.id,
      kind: capability.kind,
      features: capability.features,
      state: capability.state,
    })),
  };
}
