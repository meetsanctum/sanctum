import {
  deviceCategories,
  deviceCategoryTitle,
  type AppInfo,
  type DeviceCategory,
  type Language,
} from "@meetsanctum/app-sdk";
import { icons, useHomeClock, useWords, type Tile } from "@meetsanctum/ui-sdk";
import { useLayoutEffect, useRef } from "react";

import { useAppsUpdating } from "./apps-updating";
import { appsUpdatingWords } from "./apps-updating-words";
import { appsNotRunning, attentionTile, needingAttention } from "./attention";
import { categoryLooks, categoryOrder } from "./category-looks";
import { contactsOf, contactsStatus } from "./contact";
import { appWordOf, tilesIn, type DeviceTile } from "./device-tiles";
import { useEdgeFade } from "./edge-fade";
import { appsStatusTile } from "./home-apps-status";
import { LightsCard, lightsStatus } from "./lights-card";
import { batteriesTile } from "./maintenance";
import { homeMotion, motionWhere } from "./motion";
import { placeWords } from "./place-words";
import {
  climateMeasures,
  readingsOf,
  sensorReadings,
  unitOf,
} from "./readings";
import { statusRow, StatusTileButton, type StatusTile } from "./status-tile";
import type { HostProblem, ServiceNotSetUp } from "./system-status";
import { tileWords } from "./tile-words";
import type { Devices } from "./use-devices";

// The home's status on the dashboard, and the categories' status, which
// the sidebar shows too (place-pages.tsx).

/** The categories in the sidebar's order. */
export const sidebarCategories = categoryOrder.map((id) =>
  deviceCategories.find((each) => each.id === id)!,
);

// A remote has nothing to say in the home's status.
const statusCategories = sidebarCategories.filter(
  (category) => category.id !== "buttons",
);

type StatusItem =
  StatusTile | { key: "lights"; tiles: Tile[]; open: () => void };

/**
 * The home's status on the dashboard: Lights' card, with its switch
 * (lights-card.tsx), then a tile for what the sensors read, how many
 * contact sensors are open, where there is motion and how many switches
 * are on, each opening its category. While Sanctum, an app or any device
 * needs attention, a tile opens Settings, where they show first, or Status
 * when only Sanctum does: first, in red, while something is wrong, so a
 * problem is the first thing seen, and otherwise last, in Graphite, where it
 * moves nothing as it comes and goes. Last of all, while a battery is to
 * replace, comes Batteries, in Graphite, which opens Maintenance. While apps
 * update together, as after the system's own update, Apps leads the row,
 * saying how far they've got, and opens System, where Updates lists them.
 */
export function HomeStatus(props: {
  devices: Devices;
  // What needs someone about Sanctum itself (system-status.ts), and its
  // page.
  problems?: readonly HostProblem[];
  // The services the home never set up, whose apps wait for nothing wrong.
  notSetUp?: readonly ServiceNotSetUp[];
  apps: readonly AppInfo[];
  openCategory: (id: DeviceCategory) => void;
  openAttention: () => void;
  openStatus?: () => void;
  openMaintenance: () => void;
}) {
  const clock = useHomeClock();
  const { language, words } = useWords(placeWords);
  const { devices } = props;
  const updating = useAppsUpdating();
  const row = useRef<HTMLElement>(null);
  useEdgeFade(row);
  const unit = unitOf(devices);
  const shown = statusCategories.flatMap((category): StatusItem[] => {
    const { id } = category;
    const own = tilesIn(category, devices.tiles);
    if (own.length === 0) return [];
    const open = () => props.openCategory(id);
    if (id === "lights") return [{ key: id, tiles: own, open }];
    const status = categoryStatus(language, id, own, devices);
    if (!status) return [];
    const look = categoryLooks[id];
    const title = deviceCategoryTitle(language, id);
    return [
      {
        key: id,
        title,
        value: status.value,
        label: words.statusLabel(title, status.spoken),
        icon: look.icon,
        colour: look.colour,
        open,
      },
    ];
  });
  const attention = attentionTile(
    language,
    needingAttention(
      language,
      devices.devices,
      devices.places?.rooms ?? [],
      props.apps,
    ),
    props.problems ?? [],
    unit,
    appsNotRunning(language, props.apps, props.notSetUp),
  );
  const hasProblem = attention?.problem ?? false;
  useLayoutEffect(() => {
    // Reveal the tile when it moves to the front of a scrolled row.
    if (hasProblem && row.current) row.current.scrollLeft = 0;
  }, [hasProblem]);

  if (attention) {
    const tile: StatusItem = {
      key: "attention",
      title: attention.title,
      value: attention.value,
      label: attention.label,
      icon: icons.CircleAlert,
      // Red for a problem, Graphite while there are only rooms to choose.
      colour: attention.problem ? "var(--danger)" : "var(--graphite-text)",
      open:
        attention.opens === "status"
          ? (props.openStatus ?? props.openAttention)
          : props.openAttention,
    };
    if (attention.problem) shown.unshift(tile);
    else shown.push(tile);
  }
  // Apps updating together, as after the system's own update, first: until
  // they're done, what the home's devices do waits on them.
  if (updating) {
    shown.unshift(
      appsStatusTile(
        language,
        updating,
        props.openStatus ?? props.openAttention,
      ),
    );
  }
  const batteries = batteriesTile(language, clock, devices.devices, Date.now());
  if (batteries) {
    shown.push({
      key: "batteries",
      ...batteries,
      icon: icons.BatteryWarning,
      colour: "var(--graphite-text)",
      open: props.openMaintenance,
    });
  }
  if (shown.length === 0) return null;
  return (
    <section
      ref={row}
      aria-label={appsUpdatingWords[language].homeStatusLabel}
      lang={language}
      className={statusRow}
    >
      {shown.map((each) => {
        if ("tiles" in each) {
          return (
            <LightsCard
              key={each.key}
              tiles={each.tiles}
              devices={devices}
              open={each.open}
            />
          );
        }
        return <StatusTileButton key={each.key} tile={each} />;
      })}
    </section>
  );
}

/**
 * Status for Home's category tiles and the sidebar, with words for a screen
 * reader. The sidebar leaves out idle statuses such as "All off" and
 * "Quiet", but keeps hints such as "Offline" and "No readings". It names
 * at most one room with motion so its words fit and change less as people
 * move about. Buttons have nothing to say.
 */
export function categoryStatus(
  language: Language,
  id: DeviceCategory,
  own: readonly DeviceTile[],
  devices: Devices,
  where: "home" | "sidebar" = "home",
): { value: string; spoken: string } | undefined {
  const words = placeWords[language];
  const said = (value: string) => ({ value, spoken: value });
  const atRest = where === "sidebar" ? undefined : said;
  // None answers while the apps that bring them aren't running: what
  // they're doing, as "Restarting", rather than "No readings".
  const appWord = id === "buttons" ? undefined : appWordOf(own, language);
  if (appWord) return said(appWord);
  switch (id) {
    case "lights": {
      const { on, offline, value } = lightsStatus(language, own);
      if (on > 0 || offline > 0) return said(value);
      return unknownPowerStatus(language, own) ?? atRest?.(value);
    }
    case "environment": {
      const [reading] = readingsOf(
        language,
        sensorReadings(own),
        unitOf(devices),
        climateMeasures,
      );
      return reading
        ? { value: reading.text, spoken: reading.spoken }
        : said(words.noReadings);
    }
    case "presence": {
      const motion = homeMotion(own, devices.places);
      if (!motion.answering) return said(words.noReadings);
      const value = motionWhere(language, motion, where === "sidebar" ? 1 : 2);
      const quiet = motion.rooms.length === 0 && !motion.elsewhere;
      return quiet ? atRest?.(value) : said(value);
    }
    case "security": {
      const contacts = contactsOf(own);
      if (!contacts) return said(words.noReadings);
      const value = contactsStatus(language, contacts);
      const allClosed =
        contacts.open === 0 && contacts.unknown === 0 && contacts.closed > 0;
      return allClosed ? atRest?.(value) : said(value);
    }
    case "switches": {
      const on = own.filter((tile) => tile.on).length;
      if (on > 0) return said(tileWords[language].onCount(on));
      if (where === "home") return said(tileWords[language].off);
      return offlineStatus(language, own) ?? unknownPowerStatus(language, own);
    }
    case "media": {
      const playing = own.filter((tile) => tile.media?.playing).length;
      if (playing > 0) return said(words.playingCount(playing));
      return where === "home"
        ? said(words.notPlaying)
        : offlineStatus(language, own);
    }
    case "buttons":
      return undefined;
  }
}

// What the sidebar says of lights or switches none of which is on while
// some haven't said whether they are: how many, or nothing.
function unknownPowerStatus(language: Language, tiles: readonly DeviceTile[]) {
  const unknown = tiles.filter((tile) => tile.powerUnknown).length;
  if (unknown === 0) return undefined;
  const value =
    unknown === tiles.length
      ? tileWords[language].unknown
      : placeWords[language].unknownCount(unknown);
  return { value, spoken: value };
}

// What the sidebar says of switches or players none of which is on or
// playing: how many don't answer, since an offline one may be either, or
// nothing while all answer.
function offlineStatus(language: Language, tiles: readonly Tile[]) {
  const offline = tiles.filter((tile) => tile.disabled).length;
  if (offline === 0) return undefined;
  const value =
    offline === tiles.length
      ? tileWords[language].offline
      : placeWords[language].offlineCount(offline);
  return { value, spoken: value };
}
