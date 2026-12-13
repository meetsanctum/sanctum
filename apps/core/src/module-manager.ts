import type { ManagerAudit } from "./activity/manager-audit.js";
import type { ServiceManager } from "./app-host/services.js";
import type { AppContainerManager } from "./app-host/supervisor.js";
import type { AppUpdateManager } from "./app-host/updates.js";
import type { SightingsManager } from "./discovery/sightings.js";
import type { ManagerClient } from "./manager.js";
import type { SystemManager } from "./system/assembly.js";
import type { DisplaysManager } from "./display/displays.js";

export type ModuleManager = ServiceManager &
  AppContainerManager &
  AppUpdateManager &
  SystemManager &
  Pick<ManagerClient, "hostResources" | "serviceUrl"> & {
    // The manager's audit after an entry (activity/manager-audit.ts);
    // tests may leave it out.
    audit?: (after: number) => Promise<ManagerAudit>;
    // What it found on the home's network (discovery/sightings.ts); tests
    // may leave it out.
    discovery?: SightingsManager["discovery"];
    // Deleting a removed app's data, and a service's (deleting.ts); tests
    // may leave them out.
    deleteAppData?: ManagerClient["deleteAppData"];
    eraseServiceData?: ManagerClient["eraseServiceData"];
    // The Zigbee sticks plugged in (hardware-offers.ts); tests may leave
    // it out.
    zigbeeSticks?: ManagerClient["zigbeeSticks"];
    // What it staged for this image; tests may leave it out.
    stagedApps?: ManagerClient["stagedApps"];
    // What's left for another app, and holding what an add needs
    // (adding.ts); tests may leave them out.
    appCapacity?: ManagerClient["appCapacity"];
    reserveForApp?: ManagerClient["reserveForApp"];
    releaseAppReservation?: ManagerClient["releaseAppReservation"];
    // Wall displays on or off (display/displays.ts); tests may leave it
    // out.
    setDisplays?: DisplaysManager["setDisplays"];
    // Running the speech service for the core itself (speech/speech.ts);
    // tests may leave them out.
    wantServiceForCore?: ManagerClient["wantServiceForCore"];
    releaseServiceForCore?: ManagerClient["releaseServiceForCore"];
  };
