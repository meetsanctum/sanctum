import { describe, expect, it, vi } from "vitest";

import {
  coreContainerName,
  coreContainerOptions,
  hasDisplayPort,
  hasHomeAssistantPort,
  reconcileCore,
} from "../src/core-container.js";
import { createDisplays, DisplaysError } from "../src/displays.js";
import { createServer } from "../src/server.js";
import { FakeDocker } from "./fake-docker.js";

const coreImage = "localhost:5000/sanctum-core:dev-1";

function setup() {
  const docker = new FakeDocker();
  docker.load(coreImage, { title: "sanctum-core", version: "dev-1" });
  const log = vi.fn();
  const portAvailable = vi.fn(async (_port: number) => true);
  const reconcile = (displays: boolean, homeAssistant = false) =>
    reconcileCore({
      docker,
      image: coreImage,
      log,
      displays,
      homeAssistant,
      portAvailable,
    });
  return { docker, log, portAvailable, reconcile };
}

const portTaken = (port = 4140) =>
  new Error(`Bind for 0.0.0.0:${port} failed: port is already allocated`);

describe("the core's container and the display port", () => {
  it("publishes 4140 on IPv4 only while wall displays are on", () => {
    const on = coreContainerOptions(coreImage, { displays: true });
    expect(on.HostConfig?.PortBindings).toMatchObject({
      "4140/tcp": [{ HostIp: "0.0.0.0", HostPort: "4140" }],
    });
    expect(on.ExposedPorts).toHaveProperty("4140/tcp");
    expect(on.Env).toEqual(
      expect.arrayContaining([
        "CORE_DISPLAY_PORT=4140",
        "CORE_DISPLAY_PUBLISHED_PORT=4140",
      ]),
    );

    const off = coreContainerOptions(coreImage);
    expect(off.HostConfig?.PortBindings).not.toHaveProperty("4140/tcp");
    expect(off.ExposedPorts).not.toHaveProperty("4140/tcp");
    expect(off.Env!.some((each) => each.startsWith("CORE_DISPLAY"))).toBe(
      false,
    );
  });

  it("recreates the core with the port when displays go on, and without it when they go off", async () => {
    const { docker, log, reconcile } = setup();
    await reconcile(false);
    const without = docker.container(coreContainerName)!;
    expect(
      hasDisplayPort(await docker.getContainer(without.id).inspect()),
    ).toBe(false);

    await reconcile(true);
    const with_ = docker.container(coreContainerName)!;
    expect(with_.id).not.toBe(without.id);
    expect(with_.running).toBe(true);
    expect(hasDisplayPort(await docker.getContainer(with_.id).inspect())).toBe(
      true,
    );
    expect(log).toHaveBeenCalledWith(
      `Recreating ${coreContainerName} with the port wall displays connect to`,
    );

    // Nothing to do while the choice stands.
    docker.events = [];
    await reconcile(true);
    expect(docker.events).toEqual([]);

    await reconcile(false);
    const closed = docker.container(coreContainerName)!;
    expect(closed.id).not.toBe(with_.id);
    expect(hasDisplayPort(await docker.getContainer(closed.id).inspect())).toBe(
      false,
    );
    expect(log).toHaveBeenCalledWith(
      `Recreating ${coreContainerName} without the port wall displays connect to`,
    );
  });

  it("keeps the core running without displays while another program holds the port", async () => {
    const { docker, log, portAvailable, reconcile } = setup();
    await reconcile(false);
    portAvailable.mockResolvedValue(false);
    docker.startError = portTaken();

    await reconcile(true);
    const fallback = docker.container(coreContainerName)!;
    expect(fallback.running).toBe(true);
    expect(
      hasDisplayPort(await docker.getContainer(fallback.id).inspect()),
    ).toBe(false);
    expect(log).toHaveBeenCalledWith(
      `The display port is in use. Starting ${coreContainerName} without wall displays.`,
    );

    // It tries again only once the port is free.
    docker.events = [];
    await reconcile(true);
    expect(docker.container(coreContainerName)!.id).toBe(fallback.id);
    expect(docker.events).toEqual([]);

    portAvailable.mockResolvedValue(true);
    await reconcile(true);
    const restored = docker.container(coreContainerName)!;
    expect(restored.id).not.toBe(fallback.id);
    expect(
      hasDisplayPort(await docker.getContainer(restored.id).inspect()),
    ).toBe(true);
  });
});

describe("the core's container and Home Assistant's port", () => {
  it("publishes 8123 onto the display port only with displays and compatibility on", () => {
    const on = coreContainerOptions(coreImage, {
      displays: true,
      homeAssistant: true,
    });
    expect(on.HostConfig?.PortBindings).toMatchObject({
      "4140/tcp": [
        { HostIp: "0.0.0.0", HostPort: "4140" },
        { HostIp: "0.0.0.0", HostPort: "8123" },
      ],
    });
    expect(on.Env).toContain("CORE_HOME_ASSISTANT_PORT=8123");

    // Compatibility alone publishes nothing.
    const alone = coreContainerOptions(coreImage, { homeAssistant: true });
    expect(alone.HostConfig?.PortBindings).not.toHaveProperty("4140/tcp");
    expect(alone.Env!.some((each) => each.startsWith("CORE_HOME"))).toBe(false);

    const displaysOnly = coreContainerOptions(coreImage, { displays: true });
    expect(displaysOnly.HostConfig?.PortBindings).toEqual(
      expect.objectContaining({
        "4140/tcp": [{ HostIp: "0.0.0.0", HostPort: "4140" }],
      }),
    );
    expect(displaysOnly.Env!.some((each) => each.startsWith("CORE_HOME"))).toBe(
      false,
    );
  });

  it("recreates the core with the port when compatibility goes on, and without it when it goes off", async () => {
    const { docker, log, reconcile } = setup();
    await reconcile(true);
    const displays = docker.container(coreContainerName)!;

    await reconcile(true, true);
    const with_ = docker.container(coreContainerName)!;
    expect(with_.id).not.toBe(displays.id);
    const inspected = await docker.getContainer(with_.id).inspect();
    expect(hasDisplayPort(inspected)).toBe(true);
    expect(hasHomeAssistantPort(inspected)).toBe(true);
    expect(log).toHaveBeenCalledWith(
      `Recreating ${coreContainerName} with Home Assistant's port for wall displays`,
    );

    docker.events = [];
    await reconcile(true, true);
    expect(docker.events).toEqual([]);

    await reconcile(true, false);
    const without = docker.container(coreContainerName)!;
    expect(without.id).not.toBe(with_.id);
    const after = await docker.getContainer(without.id).inspect();
    expect(hasDisplayPort(after)).toBe(true);
    expect(hasHomeAssistantPort(after)).toBe(false);
    expect(log).toHaveBeenCalledWith(
      `Recreating ${coreContainerName} without Home Assistant's port`,
    );
  });

  it("keeps displays on without compatibility while another program holds 8123", async () => {
    const { docker, log, portAvailable, reconcile } = setup();
    await reconcile(true);
    portAvailable.mockImplementation(async (port: number) => port !== 8123);
    docker.startError = portTaken(8123);

    await reconcile(true, true);
    const fallback = docker.container(coreContainerName)!;
    expect(fallback.running).toBe(true);
    const inspected = await docker.getContainer(fallback.id).inspect();
    expect(hasDisplayPort(inspected)).toBe(true);
    expect(hasHomeAssistantPort(inspected)).toBe(false);
    expect(log).toHaveBeenCalledWith(
      `Home Assistant's port is in use. Starting ${coreContainerName} without Home Assistant compatibility.`,
    );

    // It tries again only once the port is free.
    docker.events = [];
    await reconcile(true, true);
    expect(docker.container(coreContainerName)!.id).toBe(fallback.id);
    expect(docker.events).toEqual([]);

    portAvailable.mockResolvedValue(true);
    await reconcile(true, true);
    const restored = docker.container(coreContainerName)!;
    expect(restored.id).not.toBe(fallback.id);
    expect(
      hasHomeAssistantPort(await docker.getContainer(restored.id).inspect()),
    ).toBe(true);
  });
});

describe("turning wall displays on or off", () => {
  function displays(
    docker: FakeDocker,
    options: { busy?: boolean; available?: boolean; taken?: number } = {},
  ) {
    const saved: Array<{ on: boolean; homeAssistant: boolean }> = [];
    const apply = vi.fn();
    const portAvailable = vi.fn(
      async (port: number) => options.available ?? port !== options.taken,
    );
    const made = createDisplays({
      docker,
      save: async (choice) => void saved.push(choice),
      busy: async () => options.busy ?? false,
      apply,
      portAvailable,
      applyAfterMs: 0,
    });
    return { displays: made, saved, apply, portAvailable };
  }

  it("saves the choice and recreates the core a moment after answering", async () => {
    const docker = new FakeDocker();
    const { displays: made, saved, apply, portAvailable } = displays(docker);
    await made.set(true);
    expect(saved).toEqual([{ on: true, homeAssistant: false }]);
    expect(portAvailable).toHaveBeenCalledWith(4140);
    expect(apply).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(apply).toHaveBeenCalledOnce());

    await made.set(true, true);
    expect(portAvailable).toHaveBeenCalledWith(8123);
    // Turning displays off turns compatibility off with them.
    await made.set(false, true);
    expect(saved).toEqual([
      { on: true, homeAssistant: false },
      { on: true, homeAssistant: true },
      { on: false, homeAssistant: false },
    ]);
  });

  it("refuses compatibility while another program holds 8123, and says which port", async () => {
    const docker = new FakeDocker();
    const { displays: made, saved } = displays(docker, { taken: 8123 });
    await expect(made.set(true, true)).rejects.toMatchObject({
      code: "home_assistant_port_taken",
    });
    expect(saved).toEqual([]);
    await made.set(true);
    expect(saved).toEqual([{ on: true, homeAssistant: false }]);
  });

  it("refuses to turn them on while another program holds the port", async () => {
    const docker = new FakeDocker();
    const { displays: made, saved } = displays(docker, { available: false });
    await expect(made.set(true)).rejects.toMatchObject({ code: "port_taken" });
    expect(saved).toEqual([]);
    // Turning them off needs no port.
    await made.set(false);
    expect(saved).toEqual([{ on: false, homeAssistant: false }]);
  });

  it("takes the port as free when the core already serves it", async () => {
    const docker = new FakeDocker();
    docker.load(coreImage, { title: "sanctum-core", version: "dev-1" });
    await docker.createContainer(
      coreContainerOptions(coreImage, { displays: true }),
    );
    const {
      displays: made,
      saved,
      portAvailable,
    } = displays(docker, {
      available: false,
    });
    await made.set(true);
    expect(saved).toEqual([{ on: true, homeAssistant: false }]);
    expect(portAvailable).not.toHaveBeenCalled();
  });

  it("waits for an update to finish", async () => {
    const docker = new FakeDocker();
    const { displays: made } = displays(docker, { busy: true });
    await expect(made.set(true)).rejects.toBeInstanceOf(DisplaysError);
    await expect(made.set(true)).rejects.toMatchObject({ code: "busy" });
  });

  it("answers the core on its socket", async () => {
    const docker = new FakeDocker();
    const taken = displays(docker, { available: false }).displays;
    const server = createServer(
      { version: "1.2.3" },
      { host: { displays: taken } as never },
    );
    const put = (payload: unknown) =>
      server.inject({
        method: "PUT",
        url: "/api/displays",
        payload: payload as object,
      });

    expect((await put({ on: "yes" })).statusCode).toBe(400);
    const refused = await put({ on: true });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "port_taken" });
    const off = await put({ on: false });
    expect(off.statusCode).toBe(202);
    expect(off.json()).toEqual({ on: false, homeAssistant: false });
  });
});
