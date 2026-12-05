import { createServer } from "node:net";

import {
  assertManaged,
  ensureNetwork,
  ensureVolume,
  managedLabels,
  startExistingContainer,
  type Log,
} from "./docker-resources.js";
import {
  ensureImage,
  errorMessage,
  inspectContainer,
  type ContainerCreateOptions,
  type ContainerInfo,
  type DockerClientLike,
} from "./docker.js";
import { restartPolicy, stack, stackCore, stacked } from "./stack.js";

// The core runs in a container the manager owns. Compose starts only the
// manager; the manager creates the core, keeps it running and updates it.

export const coreContainerName = stacked("sanctum-core");
// The core an update replaced, kept stopped until the update commits.
export const previousCoreContainerName = stacked("sanctum-core-previous");
export const coreRole = "core";
// Services such as the MQTT broker join this network to reach the core.
export const sanctumNetworkName = stacked("sanctum");
// Created by Compose, which mounts it into the manager for backups.
export const coreVolumeName = stacked("sanctum-core-data");
export const corePort = 4100;
// Smart speakers fetch the announcements they play from the core here, over
// plain HTTP, since they check HTTPS only against public roots. It's
// published on IPv4 only, so the home's network reaches it and a public IPv6
// address doesn't.
export const speakerPort = 4180;
// Wall displays load the shell and pair over plain HTTP here, while the
// household has them turned on; IPv4 only, as the speakers' port.
export const displayPort = 4140;
// Home Assistant's port, published onto the display port while the household
// has Home Assistant compatibility on, for displays that connect only to
// Home Assistant, such as Shelly's.
export const homeAssistantPort = 8123;
// The manager's socket lives in this volume, which Compose creates and mounts
// into the manager; the core is the only other container that mounts it.
export const socketVolumeName = stacked("sanctum-manager-socket");
export const socketDirectory = "/run/sanctum";
// Compose names it (deploy/compose.yml), so an update can't change it. It holds
// apps' sockets and staged packages, which the core's container and apps' mount
// by subpath.
export const managerDataVolumeName = stacked("sanctum-manager-data");
export const coreAppSocketsTarget = "/run/sanctum-apps";
export const corePackagesTarget = "/packages";
// The group the socket belongs to. The core's container joins it.
export const socketGroupId = 4200;
// The origins the apps load the client from, which may read the core's
// responses: the desktop app's (apps/desktop).
export const clientOrigins = ["app://sanctum"];

// Where the host publishes the speakers' port: 4180 on a host, a stack's own
// port where it has one, and nowhere on a stack that gives none.
function publishedSpeakerPort() {
  return stackCore ? (stackCore.speakerPort ?? null) : speakerPort;
}

// And the display port's: 4140 on a host, a stack's own where it has one.
export function publishedDisplayPort() {
  return stackCore ? (stackCore.displayPort ?? null) : displayPort;
}

// And Home Assistant's: 8123 on a host, a stack's own where it has one.
export function publishedHomeAssistantPort() {
  return stackCore ? (stackCore.homeAssistantPort ?? null) : homeAssistantPort;
}

const speakerPortFallback = "sanctum.core.speaker-port-unavailable";
const displayPortFallback = "sanctum.core.display-port-unavailable";
const homeAssistantPortFallback =
  "sanctum.core.home-assistant-port-unavailable";

export type CoreContainerChoices = {
  // Another program holds the speakers' port.
  withoutSpeakers?: boolean;
  // The household turned wall displays on.
  displays?: boolean;
  // They're on, but another program holds the display port.
  withoutDisplays?: boolean;
  // The household turned Home Assistant compatibility on, with displays.
  homeAssistant?: boolean;
  // It's on, but another program holds Home Assistant's port.
  withoutHomeAssistant?: boolean;
};

export function coreContainerOptions(
  image: string,
  choices: CoreContainerChoices = {},
): ContainerCreateOptions {
  const { withoutSpeakers = false } = choices;
  const published = withoutSpeakers ? null : publishedSpeakerPort();
  const display =
    choices.displays && !choices.withoutDisplays
      ? publishedDisplayPort()
      : null;
  const homeAssistant =
    display !== null && choices.homeAssistant && !choices.withoutHomeAssistant
      ? publishedHomeAssistantPort()
      : null;
  return {
    name: coreContainerName,
    Image: image,
    Labels: {
      ...managedLabels(coreRole),
      ...(withoutSpeakers && { [speakerPortFallback]: "true" }),
      ...(choices.displays &&
        choices.withoutDisplays && { [displayPortFallback]: "true" }),
      ...(display !== null &&
        choices.homeAssistant &&
        choices.withoutHomeAssistant && {
          [homeAssistantPortFallback]: "true",
        }),
      // Keep the requested mounts: Docker Desktop rewrites their source
      // paths inside its VM, so its inspected Binds cannot be compared to
      // paths on the Mac when the stack starts again.
      ...(stackCore
        ? { "sanctum.stack.core-binds": stackCore.binds.join(";") }
        : {}),
    },
    Env: [
      `CORE_ALLOWED_ORIGINS=${clientOrigins.join(",")}`,
      ...(published === null
        ? []
        : [
            `CORE_SPEAKER_PORT=${speakerPort}`,
            // The port in the addresses it gives speakers.
            `CORE_SPEAKER_PUBLISHED_PORT=${published}`,
          ]),
      ...(display === null
        ? []
        : [
            `CORE_DISPLAY_PORT=${displayPort}`,
            // The port in the address Settings shows for displays.
            `CORE_DISPLAY_PUBLISHED_PORT=${display}`,
          ]),
      // Home Assistant's port reaches the display port too, and the core
      // answers Home Assistant's check there while this is set.
      ...(homeAssistant === null
        ? []
        : [`CORE_HOME_ASSISTANT_PORT=${homeAssistant}`]),
      ...(stackCore?.env ?? []),
      ...(withoutSpeakers ? ["CORE_SPEAKER_PORT=0"] : []),
    ],
    ExposedPorts: {
      [`${corePort}/tcp`]: {},
      ...(published === null ? {} : { [`${speakerPort}/tcp`]: {} }),
      ...(display === null ? {} : { [`${displayPort}/tcp`]: {} }),
    },
    // Docker's own liveness check, inside the container: the core serves only
    // HTTPS, and the update path checks it against the host CA instead. A
    // stack's core may serve plain HTTP.
    Healthcheck: stack
      ? { Test: ["NONE"] }
      : {
          Test: [
            "CMD",
            "wget",
            "--no-check-certificate",
            "-qO-",
            `https://127.0.0.1:${corePort}/api/health`,
          ],
          Interval: 30_000_000_000,
          Timeout: 5_000_000_000,
          Retries: 3,
        },
    HostConfig: {
      // An init process runs first and takes in what the health check leaves:
      // BusyBox's wget doesn't wait for the helper it starts for HTTPS, and
      // Node, were it first, reaps nothing, so each check would leave a zombie.
      Init: true,
      Binds: [
        `${coreVolumeName}:/data`,
        `${socketVolumeName}:${socketDirectory}`,
        ...(stackCore?.binds ?? []),
      ],
      Mounts: [
        {
          Type: "volume",
          Source: managerDataVolumeName,
          Target: coreAppSocketsTarget,
          VolumeOptions: { NoCopy: true, Subpath: "sockets" },
        },
        {
          Type: "volume",
          Source: managerDataVolumeName,
          Target: corePackagesTarget,
          ReadOnly: true,
          VolumeOptions: { NoCopy: true, Subpath: "packages" },
        },
      ],
      GroupAdd: [String(socketGroupId)],
      PortBindings: {
        [`${corePort}/tcp`]: [
          stackCore?.port
            ? { HostIp: "127.0.0.1", HostPort: String(stackCore.port) }
            : { HostPort: String(corePort) },
        ],
        ...(published === null
          ? {}
          : {
              [`${speakerPort}/tcp`]: [
                { HostIp: "0.0.0.0", HostPort: String(published) },
              ],
            }),
        ...(display === null
          ? {}
          : {
              [`${displayPort}/tcp`]: [
                { HostIp: "0.0.0.0", HostPort: String(display) },
                ...(homeAssistant === null
                  ? []
                  : [{ HostIp: "0.0.0.0", HostPort: String(homeAssistant) }]),
              ],
            }),
      },
      RestartPolicy: restartPolicy,
      LogConfig: {
        Type: "json-file",
        Config: { "max-size": "10m", "max-file": "3" },
      },
    },
    NetworkingConfig: { EndpointsConfig: { [sanctumNetworkName]: {} } },
  };
}

function portConflict(error: unknown, port: number | null) {
  if (port === null) return false;
  const message = errorMessage(error);
  return (
    new RegExp(`:${port}(?!\\d)`).test(message) &&
    /port is already allocated|address already in use/i.test(message)
  );
}

const speakerPortConflict = (error: unknown) =>
  portConflict(error, publishedSpeakerPort());

// Whether a port is free on the host, for the core to publish.
export async function portAvailable(docker: DockerClientLike, port: number) {
  // Docker can reserve a published port without a userspace listener.
  const containers = await docker.listContainers();
  if (
    containers.some(({ Ports }) =>
      Ports?.some(
        (binding) => binding.Type === "tcp" && binding.PublicPort === port,
      ),
    )
  )
    return false;
  return new Promise<boolean>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") resolve(false);
      else reject(error);
    });
    probe.listen(port, "0.0.0.0", () => probe.close(() => resolve(true)));
  });
}

// Creates and starts the core. Should another program hold the speakers',
// the display port or Home Assistant's, the core starts without it rather
// than not at all, and
// says so on its container, so reconciling tries the port again only once
// it's free.
export async function startCoreContainer(
  options: {
    docker: DockerClientLike;
    image: string;
    log: Log;
  } & CoreContainerChoices,
) {
  const { docker, image, log } = options;
  const choices: CoreContainerChoices = {
    withoutSpeakers: options.withoutSpeakers ?? false,
    displays: options.displays ?? false,
    withoutDisplays: options.withoutDisplays ?? false,
    homeAssistant: options.homeAssistant ?? false,
    withoutHomeAssistant: options.withoutHomeAssistant ?? false,
  };
  for (;;) {
    await docker.createContainer(coreContainerOptions(image, choices));
    try {
      await docker.getContainer(coreContainerName).start();
      return;
    } catch (error) {
      if (!choices.withoutSpeakers && speakerPortConflict(error)) {
        log(
          `The speaker port is in use. Starting ${coreContainerName} without announcements.`,
        );
        choices.withoutSpeakers = true;
      } else if (
        choices.displays &&
        !choices.withoutDisplays &&
        choices.homeAssistant &&
        !choices.withoutHomeAssistant &&
        portConflict(error, publishedHomeAssistantPort())
      ) {
        log(
          `Home Assistant's port is in use. Starting ${coreContainerName} without Home Assistant compatibility.`,
        );
        choices.withoutHomeAssistant = true;
      } else if (
        choices.displays &&
        !choices.withoutDisplays &&
        portConflict(error, publishedDisplayPort())
      ) {
        log(
          `The display port is in use. Starting ${coreContainerName} without wall displays.`,
        );
        choices.withoutDisplays = true;
      } else {
        throw error;
      }
      await docker.getContainer(coreContainerName).remove({ force: true });
    }
  }
}

// Whether a core's container can reach apps' sockets and packages. An older
// manager's update makes one that can't, and only a new manager can tell: an
// installed manager can't be taught, and it starts the new core first.
export function hasAppFolders(core: ContainerInfo) {
  const mounts = (core.HostConfig.Mounts ?? []) as Array<{ Target?: string }>;
  return [coreAppSocketsTarget, corePackagesTarget].every((target) =>
    mounts.some((mount) => mount.Target === target),
  );
}

// Whether a core's container starts with an init process. An older manager's
// update makes one without, as with the folders, and a container only gets
// one when it is created.
export function hasInit(core: ContainerInfo) {
  return core.HostConfig.Init === true;
}

// Whether a core's container publishes the port speakers fetch announcements
// from, where this manager publishes one. A core made before the port, or by
// an older manager's update, has none, and a container only gets one when it
// is created.
export function hasSpeakerPort(core: ContainerInfo) {
  if (publishedSpeakerPort() === null) return true;
  const bindings = (core.HostConfig.PortBindings ?? {}) as Record<
    string,
    unknown[] | null
  >;
  return (bindings[`${speakerPort}/tcp`]?.length ?? 0) > 0;
}

// Whether a core's container publishes the display port, which it does just
// while the household has wall displays on.
export function hasDisplayPort(core: ContainerInfo) {
  const bindings = (core.HostConfig.PortBindings ?? {}) as Record<
    string,
    unknown[] | null
  >;
  return (bindings[`${displayPort}/tcp`]?.length ?? 0) > 0;
}

// Whether it also publishes Home Assistant's port onto the display port,
// which it does just while Home Assistant compatibility is on.
export function hasHomeAssistantPort(core: ContainerInfo) {
  const published = publishedHomeAssistantPort();
  if (published === null) return false;
  const bindings = (core.HostConfig.PortBindings ?? {}) as Record<
    string,
    Array<{ HostPort?: string }> | null
  >;
  return (bindings[`${displayPort}/tcp`] ?? []).some(
    ({ HostPort }) => HostPort === String(published),
  );
}

// And only those folders: a Docker too old to know subpaths ignores them and
// mounts the manager's whole volume there. Recreating wouldn't help, so this
// only decides whether the manager says it can run apps.
export function hasOnlyAppFolders(core: ContainerInfo) {
  const mounts = (core.HostConfig.Mounts ?? []) as Array<{
    Target?: string;
    VolumeOptions?: { Subpath?: string };
  }>;
  const subpath = (target: string) =>
    mounts.find((mount) => mount.Target === target)?.VolumeOptions?.Subpath;
  return (
    subpath(coreAppSocketsTarget) === "sockets" &&
    subpath(corePackagesTarget) === "packages"
  );
}

// Makes sure the core exists and runs. It never changes the core's image:
// that only happens through an update, with its backup and health check.
export async function reconcileCore(options: {
  docker: DockerClientLike;
  image: string;
  log: Log;
  // Whether the household has wall displays on, which publishes their port.
  displays?: boolean;
  // And Home Assistant compatibility, which publishes Home Assistant's.
  homeAssistant?: boolean;
  portAvailable?: (port: number) => Promise<boolean>;
}) {
  const { docker, image, log } = options;
  const displays =
    (options.displays ?? false) && publishedDisplayPort() !== null;
  const homeAssistant =
    displays &&
    (options.homeAssistant ?? false) &&
    publishedHomeAssistantPort() !== null;
  const available =
    options.portAvailable ?? ((port: number) => portAvailable(docker, port));
  await ensureNetwork(docker, sanctumNetworkName);
  await ensureVolume(docker, coreVolumeName);
  await ensureVolume(docker, socketVolumeName);

  const existing = await inspectContainer(docker, coreContainerName);
  let withoutSpeakers = false;
  let withoutDisplays = false;
  let withoutHomeAssistant = false;
  if (existing) {
    assertManaged(
      { labels: existing.Config.Labels, name: coreContainerName },
      coreRole,
    );
    const published = publishedSpeakerPort();
    if (
      published !== null &&
      existing.Config.Labels?.[speakerPortFallback] === "true"
    ) {
      try {
        withoutSpeakers = !(await available(published));
      } catch (error) {
        log(`Could not check the speaker port: ${errorMessage(error)}`);
        withoutSpeakers = true;
      }
    }
    // Turned on while another program held the port: tried again once it's
    // free.
    if (
      displays &&
      !hasDisplayPort(existing) &&
      existing.Config.Labels?.[displayPortFallback] === "true"
    ) {
      try {
        withoutDisplays = !(await available(publishedDisplayPort()!));
      } catch (error) {
        log(`Could not check the display port: ${errorMessage(error)}`);
        withoutDisplays = true;
      }
    }
    if (
      homeAssistant &&
      !hasHomeAssistantPort(existing) &&
      existing.Config.Labels?.[homeAssistantPortFallback] === "true"
    ) {
      try {
        withoutHomeAssistant = !(await available(
          publishedHomeAssistantPort()!,
        ));
      } catch (error) {
        log(`Could not check Home Assistant's port: ${errorMessage(error)}`);
        withoutHomeAssistant = true;
      }
    }
    // What it publishes for displays once recreated.
    const serving = displays && !withoutDisplays;
    const lacks = !hasAppFolders(existing)
      ? "with the folders apps need"
      : !hasInit(existing)
        ? "with an init process"
        : !withoutSpeakers && !hasSpeakerPort(existing)
          ? "with the port speakers fetch sound from"
          : serving && !hasDisplayPort(existing)
            ? "with the port wall displays connect to"
            : !displays && hasDisplayPort(existing)
              ? "without the port wall displays connect to"
              : serving &&
                  homeAssistant &&
                  !withoutHomeAssistant &&
                  !hasHomeAssistantPort(existing)
                ? "with Home Assistant's port for wall displays"
                : !homeAssistant && hasHomeAssistantPort(existing)
                  ? "without Home Assistant's port"
                  : null;
    if (!lacks) {
      try {
        const started = await startExistingContainer({
          container: existing,
          docker,
          log,
          networkName: sanctumNetworkName,
        });
        if (started) return existing.Image;
      } catch (error) {
        if (!withoutSpeakers && speakerPortConflict(error)) {
          log(
            `The speaker port is in use. Starting ${coreContainerName} without announcements.`,
          );
          withoutSpeakers = true;
        } else if (
          hasHomeAssistantPort(existing) &&
          portConflict(error, publishedHomeAssistantPort())
        ) {
          log(
            `Home Assistant's port is in use. Starting ${coreContainerName} without Home Assistant compatibility.`,
          );
          withoutHomeAssistant = true;
        } else if (
          hasDisplayPort(existing) &&
          portConflict(error, publishedDisplayPort())
        ) {
          log(
            `The display port is in use. Starting ${coreContainerName} without wall displays.`,
          );
          withoutDisplays = true;
        } else {
          throw error;
        }
        await docker.getContainer(existing.Id).remove({ force: true });
      }
    } else {
      // Once, and with the image it has. Its data is in its volume.
      log(`Recreating ${coreContainerName} ${lacks}`);
      const container = docker.getContainer(existing.Id);
      await container.stop({ t: 30 }).catch(() => undefined);
      await container.remove({ force: true });
    }
  }

  const desiredImage = existing?.Image ?? image;
  log(`Creating ${coreContainerName} from ${desiredImage}`);
  await ensureImage(docker, desiredImage);
  await startCoreContainer({
    docker,
    image: desiredImage,
    log,
    withoutSpeakers,
    displays,
    withoutDisplays,
    homeAssistant,
    withoutHomeAssistant,
  });
  return (await inspectContainer(docker, coreContainerName))!.Image;
}
