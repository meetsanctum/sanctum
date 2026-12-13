import { access, chown, mkdir } from "node:fs/promises";
import { join } from "node:path";

import {
  coreContainerName,
  hasOnlyAppFolders,
  managerDataVolumeName,
} from "../core-container.js";
import {
  assertManaged,
  ensureVolume,
  managedLabels,
  type Log,
} from "../docker-resources.js";
import {
  ensureImage,
  inspectContainer,
  type ContainerCreateOptions,
  type ContainerInfo,
  type DockerClientLike,
  type StatusDockerLike,
} from "../docker.js";
import { isOurs, stacked } from "../stack.js";
import {
  brokerNetworkFor,
  brokerNetworkName,
  removeBrokerNetwork,
} from "./broker.js";
import { createCapacity, type Capacity, type HeldApp } from "./capacity.js";
import type { AppExits } from "./exits.js";
import { defaultImageMb, imageVolumeName, type AppImages } from "./images.js";
import type { LanHolders, LanPolicy, LanVersion } from "./lan.js";
import { AppRefusal } from "./refusal.js";
import {
  appServiceNetworks,
  removeServiceNetworks,
  serviceNetworkFor,
  serviceNetworkName,
} from "./service-networks.js";

// An app's own container, beside the core: the official Node image, the app's
// staged package read-only and its socket's folder. An app can have a network
// for the broker, an HTTP service, or the devices it found. The core
// decides when each starts, and Docker never restarts one by itself, so whoever
// supervises it hears why it stopped. What runs in it comes with the app's own
// copy of the SDK.

// One digest for the core, the manager and every app, so they share its layers
// on a host (apps/core/Dockerfile, apps/manager/Dockerfile).
export const nodeImage =
  "node:24-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85";

export const appRole = "app";
export const appLabel = "sanctum.app";
const folderLabel = "sanctum.app.folder";
const memoryLabel = "sanctum.app.memory";

// Each folder holds an app's sockets, under the manager's data volume.
const socketsFolder = "sockets";
const packagesFolder = "packages";
const packageTarget = "/package";
const socketTarget = "/run/sanctum-app";
const runner = `${packageTarget}/node_modules/@meetsanctum/app-sdk/dist/runner.js`;
// An unprivileged user, the same for every app: each sees only its own folders.
const appUser = { uid: 1000, gid: 1000 };
const temporarySpace = "size=16m";
const processes = 64;
const halfACore = 500_000_000;
const mebibyte = 1024 * 1024;
export const appIdPattern = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/;
export const dataTarget = "/data";
export const packageFolderPattern = /^(?!.*\.\.)[0-9A-Za-z][0-9A-Za-z.+-]*$/;
export const smallestMemoryMb = 64;
export const largestMemoryMb = 4096;

export type AppContainerSpec = {
  app: string;
  // Its staged package's folder under /data/packages/<id>.
  folder: string;
  memoryMb: number;
  // The size of its data's image, the first time; 256 MB unless it asks.
  dataMb?: number;
};

export type AppContainerStatus = {
  app: string;
  state: "running" | "stopped" | "none";
  // A start that found this one running as it would make it, and left it.
  kept?: boolean;
  // Which policy its network's rules hold, for an app that reaches devices.
  lan?: LanVersion;
  folder?: string;
  memoryMb?: number;
  // Why it stopped, as Docker and its events tell it (exits.ts).
  exitCode?: number;
  outOfMemory?: boolean;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
};

export type AppDockerLike = DockerClientLike & Pick<StatusDockerLike, "info">;

export function appContainerName(app: string) {
  return stacked(`sanctum-app-${app}`);
}

function nextContainerName(app: string) {
  return `${appContainerName(app)}-next`;
}

// Node collects garbage before the kernel steps in. Its young space is small,
// since most of an app's memory at rest would otherwise be that.
function nodeFlags(memoryMb: number) {
  return [
    `--max-old-space-size=${Math.floor(memoryMb * 0.75)}`,
    "--max-semi-space-size=2",
  ];
}

type SocketMounts = Awaited<ReturnType<typeof appServiceNetworks>>["sockets"];

export function appContainerOptions(
  spec: AppContainerSpec,
  dataVolume: string,
  network?: string,
  serviceSockets: SocketMounts = [],
): ContainerCreateOptions {
  const memory = spec.memoryMb * mebibyte;
  return {
    name: appContainerName(spec.app),
    Image: nodeImage,
    User: `${appUser.uid}:${appUser.gid}`,
    WorkingDir: packageTarget,
    Env: [
      "NODE_ENV=production",
      `SANCTUM_APP=${spec.app}`,
      `SANCTUM_APP_SOCKETS=${socketTarget}`,
    ],
    Cmd: ["node", ...nodeFlags(spec.memoryMb), runner],
    Labels: {
      ...managedLabels(appRole),
      [appLabel]: spec.app,
      [folderLabel]: spec.folder,
      [memoryLabel]: String(spec.memoryMb),
    },
    HostConfig: {
      NetworkMode: network ?? "none",
      ReadonlyRootfs: true,
      Tmpfs: { "/tmp": temporarySpace },
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges"],
      // With no swap on top, which Docker otherwise allows as much again of.
      Memory: memory,
      MemorySwap: memory,
      NanoCpus: halfACore,
      PidsLimit: processes,
      Mounts: [
        {
          Type: "volume",
          Source: managerDataVolumeName,
          Target: packageTarget,
          ReadOnly: true,
          VolumeOptions: {
            NoCopy: true,
            Subpath: `${packagesFolder}/${spec.app}/${spec.folder}`,
          },
        },
        {
          Type: "volume",
          Source: managerDataVolumeName,
          Target: socketTarget,
          // Connecting needs no writing, and the core binds and changes the
          // socket here as root, so nothing of the app's may touch the folder.
          ReadOnly: true,
          VolumeOptions: {
            NoCopy: true,
            Subpath: `${socketsFolder}/${spec.app}`,
          },
        },
        {
          Type: "volume",
          Source: dataVolume,
          Target: dataTarget,
          VolumeOptions: { NoCopy: true },
        },
        ...serviceSockets.map(({ volume, path }) => ({
          Type: "volume",
          Source: volume,
          Target: path,
          ReadOnly: true,
          VolumeOptions: { NoCopy: true },
        })),
      ],
      RestartPolicy: { Name: "no" },
      LogConfig: {
        Type: "json-file",
        Config: { "max-size": "10m", "max-file": "3" },
      },
    },
  };
}

type Mount = {
  Target?: string;
  Source?: string;
  ReadOnly?: boolean;
  VolumeOptions?: { Subpath?: string };
};

// What Docker made differs from what was asked: a daemon's defaults or a kernel
// can quietly drop a setting. Memory limits may only be missing where the kernel
// has none to give, which is said in Needs attention.
export function effectiveDifferences(
  desired: ContainerCreateOptions,
  actual: ContainerInfo,
  memoryLimits: boolean,
) {
  const wanted = desired.HostConfig!;
  const got = actual.HostConfig;
  const differences: string[] = [];
  const same = (name: string, have: unknown, want: unknown) => {
    if (JSON.stringify(have) !== JSON.stringify(want)) differences.push(name);
  };
  same("its user", actual.Config.User, desired.User);
  same("its network", got.NetworkMode, wanted.NetworkMode);
  same("its read-only root", got.ReadonlyRootfs, wanted.ReadonlyRootfs);
  same("its temporary space", got.Tmpfs, wanted.Tmpfs);
  same("its capabilities", got.CapDrop, wanted.CapDrop);
  same("its privileges", got.Privileged ?? false, false);
  same("its security options", got.SecurityOpt, wanted.SecurityOpt);
  same("its processor", got.NanoCpus, wanted.NanoCpus);
  same("its processes", got.PidsLimit, wanted.PidsLimit);
  same(
    "its restarts",
    (got.RestartPolicy as { Name?: string } | undefined)?.Name,
    "no",
  );
  if (memoryLimits) {
    same("its memory", got.Memory, wanted.Memory);
    same("its swap", got.MemorySwap, wanted.MemorySwap);
  }
  const mount = ({ Target, Source, ReadOnly, VolumeOptions }: Mount) => ({
    Target,
    Source,
    ReadOnly: ReadOnly ?? false,
    Subpath: VolumeOptions?.Subpath,
  });
  same(
    "its folders",
    ((got.Mounts ?? []) as Mount[]).map(mount),
    (wanted.Mounts as Mount[]).map(mount),
  );
  return differences;
}

// Whether a running container is the one a start would make: the same package
// and memory, as this manager makes containers now, which a manager's update
// may have changed.
export function isAsMade(
  desired: ContainerCreateOptions,
  actual: ContainerInfo,
  memoryLimits: boolean,
  imageEnv: string[],
) {
  const labels = actual.Config.Labels ?? {};
  const wantedLabels = desired.Labels ?? {};
  // Docker merges image defaults with the manager's variables by name.
  const environment = (entries: string[]) =>
    [
      ...new Map(entries.map((entry) => [entry.split("=")[0], entry])).values(),
    ].sort();
  return (
    actual.State.Running &&
    actual.Config.Image === desired.Image &&
    JSON.stringify(actual.Config.Cmd) === JSON.stringify(desired.Cmd) &&
    actual.Config.WorkingDir === desired.WorkingDir &&
    JSON.stringify(environment(actual.Config.Env ?? [])) ===
      JSON.stringify(environment([...imageEnv, ...(desired.Env ?? [])])) &&
    Object.entries(wantedLabels).every(
      ([key, value]) => labels[key] === value,
    ) &&
    effectiveDifferences(desired, actual, memoryLimits).length === 0
  );
}

// The folders the core's container and apps' mount by subpath. Docker refuses a
// mount whose subpath doesn't exist, and Compose can't add a volume on an update.
export async function ensureAppFolders(dataDir: string) {
  await mkdir(join(dataDir, socketsFolder), { recursive: true });
  await mkdir(join(dataDir, packagesFolder), { recursive: true });
}

export function createAppContainers(options: {
  docker: AppDockerLike;
  // The manager's data volume, mounted here.
  dataDir: string;
  log: Log;
  totalMemory?: () => number;
  // Gives an app's socket folder to its user; only root can.
  ownFolder?: (path: string) => Promise<void>;
  images: Pick<AppImages, "ensure">;
  // Clears maintenance left behind by a previous manager, inside the queue.
  prepareImage?: (app: string) => Promise<void>;
  // Gives an app that reaches devices its network's holder and rules, when
  // this manager can.
  lan?: LanHolders;
  // Tells one the kernel killed for its memory where Docker's flag misses it.
  exits?: Pick<AppExits, "outOfMemory" | "stopping">;
  // What the manager has promised of memory and disk (capacity.ts).
  capacity?: Capacity;
  // An app's network for a service it reaches over HTTP is there, for the
  // service to join once the app holds it.
  onServiceNetwork?: () => void;
}) {
  const { docker, dataDir, log, images, prepareImage, lan, exits } = options;
  const capacity =
    options.capacity ??
    createCapacity({
      dataDir,
      totalMemory: options.totalMemory,
    });
  const { inTurn } = capacity;
  const ownFolder =
    options.ownFolder ??
    ((path: string) => chown(path, appUser.uid, appUser.gid));
  let knownLimits: boolean | undefined;

  async function memoryLimits() {
    if (knownLimits === undefined) {
      const info = await docker.info();
      knownLimits = info.MemoryLimit !== false && info.SwapLimit !== false;
    }
    return knownLimits;
  }

  async function inspectApp(app: string) {
    const name = appContainerName(app);
    const existing = await inspectContainer(docker, name);
    if (existing) {
      assertManaged({ labels: existing.Config.Labels, name }, appRole);
    }
    return existing;
  }

  async function statusOf(
    app: string,
    container: ContainerInfo | null,
  ): Promise<AppContainerStatus> {
    if (!container) return { app, state: "none" };
    const labels = container.Config.Labels ?? {};
    const { State: state } = container;
    const started = state.StartedAt && !state.StartedAt.startsWith("0001");
    const finished = state.FinishedAt && !state.FinishedAt.startsWith("0001");
    const status: AppContainerStatus = {
      app,
      state: state.Running ? "running" : "stopped",
      folder: labels[folderLabel],
      memoryMb: Number(labels[memoryLabel]),
      ...(started ? { startedAt: state.StartedAt } : {}),
    };
    if (!state.Running && finished) {
      status.exitCode = state.ExitCode ?? 0;
      status.outOfMemory = exits
        ? await exits.outOfMemory(container)
        : (state.OOMKilled ?? false);
      status.finishedAt = state.FinishedAt;
      if (state.Error) status.error = state.Error;
    }
    return status;
  }

  async function all() {
    const listed = await docker.listContainers({
      all: true,
      filters: { label: [`sanctum.role=${appRole}`] },
    });
    const containers: ContainerInfo[] = [];
    for (const { Id } of listed) {
      const container = await inspectContainer(docker, Id);
      const labels = container?.Config.Labels;
      if (
        container &&
        labels?.[appLabel] &&
        isOurs(labels) &&
        container.Name.replace(/^\//, "") === appContainerName(labels[appLabel])
      ) {
        containers.push(container);
      }
    }
    return containers;
  }

  // Every app container it holds, running or stopped, by its memory limit.
  async function held(): Promise<HeldApp[]> {
    return (await all()).map((each) => ({
      app: each.Config.Labels![appLabel]!,
      memoryMb: Number(each.Config.Labels![memoryLabel] ?? 0),
      isRunning: each.State.Running,
    }));
  }

  async function assertFits(spec: AppContainerSpec) {
    await capacity.assertFits(spec.app, spec.memoryMb, await held());
  }

  async function remove(app: string) {
    const existing = await inspectApp(app);
    if (!existing) return;
    const container = docker.getContainer(existing.Id);
    if (existing.State.Running) {
      exits?.stopping(existing);
      await container.stop({ t: 10 }).catch(() => undefined);
    }
    await container.remove({ force: true, v: true });
  }

  // One a crash left behind on its way to replacing the app's.
  async function removeNext(app: string) {
    const name = nextContainerName(app);
    const left = await inspectContainer(docker, name);
    if (left) {
      assertManaged({ labels: left.Config.Labels, name }, appRole);
      await docker.getContainer(left.Id).remove({ force: true, v: true });
    }
  }

  // The app's running container, when it's the one a start would make now:
  // one that reaches devices shares its running holder's network, whose rules
  // take the new core's policy.
  async function keptAsMade(
    spec: AppContainerSpec,
    policy: LanPolicy | undefined,
    serviceNetwork: string | undefined,
    serviceSockets: SocketMounts,
  ) {
    const existing = await inspectApp(spec.app);
    if (!existing?.State.Running) return undefined;
    const holder = policy ? await lan?.running(spec.app) : undefined;
    if (policy && !holder) return undefined;
    const network = holder ? `container:${holder.Id}` : serviceNetwork;
    const desired = appContainerOptions(
      spec,
      imageVolumeName(spec.app),
      network,
      serviceSockets,
    );
    // One whose image can't be read isn't known to be the same: it's replaced.
    const image = await docker
      .getImage(existing.Image)
      .inspect()
      .catch(() => undefined);
    if (
      !image ||
      !isAsMade(
        desired,
        existing,
        await memoryLimits(),
        image.Config?.Env ?? [],
      )
    )
      return undefined;
    // One whose rules can't take it is made again, holder and all.
    const version =
      holder && policy
        ? await lan!.keep(spec.app, holder, policy).catch((error: unknown) => {
            log(`${spec.app}'s network is made again (${String(error)})`);
            return null;
          })
        : undefined;
    if (version === null) return undefined;
    log(`Keeping ${desired.name} on ${spec.folder}`);
    await capacity.turningOn(spec.app);
    capacity.started(spec.app);
    return {
      ...(await statusOf(spec.app, existing)),
      kept: true,
      ...(version ? { lan: version } : {}),
    };
  }

  async function releaseImage(app: string) {
    const existing = await inspectApp(app);
    if (existing?.State.Running) {
      throw new AppRefusal(`${app} is running`, 409);
    }
    await removeNext(app);
    if (existing) {
      await docker.getContainer(existing.Id).remove({ v: true });
    }
  }

  return {
    memoryLimits,

    // Whether it can run apps yet: an update replaces the core before the
    // manager, so the core may still lack what apps need (core-container.ts).
    async ready() {
      const core = await inspectContainer(docker, coreContainerName);
      return core !== null && hasOnlyAppFolders(core);
    },

    // Whether it gives an app that reaches devices a network of its own.
    reachesDevices: () => lan !== undefined,

    // Starts the app's container, replacing any it had: the core restarts each
    // through this. With `keep`, one already running as this would make it goes
    // on, as after the core restarted: its app is said to be found again. One
    // that reaches devices comes with its first policy, whose rules its new
    // holder's network takes before its container starts.
    start(
      spec: AppContainerSpec,
      { keep = false, lan: policy }: { keep?: boolean; lan?: LanPolicy } = {},
    ) {
      return inTurn(async () => {
        const packageDir = join(dataDir, packagesFolder, spec.app, spec.folder);
        await access(join(packageDir, "package.json")).catch(() => {
          throw new AppRefusal(
            `${spec.app} has no staged package ${spec.folder}`,
            404,
          );
        });
        if (policy && !lan) {
          throw new AppRefusal(
            "This manager can't give an app a network of its own",
            409,
          );
        }
        const {
          usesBroker,
          httpServices,
          sockets: serviceSockets,
        } = await appServiceNetworks(packageDir, spec.app);
        for (const socket of serviceSockets)
          await ensureVolume(docker, socket.volume);
        // One network each: the device network's holder, the broker's, or one
        // service's.
        if (
          Number(Boolean(policy)) + Number(usesBroker) + httpServices.length >
          1
        ) {
          throw new AppRefusal(
            `${spec.app} can reach only one of devices, the broker and a service over HTTP`,
            409,
          );
        }
        const [httpService] = httpServices;
        if (keep) {
          const serviceNetwork = usesBroker
            ? brokerNetworkName(spec.app)
            : httpService && serviceNetworkName(spec.app, httpService);
          const kept = await keptAsMade(
            spec,
            policy,
            serviceNetwork,
            serviceSockets,
          );
          if (kept) return kept;
        }
        await assertFits(spec);
        await prepareImage?.(spec.app);
        const dataVolume = await images.ensure(
          spec.app,
          spec.dataMb ?? defaultImageMb,
          () => releaseImage(spec.app),
        );
        const sockets = join(dataDir, socketsFolder, spec.app);
        await mkdir(sockets, { recursive: true, mode: 0o700 });
        await ownFolder(sockets);
        await ensureImage(docker, nodeImage);
        await removeNext(spec.app);

        // Its rules are in place before anything of the app runs.
        const holder = policy ? await lan!.make(spec.app, policy) : undefined;
        const network = holder
          ? `container:${holder.id}`
          : usesBroker
            ? await brokerNetworkFor(docker, spec.app, log)
            : httpService
              ? await serviceNetworkFor(docker, spec.app, httpService)
              : undefined;
        // The service joins it once the app holds it.
        if (httpService) options.onServiceNetwork?.();

        // The one it replaces keeps running until this one is sure to start.
        const desired = appContainerOptions(
          spec,
          dataVolume,
          network,
          serviceSockets,
        );
        let container;
        try {
          const { id } = await docker.createContainer({
            ...desired,
            name: nextContainerName(spec.app),
          });
          container = docker.getContainer(id);
          const differences = effectiveDifferences(
            desired,
            await container.inspect(),
            await memoryLimits(),
          );
          if (differences.length > 0) {
            await container.remove({ force: true, v: true });
            throw new AppRefusal(
              `Docker would not give ${spec.app} ${differences.join(", ")}`,
              500,
            );
          }
        } catch (error) {
          if (holder) await lan!.discard(spec.app);
          throw error;
        }
        await remove(spec.app);
        // Its new holder takes the old one's place, or one it no longer
        // needs goes with its network.
        if (holder) await lan!.settle(spec.app);
        else await lan?.remove(spec.app);
        await container.rename({ name: desired.name });
        log(`Starting ${desired.name} from ${spec.folder}`);
        await capacity.turningOn(spec.app);
        await container.start();
        capacity.started(spec.app);
        return {
          ...(await statusOf(spec.app, await container.inspect())),
          ...(holder ? { lan: holder.version } : {}),
        };
      });
    },

    // Replaces what an app's network may reach (lan.ts).
    applyLan(app: string, change: Parameters<LanHolders["apply"]>[1]) {
      return inTurn(async () => {
        if (!lan) {
          throw new AppRefusal(
            "This manager can't give an app a network of its own",
            409,
          );
        }
        return lan.apply(app, change);
      });
    },

    // One that reaches devices whose holder has stopped stops too: its
    // network went with its holder, and it's never left running without.
    async stopStranded() {
      for (const container of await all()) {
        const mode = String(container.HostConfig.NetworkMode ?? "");
        if (!container.State.Running || !mode.startsWith("container:")) {
          continue;
        }
        const holder = await inspectContainer(
          docker,
          mode.slice("container:".length),
        );
        if (holder?.State.Running) continue;
        const app = container.Config.Labels![appLabel]!;
        log(`Stopping ${appContainerName(app)}: its network's holder stopped`);
        exits?.stopping(container);
        await docker
          .getContainer(container.Id)
          .stop({ t: 10 })
          .catch(() => undefined);
      }
    },

    // Work on its image, in turn with starting it. Unless it may go on running,
    // refused while it runs: Docker has the image mounted, and SQLite has it open.
    onItsImage<T>(
      app: string,
      work: (releaseVolume: () => Promise<void>) => Promise<T>,
      options: { whileRunning?: boolean } = {},
    ) {
      return inTurn(async () => {
        const existing = await inspectApp(app);
        if (existing?.State.Running && !options.whileRunning) {
          throw new AppRefusal(`${app} is running`, 409);
        }
        await prepareImage?.(app);
        return work(() => releaseImage(app));
      });
    },

    held,

    // Stops it and keeps the container, whose exit says why it stopped. One
    // the core turned off gives its room back until it starts again.
    stop(app: string, { off = false }: { off?: boolean } = {}) {
      return inTurn(async () => {
        const existing = await inspectApp(app);
        if (existing?.State.Running) {
          log(`Stopping ${appContainerName(app)}`);
          exits?.stopping(existing);
          try {
            await docker.getContainer(existing.Id).stop({ t: 10 });
          } catch (error) {
            // It can exit between the inspection and Docker's stop request.
            if ((await inspectApp(app))?.State.Running !== false) throw error;
          }
        }
        await lan?.stop(app);
        if (off) await capacity.turnedOff(app);
        return statusOf(app, await inspectApp(app));
      });
    },

    remove(app: string) {
      return inTurn(async () => {
        log(`Removing ${appContainerName(app)}`);
        await removeNext(app);
        await remove(app);
        await removeBrokerNetwork(docker, app, log);
        await removeServiceNetworks(docker, app, log);
        await lan?.remove(app);
        await capacity.gone(app);
      });
    },

    async status(app: string) {
      return statusOf(app, await inspectApp(app));
    },

    async list() {
      const containers = await all();
      return Promise.all(
        containers.map((each) =>
          statusOf(each.Config.Labels![appLabel]!, each),
        ),
      );
    },
  };
}

export type AppContainers = ReturnType<typeof createAppContainers>;
