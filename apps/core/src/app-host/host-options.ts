import type {
  AppSettings,
  AppInfo,
  Language,
  RequestEvent,
  Sighting,
} from "@meetsanctum/app-sdk";
import type { Activity } from "../activity/activity.js";
import type { KeptAppWords } from "../activity/app-words.js";
import type { AssistantCalls } from "../agents/assistants.js";
import type { RequestHistory } from "./request-history.js";
import type { Turns } from "../models/turns.js";
import type { ManagerClient } from "../manager.js";
import type { AgentsCanUse } from "../agents/can-use.js";
import type { History } from "../history/history.js";
import type { Devices } from "../devices/devices.js";
import type { Pairing } from "../devices/pairing.js";
import type { Firmware } from "../devices/firmware.js";
import type { Found } from "../devices/found.js";
import type { Problems } from "../devices/problems.js";
import type { Presses } from "../devices/presses.js";
import type { Entities } from "../entities/entities.js";
import type { People } from "../people/people.js";
import type { Outside } from "../outside/outside.js";
import type { PlacesModule } from "../places/places.js";
import type { AppCommits } from "./commits.js";
import type { AppUpdates } from "./updates.js";
import type { Gate } from "./gate.js";
import type { AppGrants } from "./grants.js";
import type { NetFetch } from "./net.js";
import type { ServiceManager } from "./services.js";
import type { Blobs } from "../blobs/blobs.js";
import type { Listening } from "../speech/listening.js";
import type { AppSecrets } from "./secrets.js";
import type { AppSettingsStore } from "./settings.js";
import type { createSupervisor, AppContainerManager } from "./supervisor.js";
import type { AppsOff } from "./off.js";
import type { EmittedEvent, JobCalls, KeptWorkflowCalls } from "./app-work.js";
import type { AppVersions } from "./versions.js";
import type { WaitingUpdates } from "./waiting.js";
type Log = (message: string) => void;
export type AppHostOptions = {
  gate: Gate;
  requestHistory: RequestHistory;
  activity: Activity;
  // Each version's words, which the activity log words its entries with.
  appWords: Pick<KeptAppWords, "keep">;
  manager: ServiceManager &
    AppContainerManager &
    Pick<ManagerClient, "hostResources">;
  people: Pick<People, "list">;
  places: Pick<PlacesModule, "list" | "location" | "clock" | "setLanguage">;
  devices: Devices;
  deviceHistory?: Pick<History, "statistics">;
  // The home's outside temperature, which apps read with outside.read.
  outside?: Pick<Outside, "temperature" | "history">;
  // Where drivers' presses go, and apps' pages' captures of them.
  presses: () => Pick<Presses, "press" | "released" | "endCaptures">;
  // Where what drivers say of firmware goes.
  firmware: () => Pick<Firmware, "report">;
  // Where what drivers say is wrong with their devices goes.
  problems: () => Pick<Problems, "report">;
  // Where what drivers say they found and could add goes.
  found: () => Pick<Found, "report">;
  // Each event an app emits, once it goes out.
  onEvent?: (event: EmittedEvent) => void;
  jobs?: JobCalls;
  workflows?: KeptWorkflowCalls;
  entities: Entities;
  settings: AppSettingsStore;
  // Apps' own secrets, sealed by the core.
  secrets: AppSecrets;
  // The pictures drivers hand over, in the core's memory.
  blobs: Blobs;
  // Smart speakers' runs (speech/listening.ts).
  listening?: Listening;
  // What the manager found on the home's network (discovery/sightings.ts).
  sightings?: () => readonly Sighting[];
  grants: AppGrants;
  // What AI agents can use of each app, and of the core.
  agents: Pick<
    AgentsCanUse,
    "adopt" | "areaOn" | "canUse" | "readableDeviceKinds"
  >;
  commits: AppCommits;
  updates: AppUpdates;
  versions: Pick<AppVersions, "last">;
  waiting: WaitingUpdates;
  off: AppsOff;
  // Someone changed an app's settings.
  onSettings?: (appId: string, settings: AppSettings) => void;
  // An app's grants changed, or it stopped: as clients reading each
  // language list it now.
  onApp?: (app: (language: Language) => AppInfo) => void;
  onRemoved?: () => void;
  // What happens to a request to the Assistant, for every screen.
  onRequest?: (thread: string, request: string, event: RequestEvent) => void;
  // The language of the home's screens, which apps' words are in where no
  // client asked.
  language: () => Language;
  net: NetFetch;
  pairing: () => Pick<Pairing, "joining">;
  // The turns in which apps ask the home's AI model.
  turns: Pick<Turns, "open" | "source">;
  // The tools an assistant app calls within its turns.
  assistant: AssistantCalls;
  log: Log;
  timeoutMs?: number;
  now?: () => Date;
  // Where the core listens for apps apart.
  appSockets?: string;
  // How its supervisor paces them, for tests.
  supervision?: Pick<
    Parameters<typeof createSupervisor>[0],
    | "restartPausesMs"
    | "waitPausesMs"
    | "connectWithinMs"
    | "quietMs"
    | "attentionMs"
  >;
};
