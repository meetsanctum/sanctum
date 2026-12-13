import type {
  ActivityInfo,
  AppInfo,
  AppUpdateProgress,
  AppSettings,
  DashboardInfo,
  LiveActivity,
  LiveApp,
  LiveAttemptEnded,
  LiveAppRemoved,
  LiveAppUpdateProgress,
  LiveDashboards,
  LiveDevice,
  LiveEntity,
  LiveOffer,
  LivePairing,
  LivePins,
  LivePlaces,
  LivePress,
  LiveSettings,
  LiveSystem,
  AttemptEnd,
  HardwareOffer,
  Hearing,
  HistoryKept,
  Language,
  LiveHearing,
  LiveHistoryKept,
  LiveLanguage,
  LiveModelSourceChanged,
  LiveNotificationBar,
  LiveOutside,
  OutsideTemperature,
  NotificationBarItem,
  LiveRequest,
  PairingInfo,
  RequestEvent,
  Places,
} from "@meetsanctum/app-sdk";

import type { Gate, Rule } from "./app-host/gate.js";
import type { Principal } from "./auth/clients.js";
import type { LiveConnections } from "./auth/live.js";
import { dashboardRules } from "./dashboards/dashboards.js";
import type { DeviceChange, Devices } from "./devices/devices.js";
import { viewOf } from "./devices/views.js";
import { pairingRules } from "./devices/pairing.js";
import type { Press } from "./devices/presses.js";
import { entityIn, type ShownAs } from "./entities/cards.js";
import type { EntityChange } from "./entities/entities.js";
import { pinRules } from "./pins/pins.js";

// What the core pushes to clients over /api/live once they are ready, in the
// shapes @meetsanctum/app-sdk gives them: each connection gets only what the
// principal it authenticated as may see. A connection closes as its person
// is removed or its client revoked, so an update asks only the gate's rules
// for each one still open, never the database. A client opens the socket
// first and then reads GET /api/devices, /api/places, /api/entities,
// /api/dashboards and /api/pins, so nothing falls between the two. Remotes'
// presses, the activity log's entries and a restart or shutdown about to
// happen go out as they happen. Every client hears all of it, shared ones
// too, with apps' and drivers' words in the language the core picks for it,
// each language's built once however many connections read it.

export function createLiveUpdates(
  connections: Pick<LiveConnections, "publish">,
  gate: Pick<Gate, "admitConnected">,
  options: {
    // The language a connection reads apps' and drivers' words in.
    languageOf: (principal: Principal) => Language;
    // A device as a client reading another language sees it.
    shownIn: Devices["shownIn"];
    // What an app's entities of a type are shown as, a widget's card or a
    // room section's tile, whose words each connection reads in its
    // language.
    shownAs: ShownAs;
  },
) {
  const { languageOf } = options;

  // What `build` makes for a connection's language, built once for each
  // language this message reaches.
  function inLanguages<T>(build: (language: Language) => T) {
    const built = new Map<Language, T>();
    return (principal: Principal): T => {
      const language = languageOf(principal);
      if (!built.has(language)) built.set(language, build(language));
      return built.get(language)!;
    };
  }

  function admitted(principal: Principal, rule: Rule) {
    try {
      return gate.admitConnected(principal, rule);
    } catch {
      return undefined;
    }
  }

  const reads = (principal: Principal) =>
    admitted(principal, { tier: "read" }) !== undefined;

  return {
    device({ id, before, after, problem }: DeviceChange) {
      const was = before && viewOf(before);
      const message = inLanguages((language): LiveDevice | undefined => {
        const is = after && viewOf(options.shownIn(after, language, problem));
        return was || is ? { type: "device", id, device: is } : undefined;
      });
      connections.publish((principal) =>
        reads(principal) ? message(principal) : undefined,
      );
    },

    // Captured too: the page that captures it waits for it here.
    press({ device, capability, action, at, isCaptured }: Press) {
      connections.publish((principal): LivePress | undefined => {
        return reads(principal) &&
          device.capabilities.some((each) => each.id === capability)
          ? {
              type: "press",
              device: device.id,
              capability,
              action,
              at: at.toISOString(),
              isCaptured,
            }
          : undefined;
      });
    },

    places(places: Places) {
      connections.publish((principal): LivePlaces | undefined =>
        reads(principal) ? { type: "places", places } : undefined,
      );
    },

    entity({ app, key, before, after }: EntityChange) {
      if (!before && !after) return;
      const shown = after && options.shownAs(after.app, after.type);
      const message = inLanguages((language): LiveEntity => ({
        type: "entity",
        app,
        key,
        entity: after && entityIn(after, language, shown),
        was: before?.type ?? null,
      }));
      connections.publish((principal) =>
        reads(principal) ? message(principal) : undefined,
      );
    },

    // An app's grants changed, and with them whether it runs, as every
    // client lists it (GET /api/apps), so each shell follows it at once.
    app(app: (language: Language) => AppInfo) {
      const message = inLanguages((language): LiveApp => ({
        type: "app",
        app: app(language),
      }));
      connections.publish((principal) =>
        reads(principal) ? message(principal) : undefined,
      );
    },

    appUpdateProgress(progress: AppUpdateProgress | null) {
      connections.publish((principal): LiveAppUpdateProgress | undefined =>
        reads(principal) ? { type: "apps.updating", progress } : undefined,
      );
    },

    notificationBar(items: NotificationBarItem[]) {
      connections.publish((principal): LiveNotificationBar | undefined =>
        reads(principal) ? { type: "notificationBar", items } : undefined,
      );
    },

    // Someone removed an app, which every shell drops at once.
    appRemoved(app: string) {
      connections.publish((principal): LiveAppRemoved | undefined =>
        reads(principal) ? { type: "app.removed", app } : undefined,
      );
    },

    settings(app: string, settings: AppSettings) {
      connections.publish((principal): LiveSettings | undefined =>
        reads(principal) ? { type: "settings", app, settings } : undefined,
      );
    },

    dashboards(dashboards: DashboardInfo[]) {
      connections.publish((principal): LiveDashboards | undefined =>
        admitted(principal, dashboardRules.read)
          ? { type: "dashboards", dashboards }
          : undefined,
      );
    },

    pins(apps: string[]) {
      connections.publish((principal): LivePins | undefined =>
        admitted(principal, pinRules.read) ? { type: "pins", apps } : undefined,
      );
    },

    // The outside temperature, as GET /api/outside has it, for every client.
    outside(temperature: OutsideTemperature | null) {
      connections.publish((principal): LiveOutside | undefined =>
        reads(principal) ? { type: "outside", temperature } : undefined,
      );
    },

    // A device's history kept or not, as its routes are, for every client.
    historyKept({ device, kept }: HistoryKept) {
      connections.publish((principal): LiveHistoryKept | undefined =>
        reads(principal) ? { type: "history.kept", device, kept } : undefined,
      );
    },

    activity(entry: (language: Language) => ActivityInfo) {
      const message = inLanguages((language): LiveActivity => ({
        type: "activity",
        entry: entry(language),
      }));
      connections.publish((principal) =>
        reads(principal) ? message(principal) : undefined,
      );
    },

    pairing(pairing: (language: Language) => PairingInfo) {
      const message = inLanguages((language): LivePairing => ({
        type: "pairing",
        pairing: pairing(language),
      }));
      connections.publish((principal) =>
        admitted(principal, pairingRules.read) ? message(principal) : undefined,
      );
    },

    // An attempt to add or repair a device ended: only to the client whose
    // attempt it is, as no other knows its id.
    attemptEnded(ended: { client: string; attempt: string; end: AttemptEnd }) {
      connections.publish((principal): LiveAttemptEnded | undefined =>
        principal.client.id === ended.client &&
        admitted(principal, pairingRules.read)
          ? { type: "attempt.ended", attempt: ended.attempt, ended: ended.end }
          : undefined,
      );
    },

    // A Zigbee stick plugged in, offering its app, or that ended.
    offer(offer: HardwareOffer | null) {
      connections.publish((principal): LiveOffer | undefined =>
        reads(principal) ? { type: "offer", offer } : undefined,
      );
    },

    // How speech recognition is doing, for the Assistant's app client.
    hearing(hearing: Hearing) {
      connections.publish((principal): LiveHearing | undefined =>
        reads(principal) ? { type: "hearing", hearing } : undefined,
      );
    },

    // What happens to a request to the Assistant: to every screen that may
    // ask one, since the household's conversations are the same on all of
    // them.
    request(thread: string, request: string, event: RequestEvent) {
      connections.publish((principal): LiveRequest | undefined =>
        principal.scope === "full" && reads(principal)
          ? { type: "request", thread, request, event }
          : undefined,
      );
    },

    modelSourceChanged() {
      connections.publish((principal): LiveModelSourceChanged | undefined =>
        reads(principal) ? { type: "models.source" } : undefined,
      );
    },

    // Each connection's language after the home's changed, or only a
    // person's after theirs did, which a client that reads another than
    // before follows by reading what it shows again.
    language(personId?: string) {
      connections.publish((principal): LiveLanguage | undefined =>
        personId === undefined || principal.person?.id === personId
          ? { type: "language", language: languageOf(principal) }
          : undefined,
      );
    },

    // Sanctum is about to restart or shut down (system/power.ts).
    system(going: LiveSystem["going"]) {
      connections.publish((principal): LiveSystem | undefined =>
        reads(principal) ? { type: "system", going } : undefined,
      );
    },
  };
}
