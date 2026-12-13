import {
  activityReadPermission,
  announcePermission,
  aiAreas,
  aiAssistantPermission,
  controlPermission,
  historyReadPermission,
  outsideReadPermission,
  pausedBy,
  peopleReadPermission,
  permissionWords,
  placesReadPermission,
  readPermission,
  type AiCanUse,
  type AiOfferInfo,
  type AppInfo,
  type Language,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { AgentInfo } from "@meetsanctum/auth-protocol";
import { list } from "@meetsanctum/app-sdk/words";

import { isGivenUp } from "../app-state";
import { seenText } from "../linked-devices-words";
import { agentsWords } from "./agents-words";

// What Settings says of AI agents that depends on the agents, their apps
// and the core's areas, in the screen's language.

/**
 * The apps that act as the household's AI assistant: those that hold
 * `ai.assistant`, and one paused while it's off, which stays in its place.
 */
export function assistantAppsOf(apps: readonly AppInfo[]) {
  return apps.filter(
    (app) =>
      app.permissions.includes(aiAssistantPermission) ||
      (app.state === "paused" &&
        pausedBy(app.requests, app.permissions).includes(
          aiAssistantPermission,
        )),
  );
}

/** After an assistant app's name, while it isn't working. */
export function assistantAppState(language: Language, app: AppInfo) {
  const states = agentsWords[language].appStates;
  if (app.state === "paused") return states.paused;
  if (app.state === "off") return states.off;
  if (isGivenUp(app)) return states.notRunning;
  return null;
}

type AreaKey = keyof (typeof agentsWords)["en"]["areas"];

// Each of the core's areas' line under its title.
const areaKeys: Record<string, AreaKey> = {
  [placesReadPermission]: "places",
  [controlPermission("light")]: "lights",
  [readPermission("switch")]: "seeSwitches",
  [controlPermission("switch")]: "switches",
  [controlPermission("media")]: "media",
  [controlPermission("thermostat")]: "thermostats",
  [readPermission("sensor")]: "sensors",
  [outsideReadPermission]: "outside",
  [readPermission("motion")]: "tellsWhosHome",
  [readPermission("contact")]: "tellsWhosHome",
  [readPermission("button")]: "tellsWhosHome",
  [readPermission("power")]: "tellsWhosHome",
  [activityReadPermission]: "activity",
  [historyReadPermission]: "history",
  [announcePermission]: "announce",
  [peopleReadPermission]: "people",
};

/** What one of the core's areas covers, under its title, where it says. */
export function areaDetail(language: Language, area: string) {
  const key = areaKeys[area];
  const detail = key && agentsWords[language].areas[key];
  return typeof detail === "function"
    ? detail(permissionWords(language, peopleReadPermission).title)
    : detail;
}

/**
 * The areas that tell when someone is home, or who: each asks before it
 * turns on, since an AI agent may pass on what it reads.
 */
const whosHomeKeys: Record<string, keyof (typeof agentsWords)["en"]["turnOn"]> =
  {
    [readPermission("motion")]: "motion",
    [readPermission("contact")]: "contact",
    [readPermission("button")]: "button",
    [readPermission("power")]: "power",
    [activityReadPermission]: "activity",
    [historyReadPermission]: "history",
    [peopleReadPermission]: "people",
  };

export const tellsWhosHome = (area: string) =>
  Object.hasOwn(whosHomeKeys, area);

/** The question before an area that tells who's home turns on. */
export function turnOnWords(language: Language, area: string) {
  const words = agentsWords[language];
  const { title, why } = words.turnOn[whosHomeKeys[area]!];
  return { title, description: `${why} ${words.mayShare}` };
}

/**
 * Why an offer can't be used while it's on, or none: what it needs that's
 * off, one of the core's areas or another of its app's items, and whether
 * any of that is an area, which is switched on What AI agents can use.
 */
export function missingWords(
  language: Language,
  offer: AiOfferInfo,
  offers: readonly AiOfferInfo[],
) {
  if (offer.missing.length === 0) return undefined;
  const needs = offer.missing.map((id) => {
    const own = offers.find(
      (other) => other.app === offer.app && other.id === id,
    );
    const isArea = !own && aiAreas.includes(id);
    return {
      title: own?.title ?? permissionWords(language, id).title,
      isArea,
      isOff: isArea || own?.on === false,
    };
  });
  const titles = list(
    language,
    needs.map((need) => need.title),
  );
  const words = agentsWords[language];
  return {
    text: needs.every((need) => need.isOff)
      ? words.needsOff(titles, needs.length)
      : words.needsUnavailable(titles, needs.length),
    area: needs.some((need) => need.isArea),
  };
}

/** An app's offers, and how many of them are on, such as "2 of 5 on". */
export function offersOf(canUse: AiCanUse | undefined, app: string) {
  return canUse?.offers.filter((offer) => offer.app === app) ?? [];
}

/** App settings show write actions before reads and entity types. */
export function offersByGroup(offers: readonly AiOfferInfo[]) {
  const actions: AiOfferInfo[] = [];
  const information: AiOfferInfo[] = [];
  for (const offer of offers) {
    (offer.tier === "write" ? actions : information).push(offer);
  }
  return { actions, information };
}

export const onCount = (
  language: Language,
  items: readonly { on: boolean }[],
) =>
  agentsWords[language].onCount(
    items.filter((item) => item.on).length,
    items.length,
  );

/**
 * Who added an agent and when, then when it was last seen. Where two
 * agents share a name the time they were added tells them apart, since
 * adding one again can leave the earlier one working.
 */
export function agentDetail(
  language: Language,
  clock: HomeClock,
  agent: AgentInfo,
  agents: readonly AgentInfo[],
  now?: Date,
) {
  const words = agentsWords[language];
  const added = new Date(agent.createdAt);
  const twins = agents.filter(
    (other) => other.id !== agent.id && other.name === agent.name,
  );
  const date = clock.dayText(added);
  const time = clock.timeText(added);
  const sharesMinute = twins.some((other) => {
    const otherAdded = new Date(other.createdAt);
    return (
      clock.dayText(otherAdded) === date && clock.timeText(otherAdded) === time
    );
  });
  const when = twins.length
    ? words.dayAt(date, sharesMinute ? clock.secondsText(added) : time)
    : date;
  const by = agent.addedBy.name;
  const addedText = !by
    ? words.added(when)
    : agent.addedBy.kind === "person"
      ? words.addedBy(by, when)
      : words.addedFrom(by, when);
  return `${addedText} · ${seenText(clock, agent.lastSeenAt, now, language)}`;
}
