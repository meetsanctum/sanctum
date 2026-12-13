import type { ActivityInfo } from "./activity.js";
import type { AppInfo, HardwareOffer } from "./index.js";
import type { DashboardInfo } from "./dashboards.js";
import type { AttemptEnd } from "./device-asking.js";
import type { DeviceInfo } from "./devices.js";
import type { EntityInfo } from "./entities.js";
import type { Hearing } from "./hearing.js";
import type { Language } from "./languages.js";
import type { NotificationBarItem } from "./notification-bar.js";
import type { OutsideTemperature } from "./outside.js";
import type { PairingInfo } from "./pairing.js";
import type { Places } from "./places.js";
import type { RequestEvent } from "./requests.js";
import type { AppSettings } from "./settings.js";

// What the core pushes to clients over /api/live once they are ready, each
// connection only what its principal may see.

/** A device changed; `device` is null when the client can no longer see it. */
export type LiveDevice = {
  type: "device";
  id: string;
  device: DeviceInfo | null;
};

/**
 * A remote was pressed, once for each press, as it happens: to every
 * client that may see the device, during a capture too.
 */
export type LivePress = {
  type: "press";
  device: string;
  capability: string;
  action: string;
  at: string;
  /** Whether the core held this press back from workflows and apps. */
  isCaptured: boolean;
};

/** The home's floors, rooms or zones changed. */
export type LivePlaces = { type: "places"; places: Places };

/** An app published an entity; `entity` is null when it is gone, or the client can no longer see it. */
export type LiveEntity = {
  type: "entity";
  app: string;
  key: string;
  entity: EntityInfo | null;
  /** Its type before this change, if the client could see it then, so a removal reaches only those who had it. */
  was: string | null;
};

/** Adding devices changed. */
export type LivePairing = { type: "pairing"; pairing: PairingInfo };

/** Someone changed an app's settings: all of them, with its defaults. */
export type LiveSettings = {
  type: "settings";
  app: string;
  settings: AppSettings;
};

/**
 * An app's grants changed on some client, and with them whether it runs: the
 * app as GET /api/apps lists it. Only the shell gets it, which hands the
 * app's pages a client with what it holds now.
 */
export type LiveApp = { type: "app"; app: AppInfo };

/** The home's current batch, in order, and how many apps have finished. */
export type AppUpdateProgress = { apps: string[]; done: number };

export type LiveAppUpdateProgress = {
  type: "apps.updating";
  progress: AppUpdateProgress | null;
};

/** The notification bar's items changed: all of them, front first. */
export type LiveNotificationBar = {
  type: "notificationBar";
  items: NotificationBarItem[];
};

/**
 * Someone removed an app: every client drops it, and what it brings, at
 * once. Only the shell gets it.
 */
export type LiveAppRemoved = { type: "app.removed"; app: string };

/** The home's dashboards changed: all of them, in their order. Only the shell gets it. */
export type LiveDashboards = {
  type: "dashboards";
  dashboards: DashboardInfo[];
};

/**
 * Someone chose to keep a device's history or not, which deleted it: every
 * page that shows its history reads it again. Only the shell gets it.
 */
export type LiveHistoryKept = {
  type: "history.kept";
  device: string;
  kept: boolean;
};

/**
 * The home's outside temperature changed: its value, its source or its
 * going out of date; null with none. Settings → Household reads its
 * choices again.
 */
export type LiveOutside = {
  type: "outside";
  temperature: OutsideTemperature | null;
};

/** The household's pinned apps changed: all of them, in their order. Only the shell gets it. */
export type LivePins = { type: "pins"; apps: string[] };

/**
 * An entry of the activity log, once it has committed, and again under the
 * same id when it changes: a run ends, a device does not answer, a command
 * joins it, or what a press or run led to grows.
 */
export type LiveActivity = { type: "activity"; entry: ActivityInfo };

/**
 * Sanctum is about to restart or shut down, as someone asked in Settings →
 * Status: to every client, so its screen says so while it is away. Only the
 * shell gets it.
 */
export type LiveSystem = { type: "system"; going: "restart" | "shutdown" };

/**
 * A Zigbee stick plugged in brings up its app's add sheet, or that ended:
 * null once someone answered on any client or it was unplugged. Only the
 * shell gets it.
 */
export type LiveOffer = { type: "offer"; offer: HardwareOffer | null };

/**
 * An attempt to add or repair a device ended with a reason. The shell that
 * opened it hears at once, and the same reason may also come in a request reply.
 */
export type LiveAttemptEnded = {
  type: "attempt.ended";
  attempt: string;
  ended: AttemptEnd;
};

/** How speech recognition is doing changed: for the Assistant's page. */
export type LiveHearing = { type: "hearing"; hearing: Hearing };

/** The model in use or its availability changed. Apps read it again. */
export type LiveModelSourceChanged = { type: "models.source" };

/**
 * The language the core picks this connection's words in: the person's own
 * on their devices, else the home's. It comes once the connection is ready
 * and again whenever it changes, which a client follows by reading what it
 * shows again. Only the shell gets it.
 */
export type LiveLanguage = { type: "language"; language: Language };

/**
 * What happened to a request to Sanctum's Assistant, typed or spoken: to
 * every screen, since the household's conversations are the same on all
 * of them.
 */
export type LiveRequest = {
  type: "request";
  thread: string;
  request: string;
  event: RequestEvent;
};

export type LiveMessage =
  | LiveDevice
  | LivePress
  | LivePlaces
  | LiveEntity
  | LivePairing
  | LiveSettings
  | LiveApp
  | LiveAppRemoved
  | LiveAppUpdateProgress
  | LiveNotificationBar
  | LiveDashboards
  | LivePins
  | LiveHistoryKept
  | LiveOutside
  | LiveActivity
  | LiveOffer
  | LiveSystem
  | LiveHearing
  | LiveModelSourceChanged
  | LiveAttemptEnded
  | LiveRequest;
