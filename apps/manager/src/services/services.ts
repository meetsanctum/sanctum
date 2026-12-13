import { randomBytes } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { availableParallelism, totalmem } from "node:os";
import { join } from "node:path";

import { isBroker, joinAppNetworks } from "../apps/broker.js";
import { AppRefusal } from "../apps/refusal.js";
import { reaches, syncServiceNetworks } from "../apps/service-networks.js";
import { assertManaged, type Log } from "../docker-resources.js";
import {
  errorMessage,
  inspectImage,
  isNotFound,
  type ContainerInfo,
  type DockerClientLike,
} from "../docker.js";
import {
  inspectService,
  reconcileServiceContainer,
  removeServiceContainer,
  stopServiceContainer,
  stopAndRemove,
} from "./containers.js";
import type { Operations } from "../operations.js";
import { createImageChanges } from "./image-change.js";
import { serviceDownloads } from "./downloads.js";
import {
  createServiceNetworks,
  matchesServiceLan,
  removeServiceHolder,
  validServiceNetwork,
  type ServiceScopes,
} from "./lan.js";
import { mosquittoPasswordHash, mosquittoUrl } from "./mosquitto.js";
import {
  findService,
  mqttClientTopics,
  serviceDefinitions,
  wantedServices,
  withServiceDependencies,
  type ServiceDefinition,
  type SpecContext,
} from "./registry.js";
import type { ServicesState, ServicesStateStore } from "./state.js";
import { scanZigbeeCoordinators } from "./zigbee-coordinator.js";
import {
  AdapterConflict,
  adapterSettings,
  type AdapterChange,
} from "./adapter-settings.js";
import { zigbee2mqttData, zigbee2mqttImage } from "./zigbee2mqtt.js";
import type { ZigbeeAdapter } from "./zigbee-coordinator-profiles.js";

// Runs the services apps ask for and keeps them healthy. The core asks on an
// app's behalf, over the manager's socket, and gets what the app needs to
// use the service, or for a service it uses itself. The manager's CLI can
// ask too, by hand.

export type ServiceStatus = {
  name: string;
  // The apps that asked for it; a service another one needs has none.
  apps: string[];
  // The core asked for it for itself.
  core?: true;
  state: "off" | "starting" | "running" | "waiting" | "failed";
  // Why it is waiting or failed.
  problem?: string;
  // It waits for what the home has never had, as an adapter nobody has
  // plugged in: a home that does not use it, and no fault.
  neverSetUp?: true;
  image?: string;
  restarts?: number;
  // Where it answers, while it runs.
  url?: string;
};

type Observed = Omit<ServiceStatus, "name" | "apps" | "core">;

/**
 * Why a service the core asked for waits: the host had no memory for it.
 * The same words each time the core asks again, so it is one change.
 */
export const noMemoryProblem = "Not enough memory beside the apps";

// A request the manager cannot act on, such as an unknown coordinator.
export class ServiceRequestError extends Error {}
/** What's asked of a service can't happen now, as erasing one an app holds. */
export class ServiceBusyError extends Error {}
export class UnknownServiceError extends Error {}

// Reuse a recent endpoint check between requests, including concurrent ones.
const endpointCheckMs = 2_000;

// Reverse-DNS app ids, as packages/app-sdk requires them.
const appId = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;

function newAccount() {
  const password = randomBytes(24).toString("base64url");
  return { password, hash: mosquittoPasswordHash(password) };
}

// Gives every MQTT client an account and drops those nothing uses any more.
function syncAccounts(draft: ServicesState) {
  const clients = new Set(
    mqttClientTopics(draft).map((client) => client.username),
  );
  for (const username of clients) {
    draft.mqttAccounts[username] ??= newAccount();
  }
  for (const username of Object.keys(draft.mqttAccounts)) {
    if (!clients.has(username)) delete draft.mqttAccounts[username];
  }
}

function isRunning(container: ContainerInfo) {
  return container.State.Running && !container.State.Restarting;
}

function isUnresponsive(
  container: ContainerInfo,
  definition: ServiceDefinition,
) {
  const health = container.State.Health;
  return (
    definition.readyWhenHealthy &&
    isRunning(container) &&
    health?.Status === "unhealthy" &&
    (!definition.setupHealthOutput ||
      health.Log?.at(-1)?.Output.trim() !== definition.setupHealthOutput)
  );
}

function observe(
  container: ContainerInfo,
  definition: ServiceDefinition,
): Observed {
  const running = isRunning(container);
  const unhealthy = isUnresponsive(container, definition);
  const ready =
    !definition.readyWhenHealthy ||
    container.State.Health?.Status === "healthy";
  return {
    state: !running || unhealthy ? "failed" : ready ? "running" : "starting",
    ...(!running && {
      problem: `It is ${container.State.Status ?? "not running"}`,
    }),
    ...(unhealthy && { problem: "It stopped answering" }),
    image: container.Config.Image,
    restarts: container.RestartCount ?? 0,
  };
}

export function createServices(options: {
  managerImage?: () => Promise<string>;
  docker: DockerClientLike;
  store: ServicesStateStore;
  // What a change of image takes its turn in.
  operations: Operations;
  // The manager's data directory, whose backups hold copies of services' data.
  dataDir: string;
  // The host's /dev, as mounted into the manager.
  hostDevDir: string;
  // The host's memory, in bytes, and its cores, for services' caps.
  totalMemory?: () => number;
  cpus?: () => number;
  // Checks and saves a new service request in the same turn as app admission.
  admitCoreService?: (name: string, save: () => Promise<void>) => Promise<void>;
  log: Log;
  // Called after a change, to reconcile soon; resolves once that reconcile
  // has run.
  onChange?: () => void | Promise<void>;
  // Called with each service's state as it is seen, and as it was before,
  // for the audit (audit.ts).
  onObserved?: (
    name: string,
    before: Observed | undefined,
    after: Observed,
  ) => void;
  // Called when the Zigbee coordinator is chosen, by the manager or a person.
  onCoordinator?: (
    path: string,
    adapter: string | null | undefined,
    by: "manager" | "person",
  ) => void;
}) {
  const { docker, store, hostDevDir, log } = options;
  const totalMemory = options.totalMemory ?? totalmem;
  const cpus = options.cpus ?? availableParallelism;
  const seen = new Map<string, Observed>();
  const endpointChecks = new Map<
    string,
    { until: number; result: Promise<Observed> }
  >();
  const download = serviceDownloads(docker, log, options.onChange);
  const network = createServiceNetworks(
    docker,
    options.managerImage ??
      (async () => {
        throw new Error("Missing network helper image");
      }),
  );
  // Count old containers until Docker confirms their removal, even if the
  // last app that needed the service has released it.
  const mayBeRunning = new Set<string>();
  // The last state actually applied to the broker, not just saved on disk.
  // A failed attempt cannot confirm a revocation.
  let brokerState: ServicesState | undefined;
  // What each service was last seen as.
  const observed = {
    get: (name: string) => seen.get(name),
    clear(name: string) {
      endpointChecks.delete(name);
      seen.delete(name);
    },
    set(name: string, next: Observed) {
      const before = seen.get(name);
      endpointChecks.delete(name);
      seen.set(name, next);
      options.onObserved?.(name, before, next);
    },
  };
  // Requests that need a service and operations that clear its demand or
  // data take turns, even when the caller stops waiting for a reply.
  const serviceTurns = new Map<string, Promise<unknown>>();
  // Services the core asked for that the host had no memory for. They wait
  // until the core asks again and there is room, or no longer wants them.
  const waitingForMemory = new Set<string>();
  function inServiceTurn<T>(name: string, work: () => Promise<T>) {
    const next = (serviceTurns.get(name) ?? Promise.resolve()).then(work);
    serviceTurns.set(
      name,
      next.catch(() => undefined),
    );
    return next;
  }
  const imageChanges = createImageChanges({
    docker,
    store,
    backupsDir: join(options.dataDir, "backups"),
    operations: options.operations,
    log,
    onProblem: (name, problem) =>
      observed.set(name, { state: "failed", problem }),
  });

  const adapter = adapterSettings({
    store,
    hostDevDir,
    log,
    onCoordinator: options.onCoordinator,
    running: () => status("zigbee2mqtt").state === "running",
    backup: async () => {
      const service = "zigbee2mqtt";
      const state = store.current();
      const change = state.imageChanges?.[service];
      if (change && change.status !== "kept-back")
        throw new ServiceBusyError("The bridge is updating");
      await stopServiceContainer({ docker, service, log });
      observed.clear(service);
      // An unrecognised first stick can have a saved path before the
      // bridge has ever started or created network data.
      if (!change && !state.images?.[service]) {
        try {
          await docker.getVolume(zigbee2mqttData).inspect();
        } catch (error) {
          if (isNotFound(error)) return;
          throw error;
        }
      }
      await imageChanges.backupCoordinator(
        state.images?.[service] ?? zigbee2mqttImage,
        change?.volumes ?? [{ name: zigbee2mqttData, target: "/app/data" }],
      );
    },
    changed: (choice) => {
      observed.clear("zigbee2mqtt");
      options.onCoordinator?.(choice.path, choice.adapter, "person");
    },
  });

  function forApps(name: string) {
    const definition = findService(name);
    if (!definition?.forApps) {
      throw new UnknownServiceError(`No service ${name} for apps`);
    }
    return definition;
  }

  function forCore(name: string) {
    const definition = findService(name);
    if (!definition?.forCore) {
      throw new UnknownServiceError(`No service ${name} for the core`);
    }
    return definition;
  }

  function checkApp(app: string) {
    if (app.length > 128 || !appId.test(app)) {
      throw new ServiceRequestError(`${app} is not an app id`);
    }
  }

  function status(name: string, last = observed.get(name)): ServiceStatus {
    const state = store.current();
    const current: Observed = wantedServices(state).has(name)
      ? last && last.state !== "off"
        ? last
        : { state: "starting" }
      : last?.state === "failed"
        ? last
        : waitingForMemory.has(name)
          ? { state: "waiting", problem: noMemoryProblem }
          : { state: "off" };
    const url = findService(name)?.url;
    return {
      name,
      apps: state.apps[name] ?? [],
      ...((state.core ?? []).includes(name) ? { core: true as const } : {}),
      ...current,
      ...(url !== undefined && current.state === "running" ? { url } : {}),
    };
  }

  async function checkEndpoint(definition: ServiceDefinition) {
    const { name } = definition;
    const before = observed.get(name);
    const now = performance.now();
    let check = endpointChecks.get(name);
    if (!check || now >= check.until) {
      check = {
        until: now + endpointCheckMs,
        result: inspectService(docker, name).then((container) =>
          container ? observe(container, definition) : { state: "starting" },
        ),
      };
      endpointChecks.set(name, check);
    }
    try {
      const result = await check.result;
      // A reconcile may have changed the service while this check was pending.
      if (observed.get(name) !== before) return status(name);
      // Reconciliation handles startup failures. A lookup can see readiness sooner.
      if (before?.state === "starting" && result.state !== "running") {
        return status(name, before);
      }
      return status(name, result);
    } catch (error) {
      if (endpointChecks.get(name) === check) endpointChecks.delete(name);
      throw error;
    }
  }

  function connection(definition: ServiceDefinition, app: string) {
    const account = store.current().mqttAccounts[app];
    return {
      ...(definition.url ? { http: { url: definition.url } } : {}),
      ...(definition.mqttTopics && account
        ? {
            mqtt: {
              url: mosquittoUrl,
              username: app,
              password: account.password,
              topics: definition.mqttTopics,
            },
          }
        : {}),
      ...definition.connection?.(Math.floor(totalMemory() / (1024 * 1024))),
    };
  }

  async function reconcileOne(
    definition: ServiceDefinition,
    context: SpecContext,
  ) {
    const { name } = definition;
    if (!validServiceNetwork(definition, context.state)) {
      await removeServiceContainer({ docker, service: name, log });
      await removeServiceHolder(docker, name);
      await imageChanges.resume(name);
      throw new ServiceRequestError(
        "Missing or incompatible service network grants",
      );
    }
    await imageChanges.resume(name);
    let holder: string | undefined;
    const spec = await definition.spec(context);
    if ("problem" in spec) {
      if (definition.lan) {
        const old = await inspectService(docker, name);
        if (old) await stopAndRemove(docker, old.Id);
        await removeServiceHolder(docker, name);
      } else await stopServiceContainer({ docker, service: name, log });
      observed.set(name, {
        state: "waiting",
        problem: spec.problem,
        ...(spec.neverSetUp && { neverSetUp: true }),
      });
      return;
    }
    const wanted = definition.dataNeedsNoCopy
      ? spec
      : await imageChanges.specToRun(name, spec);
    if (definition.lan) {
      holder = await network(name, definition.lan, async () => {
        const old = await inspectService(docker, name);
        if (old) await stopAndRemove(docker, old.Id);
      });
    }
    const isMissingImage =
      definition.largeImage && !(await inspectImage(docker, wanted.image));
    let container;
    if (isMissingImage) {
      // One on its version before goes on meanwhile.
      container = await inspectService(docker, name);
      const downloading = download(name, wanted.image);
      if (!container) {
        observed.set(
          name,
          downloading.problem
            ? {
                state: "failed",
                problem: `Couldn't download its image: ${downloading.problem}`,
              }
            : { state: "starting", problem: "Downloading its image" },
        );
        return;
      }
    } else {
      container = await reconcileServiceContainer({
        docker,
        service: name,
        spec: wanted,
        holder,
        log,
        removeReplacedImage: definition.dataNeedsNoCopy,
        ...(definition.readyWhenHealthy && {
          onStarting: () => observed.set(name, { state: "starting" }),
        }),
      });
    }
    if (isUnresponsive(container, definition)) {
      observed.set(name, observe(container, definition));
      log(`Restarting ${name}: it stopped answering`);
      await docker.getContainer(container.Id).restart();
      const restarted = await inspectService(docker, name);
      if (!restarted) {
        observed.set(name, { state: "starting" });
        return;
      }
      container = restarted;
    }
    if (isBroker(name)) await joinAppNetworks(docker, container, log);
    if (definition.forApps && definition.url) {
      await syncServiceNetworks(
        docker,
        name,
        container,
        context.state.apps[name] ?? [],
        log,
      );
    }
    if (!isMissingImage) await imageChanges.ran(name, wanted.image);
    observed.set(name, observe(container, definition));
  }

  // The app no longer needs the service, because it was removed or its
  // permission was switched off. The answer waits for the reconcile that
  // removes its broker account or disconnects the service from its network.
  // Once no app needs the service, it stops; its data volume stays.
  async function release(name: string, app: string) {
    const definition = forApps(name);
    checkApp(app);
    await store.update((draft) => {
      const apps = (draft.apps[name] ?? []).filter((each) => each !== app);
      if (apps.length > 0) {
        draft.apps[name] = apps;
      } else {
        delete draft.apps[name];
        if (draft.serviceLan) delete draft.serviceLan[name];
      }
      syncAccounts(draft);
    });
    await options.onChange?.();
    if (definition.lan) {
      if (await inspectService(docker, name))
        throw new Error("Service network revocation is unconfirmed");
      return;
    }
    if (definition.url) {
      // No account to take back: the service leaving the app's network is
      // what takes it away.
      if (reaches(await inspectService(docker, name), app, name)) {
        throw new Error(`${name} hasn't left ${app}'s network`);
      }
      return;
    }
    if (!brokerState || (brokerState.apps[name] ?? []).includes(app)) {
      throw new Error("The broker has not confirmed the service revocation");
    }
  }

  return {
    status,
    list: () => serviceDefinitions.map((definition) => status(definition.name)),
    async endpoint(name: string) {
      const definition = findService(name);
      if (!definition) return undefined;
      let service = status(name);
      // An image here means the manager has seen the starting container.
      const startingContainer =
        service.state === "starting" && service.image !== undefined;
      if (
        definition.readyWhenHealthy &&
        (service.state === "running" || startingContainer)
      ) {
        // Docker may have marked it healthy or restarted it since the last reconcile.
        service = await checkEndpoint(definition);
      }
      const token =
        service.url && definition.token && store.current().tokens?.[name];
      return { ...service, ...(token ? { token } : {}) };
    },

    /** The services it keeps running, with their dependencies. */
    wanted: () => wantedServices(store.current()),
    wantedBy: (app: string) =>
      withServiceDependencies(
        Object.entries(store.current().apps)
          .filter(([, apps]) => apps.includes(app))
          .map(([name]) => name),
      ),
    held: () => mayBeRunning.values(),

    // Run once at start: accounts follow the clients this manager's
    // services have, which an update may have changed.
    async start() {
      await store.update(syncAccounts);
      for (const { name } of serviceDefinitions) {
        try {
          const container = await inspectService(docker, name);
          if (container?.State.Running || container?.State.Restarting) {
            mayBeRunning.add(name);
          }
        } catch (error) {
          // A read failure can't establish that the memory is free.
          mayBeRunning.add(name);
          log(`Could not read ${name}'s container: ${errorMessage(error)}`);
        }
      }
    },

    // An app needs a service: it runs from now on, with what it needs, and
    // the app gets its connection details. Asking again changes nothing.
    async need(name: string, app: string, scopes?: ServiceScopes) {
      const definition = forApps(name);
      checkApp(app);
      if (
        definition.lan
          ? !matchesServiceLan(definition.lan, app, scopes)
          : scopes !== undefined ||
            store.current().serviceLan?.[name] !== undefined
      ) {
        // An owner asking for fewer grants cannot keep its old service running.
        if (
          definition.lan?.app === app &&
          store.current().apps[name]?.includes(app)
        )
          await release(name, app);
        throw new ServiceRequestError(
          "The service does not accept these network grants",
        );
      }
      // After an erase under way, which then finds this app needs it.
      await inServiceTurn(name, () =>
        store.update((draft) => {
          if (scopes) (draft.serviceLan ??= {})[name] = [...scopes];
          draft.apps[name] = [
            ...new Set([...(draft.apps[name] ?? []), app]),
          ].sort();
          syncAccounts(draft);
        }),
      );
      void options.onChange?.();
      return { service: status(name), connection: connection(definition, app) };
    },

    release,

    // The core wants a service for itself: it runs from now on, with what it
    // needs. Asking again changes nothing. The core reaches it at its url,
    // which GET /api/services/:service gives once it runs.
    async wantForCore(name: string) {
      const definition = forCore(name);
      const save = () =>
        store.update((draft) => {
          draft.core = [...new Set([...(draft.core ?? []), name])].sort();
          if (definition.token) {
            draft.tokens = {
              ...draft.tokens,
              [name]: draft.tokens?.[name] ?? randomBytes(32).toString("hex"),
            };
          }
        });
      await inServiceTurn(name, async () => {
        try {
          if (definition.checkMemory && options.admitCoreService) {
            await options.admitCoreService(name, save);
          } else {
            await save();
          }
        } catch (error) {
          if (error instanceof AppRefusal && error.status === 409) {
            waitingForMemory.add(name);
            observed.set(name, { state: "waiting", problem: noMemoryProblem });
          }
          throw error;
        }
        if (
          waitingForMemory.delete(name) &&
          observed.get(name)?.problem === noMemoryProblem
        ) {
          observed.clear(name);
        }
      });
      void options.onChange?.();
      return { service: status(name) };
    },

    // The core no longer wants the service. Once nothing does, it stops;
    // its data volume stays. The answer waits for the reconcile that stops
    // it, as an app's release does.
    async releaseForCore(name: string) {
      forCore(name);
      await inServiceTurn(name, async () => {
        await store.update((draft) => {
          const core = (draft.core ?? []).filter((each) => each !== name);
          if (core.length > 0) {
            draft.core = core;
          } else {
            delete draft.core;
          }
        });
        waitingForMemory.delete(name);
      });
      await options.onChange?.();
    },

    // Deletes a service's own data, once no app needs it and it has stopped,
    // as when the household deletes the data of the app that used it: its
    // volumes and the copies its image changes kept. Erasing Zigbee2MQTT's
    // erases the Zigbee network, so every device must be paired again.
    // Asked again once it's done, it does nothing.
    async eraseData(name: string) {
      const definition = forApps(name);
      // An app's need waits for this, so none can arrive between the check
      // that no app needs it and its volumes going.
      await inServiceTurn(name, () =>
        options.operations.claim(
          { kind: "data-delete", of: name },
          async () => {
            if ((store.current().apps[name] ?? []).length > 0) {
              throw new ServiceBusyError(`An app still needs ${name}`);
            }
            if (await inspectService(docker, name)) {
              throw new ServiceBusyError(`${name} hasn't stopped yet`);
            }
            // The operation slot keeps any image change out, so a copy
            // container here is one a crash left.
            await imageChanges.removeCopyContainer(name);
            const volumes = new Set([
              ...(definition.dataVolumes ?? []),
              ...(store
                .current()
                .imageChanges?.[name]?.volumes.map((volume) => volume.name) ??
                []),
            ]);
            for (const volumeName of volumes) {
              const volume = docker.getVolume(volumeName);
              const found = await volume.inspect().catch((error: unknown) => {
                if (isNotFound(error)) return null;
                throw error;
              });
              if (!found) continue;
              assertManaged({
                labels: found.Labels,
                name: `${volumeName} volume`,
              });
              await volume.remove();
            }
            const backups = join(options.dataDir, "backups");
            // Erasure must fail if the copies cannot be inspected. Only a
            // missing backups folder means there are none to delete.
            const copies = await readdir(backups).catch((error: unknown) => {
              if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
              throw error;
            });
            for (const copy of copies.filter((entry) =>
              entry.startsWith(`${name}-`),
            )) {
              await rm(join(backups, copy), { recursive: true, force: true });
            }
            await store.update((draft) => {
              delete draft.images?.[name];
              delete draft.imageChanges?.[name];
            });
            log(`Erased ${name}'s data`);
          },
        ),
      );
    },

    adapterSettings: adapter.read,
    async configureAdapter(change: AdapterChange) {
      try {
        await inServiceTurn("zigbee-adapter", () =>
          options.operations.claim({ kind: "zigbee-adapter" }, () =>
            adapter.save(change),
          ),
        );
      } finally {
        await options.onChange?.();
      }
      return adapter.read();
    },

    async zigbeeCoordinators() {
      return {
        chosen: store.current().zigbeeCoordinator ?? null,
        candidates: await scanZigbeeCoordinators(hostDevDir),
      };
    },

    // A person chose the coordinator, for example because several are
    // plugged in, or its adapter type is not known.
    async chooseZigbeeCoordinator(path: string, type?: ZigbeeAdapter) {
      try {
        return await inServiceTurn("zigbee-adapter", () =>
          options.operations.claim({ kind: "zigbee-adapter" }, () =>
            adapter.choose(path, type),
          ),
        );
      } catch (error) {
        if (error instanceof AdapterConflict)
          throw new ServiceRequestError(error.message);
        throw error;
      } finally {
        await options.onChange?.();
      }
    },

    // Converges every service on what is wanted: removes the unwanted ones
    // first, then starts the rest in order. One service failing does not
    // keep the others from running.
    async reconcile() {
      const state = store.current();
      const wanted = wantedServices(state);
      for (const name of wanted) mayBeRunning.add(name);
      brokerState = undefined;
      for (const definition of [...serviceDefinitions].reverse()) {
        const { name } = definition;
        if (wanted.has(name)) continue;
        try {
          try {
            await imageChanges.resume(name, { isUnneeded: true });
          } finally {
            await removeServiceContainer({ docker, service: name, log });
            await removeServiceHolder(docker, name);
          }
          mayBeRunning.delete(name);
          observed.set(
            name,
            waitingForMemory.has(name)
              ? { state: "waiting", problem: noMemoryProblem }
              : { state: "off" },
          );
          if (name === "mosquitto") brokerState = state;
        } catch (error) {
          observed.set(name, {
            state: "failed",
            problem: errorMessage(error),
          });
        }
      }

      const context: SpecContext = {
        state,
        host: {
          memoryMb: Math.floor(totalMemory() / (1024 * 1024)),
          cpus: cpus(),
        },
        mqttClients: mqttClientTopics(state).flatMap((client) => {
          const account = state.mqttAccounts[client.username];
          return account ? [{ ...client, hash: account.hash }] : [];
        }),
        zigbeeCoordinator: adapter.coordinator,
      };
      for (const definition of serviceDefinitions) {
        if (!wanted.has(definition.name)) continue;
        try {
          if (definition.name === "zigbee2mqtt")
            await inServiceTurn("zigbee-adapter", () =>
              reconcileOne(definition, context),
            );
          else await reconcileOne(definition, context);
          if (definition.name === "mosquitto") brokerState = state;
        } catch (error) {
          log(`${definition.name}: ${errorMessage(error)}`);
          observed.set(definition.name, {
            state: "failed",
            problem: errorMessage(error),
          });
        }
      }
    },
  };
}

export type Services = ReturnType<typeof createServices>;
