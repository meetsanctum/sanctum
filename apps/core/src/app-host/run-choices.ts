import { lanRange } from "@meetsanctum/app-sdk";

import type { Presses } from "../devices/presses.js";
import { appStateOf } from "./app-info.js";
import { deviceKinds } from "./app-access.js";
import type { InstalledApp } from "./installed.js";
import type { LanPolicies } from "./lan.js";
import type { AppsOff } from "./off.js";
import {
  mayRunServices,
  serviceOf,
  serviceAccess,
  networkServices,
  type createAppServices,
} from "./services.js";
import type { Supervisor } from "./supervisor.js";
import type { WaitingUpdates } from "./waiting.js";

// What follows the household's choices of whether and how an installed app
// runs: turning it off or on, asking again for one that stopped for good, and
// switching its permissions. The services it holds follow its grants: one
// switched off loses its broker account before the switch shows it off, and
// one switched back on gets a new login.
export function createAppRunChoices(options: {
  installed: ReadonlyMap<string, InstalledApp>;
  off: Pick<AppsOff, "set">;
  waiting: Pick<WaitingUpdates, "forget">;
  presses: () => Pick<Presses, "endCaptures">;
  appServices: Pick<
    ReturnType<typeof createAppServices>,
    "revoke" | "request" | "releaseOff"
  >;
  lan: Pick<
    LanPolicies,
    "switchingOff" | "cancelTaking" | "sync" | "hasNetwork"
  >;
  syncDiscovery: () => void;
  supervisor: Pick<Supervisor, "turnedOff" | "restart" | "renew">;
  reconcile: (
    entry: InstalledApp,
    options?: { restartFor?: string },
  ) => Promise<void>;
  startApart: (entry: InstalledApp) => Promise<void>;
  announce: (entry: InstalledApp) => void;
  markDriverOffline: (entry: InstalledApp) => void;
  log: (message: string) => void;
}) {
  const {
    installed,
    appServices,
    lan,
    supervisor,
    reconcile,
    startApart,
    announce,
    markDriverOffline,
    log,
  } = options;
  const followingOff = new WeakMap<InstalledApp, Promise<void>>();
  // Grants stay on until every external revocation is confirmed. Service
  // requests must already leave out the permission being taken back.
  const takingPermissions = new WeakMap<
    InstalledApp,
    { permission: string; services: Set<string> }
  >();
  // Each Turn off or Turn on counts, and so does the end of following it.
  const offChanges = new WeakMap<
    InstalledApp,
    { count: number; following: number }
  >();

  function requestGranted(entry: InstalledApp, service?: string) {
    if (!mayRunServices.includes(entry.origin)) return;
    for (const name of new Set([
      ...networkServices(entry.manifest),
      ...(service ? [service] : []),
    ])) {
      if (entry.services.has(name)) continue;
      const scopes = serviceAccess(
        entry.manifest,
        entry.granted.filter(
          (permission) =>
            permission !== takingPermissions.get(entry)?.permission,
        ),
        name,
        entry.off,
      );
      if (scopes)
        entry.services.set(
          name,
          appServices.request(entry.app.id, name, scopes),
        );
    }
  }

  async function followOff(entry: InstalledApp) {
    if (entry.off) {
      // A manager outage must not prevent stopping the app itself. Service
      // release retries until it succeeds, and a new grant waits for it.
      for (const name of networkServices(entry.manifest)) {
        appServices.releaseOff(entry.app.id, name, entry.services.get(name));
        entry.services.delete(name);
      }
    } else requestGranted(entry);
    await reconcile(entry);
    if (installed.get(entry.app.id) !== entry) return;
    if (entry.off) {
      markDriverOffline(entry);
      await supervisor.turnedOff(entry);
    } else if (!entry.link.isConnected()) {
      // Back on the connection it never lost, if someone was quick; otherwise it
      // needs a new container, which says when it's ready.
      startApart(entry);
    }
    announce(entry);
  }

  return {
    // How many times it was turned off or on, or followed that, so a change
    // meanwhile can be told apart from none. Nothing while it's following
    // one, whose stop or start can end at any time.
    offChangeOf(entry: InstalledApp) {
      const changes = offChanges.get(entry);
      return changes?.following ? undefined : (changes?.count ?? 0);
    },
    // It stops, or starts again, after whatever it's doing now. A driver's devices
    // are offline meanwhile, and it says otherwise as it comes back.
    onOff(entry: InstalledApp, off: boolean) {
      if (entry.off === off) return;
      options.off.set(entry.app.id, off);
      entry.off = off;
      announce(entry);
      // One at a time for an app, each doing what was last asked for: its stop can
      // take seconds, and someone can change their mind while it does.
      const changes = offChanges.get(entry) ?? { count: 0, following: 0 };
      offChanges.set(entry, changes);
      changes.count += 1;
      changes.following += 1;
      const work = (followingOff.get(entry) ?? Promise.resolve())
        .then(() => followOff(entry))
        .catch((error: unknown) => {
          log(
            `apps: ${entry.app.id} didn't follow Turn off (${String(error)})`,
          );
        })
        .finally(() => {
          changes.count += 1;
          changes.following -= 1;
        });
      followingOff.set(entry, work);
    },
    // Only one its supervisor has given up on.
    onRestart(entry: InstalledApp) {
      if (entry.supervision.phase !== "failed") return false;
      void supervisor.restart(entry);
      return true;
    },
    // A permission that narrows what it reaches waits for the manager to
    // confirm the narrower policy, which cuts its connections first.
    async beforeOff(entry: InstalledApp, permission: string) {
      const service = serviceOf(permission);
      const revoke = new Set(service ? [service] : []);
      if (
        entry.manifest.permissions.some((p) => p.id === permission && p.needed)
      ) {
        for (const name of networkServices(entry.manifest)) revoke.add(name);
      }
      takingPermissions.set(entry, { permission, services: revoke });
      const taking = Promise.allSettled(
        [...revoke].map((name) =>
          appServices.revoke(entry.app.id, entry.services, name),
        ),
      ).then((results) => {
        const failed = results.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
      });
      // A policy failure may arrive before a service's answer. Wait for all
      // of them before restoring services, or a late revocation can erase one.
      const results = await Promise.allSettled([
        taking,
        lan.switchingOff(entry, permission, taking),
      ]);
      const failed = results.find((result) => result.status === "rejected");
      if (!failed) return;
      takingPermissions.delete(entry);
      if (installed.get(entry.app.id) === entry) {
        if (revoke.size) {
          // A failed confirmation can still remove the manager's demand.
          for (const name of revoke) entry.services.delete(name);
          for (const name of revoke) requestGranted(entry, name);
          await reconcile(entry, { restartFor: "its changed services" });
        }
      }
      throw failed.reason;
    },
    async onPermissionSaveFailed(entry: InstalledApp, permission: string) {
      if (installed.get(entry.app.id) !== entry) return;
      const taking = takingPermissions.get(entry);
      if (taking?.permission !== permission) return;
      takingPermissions.delete(entry);
      lan.cancelTaking(entry, permission);
      if (!taking.services.size) return;
      requestGranted(entry, serviceOf(permission));
      await reconcile(entry, { restartFor: "its changed services" });
    },
    // What it set going under a permission that is off ends, a service
    // switched back on gets a new login, and it pauses, starts or restarts.
    onPermission(entry: InstalledApp, permission: string, granted: boolean) {
      if (!granted && takingPermissions.get(entry)?.permission === permission) {
        takingPermissions.delete(entry);
      }
      // Its switches can also grant what an installed waiting build needs.
      if (
        granted &&
        entry.waiting?.build === entry.apartIn &&
        entry.waiting.needs.every((need) => entry.granted.includes(need.id))
      ) {
        options.waiting.forget(entry.app.id);
        delete entry.waiting;
      }
      const service = serviceOf(permission);
      if (granted) requestGranted(entry, service);
      if (!granted) {
        const isPaused = appStateOf(entry) === "paused";
        // Ending these cannot wait behind a start hook, which may itself
        // be waiting for one of the requests we must abort.
        if (isPaused) entry.requests.end();
        else entry.requests.revoke(permission);
        if (isPaused || !deviceKinds(entry.granted).reads.has("button")) {
          options.presses().endCaptures(entry.app.id);
        }
      }
      // Granted to look, or no longer: it hears of what that finds, or that
      // it's gone, within what it may reach. One given a network of its own
      // needs a container that has one.
      lan.sync();
      options.syncDiscovery();
      if (granted && lanRange(permission) !== null && !lan.hasNetwork(entry)) {
        void supervisor.renew(entry);
      }
      const settled = reconcile(
        entry,
        service ? { restartFor: "its changed services" } : {},
      );
      // One taken away pauses it at once. One given back has it starting
      // at once, which its supervisor announces, and is announced again once
      // it runs, so no client sees it running before it takes calls.
      if (granted) void settled.then(() => announce(entry));
      else announce(entry);
    },
  };
}
