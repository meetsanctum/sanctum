import { describe, expect, it, vi } from "vitest";

import {
  coreContainerName,
  coreContainerOptions,
  hasDisplayPort,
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
  const portAvailable = vi.fn(async () => true);
  const reconcile = (displays: boolean) =>
    reconcileCore({ docker, image: coreImage, log, displays, portAvailable });
  return { docker, log, portAvailable, reconcile };
}

const portTaken = () =>
  new Error("Bind for 0.0.0.0:4140 failed: port is already allocated");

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

describe("turning wall displays on or off", () => {
  function displays(
    docker: FakeDocker,
    options: { busy?: boolean; available?: boolean } = {},
  ) {
    const saved: boolean[] = [];
    const apply = vi.fn();
    const portAvailable = vi.fn(async () => options.available ?? true);
    const made = createDisplays({
      docker,
      save: async (on) => void saved.push(on),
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
    expect(saved).toEqual([true]);
    expect(portAvailable).toHaveBeenCalledWith(4140);
    expect(apply).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(apply).toHaveBeenCalledOnce());

    await made.set(false);
    expect(saved).toEqual([true, false]);
  });

  it("refuses to turn them on while another program holds the port", async () => {
    const docker = new FakeDocker();
    const { displays: made, saved } = displays(docker, { available: false });
    await expect(made.set(true)).rejects.toMatchObject({ code: "port_taken" });
    expect(saved).toEqual([]);
    // Turning them off needs no port.
    await made.set(false);
    expect(saved).toEqual([false]);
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
    expect(saved).toEqual([true]);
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
    expect(off.json()).toEqual({ on: false });
  });
});
