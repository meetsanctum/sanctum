import { pbkdf2Sync } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { sanctumNetworkName } from "../src/core-container.js";
import { ensureVolume } from "../src/docker-resources.js";
import { createOperations } from "../src/operations.js";
import { mosquittoImage } from "../src/services/mosquitto.js";
import {
  createServices,
  ServiceBusyError,
  ServiceRequestError,
  UnknownServiceError,
} from "../src/services/services.js";
import { createServicesStateStore } from "../src/services/state.js";
import { zigbee2mqttImage } from "../src/services/zigbee2mqtt.js";
import { FakeDocker } from "./fake-docker.js";
import { conbee, hostDev, zbt2 } from "./host-dev.js";

const app = "sanctum.zigbee";

async function setup() {
  const docker = new FakeDocker();
  docker.publish(mosquittoImage, { title: "mosquitto", version: "2.1.2" });
  docker.publish(zigbee2mqttImage, { title: "zigbee2mqtt", version: "2.14.2" });
  const dataDir = await mkdtemp(join(tmpdir(), "sanctum-manager-"));
  const dev = await hostDev();
  const log = vi.fn();
  const onChange = vi.fn();
  const store = await createServicesStateStore(dataDir);
  // A manager process: a restart or an update makes a new one over the
  // same data and containers.
  const start = async (stateStore?: typeof store) => {
    const services = createServices({
      operations: createOperations(),
      docker,
      store: stateStore ?? (await createServicesStateStore(dataDir)),
      dataDir,
      hostDevDir: dev.root,
      log,
      onChange,
    });
    await services.start();
    return services;
  };
  return {
    docker,
    dataDir,
    dev,
    log,
    onChange,
    store,
    services: await start(store),
    start,
  };
}

function env(docker: FakeDocker, name: string) {
  return Object.fromEntries(
    (docker.container(name)?.options.Env ?? []).map((entry) => {
      const at = entry.indexOf("=");
      return [entry.slice(0, at), entry.slice(at + 1)];
    }),
  );
}

// The files the broker's container writes before it starts.
function brokerFiles(docker: FakeDocker) {
  const variables = env(docker, "sanctum-mosquitto");
  const decode = (name: string) =>
    Buffer.from(variables[name] ?? "", "base64").toString("utf8");
  return {
    passwords: decode("SANCTUM_MOSQUITTO_PASSWORDS"),
    acl: decode("SANCTUM_MOSQUITTO_ACL"),
    config: decode("SANCTUM_MOSQUITTO_CONFIG"),
  };
}

function checkPassword(passwords: string, username: string, password: string) {
  const line = passwords
    .split("\n")
    .find((each) => each.startsWith(`${username}:`));
  const [, , iterations, salt, hash] = line!.split("$");
  return (
    pbkdf2Sync(
      password,
      Buffer.from(salt!, "base64"),
      Number(iterations),
      64,
      "sha512",
    ).toString("base64") === hash
  );
}

describe("services", () => {
  it("runs nothing until an app needs a service", async () => {
    const { docker, services } = await setup();
    expect([...services.held()]).toEqual([]);
    await services.reconcile();

    expect(docker.containers.size).toBe(0);
    expect(services.list()).toEqual([
      { name: "mosquitto", apps: [], state: "off" },
      { name: "zigbee2mqtt", apps: [], state: "off" },
      { name: "matter-server", apps: [], state: "off" },
      { name: "ollama", apps: [], state: "off" },
      { name: "piper", apps: [], state: "off" },
      { name: "speech-to-phrase", apps: [], state: "off" },
      { name: "parakeet", apps: [], state: "off" },
    ]);
  });

  it("starts the broker, then Zigbee2MQTT, for an app that needs it", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");

    const { service, connection } = await services.need("zigbee2mqtt", app);
    expect(service).toEqual({
      name: "zigbee2mqtt",
      apps: [app],
      state: "starting",
    });
    expect(connection).toEqual({
      mqtt: {
        url: "mqtt://sanctum-mosquitto:1883",
        username: app,
        password: expect.any(String),
        topics: ["zigbee2mqtt/#"],
      },
      baseTopic: "zigbee2mqtt",
    });

    await services.reconcile();

    expect(docker.events).toEqual([
      `pull ${mosquittoImage}`,
      "create sanctum-mosquitto 2.1.2",
      "start sanctum-mosquitto",
      `pull ${zigbee2mqttImage}`,
      "create sanctum-zigbee2mqtt 2.14.2",
      "start sanctum-zigbee2mqtt",
    ]);
    expect(services.list()).toEqual([
      expect.objectContaining({
        name: "mosquitto",
        apps: [],
        state: "running",
      }),
      expect.objectContaining({
        name: "zigbee2mqtt",
        apps: [app],
        state: "running",
        image: zigbee2mqttImage,
        restarts: 0,
      }),
      { name: "matter-server", apps: [], state: "off" },
      { name: "ollama", apps: [], state: "off" },
      { name: "piper", apps: [], state: "off" },
      { name: "speech-to-phrase", apps: [], state: "off" },
      { name: "parakeet", apps: [], state: "off" },
    ]);
    for (const name of ["sanctum-mosquitto", "sanctum-zigbee2mqtt"]) {
      const container = docker.container(name);
      expect(container?.networks[sanctumNetworkName]).toBeDefined();
      expect(container?.options.HostConfig).toMatchObject({
        RestartPolicy: { Name: "unless-stopped" },
      });
      // Nothing outside the host's Docker network reaches a service.
      expect(container?.options.HostConfig?.PortBindings).toBeUndefined();
    }
    expect(docker.volumes.get("sanctum-mosquitto-data")).toEqual({
      "sanctum.managed": "true",
    });
    expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(true);
  });

  it("gives every client its own broker account, limited to its topics", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    const { connection } = await services.need("zigbee2mqtt", app);
    await services.reconcile();

    const { passwords, acl, config } = brokerFiles(docker);
    const bridge = env(docker, "sanctum-zigbee2mqtt");
    expect(bridge).toMatchObject({
      ZIGBEE2MQTT_CONFIG_MQTT_SERVER: "mqtt://sanctum-mosquitto:1883",
      ZIGBEE2MQTT_CONFIG_MQTT_USER: "zigbee2mqtt",
    });
    expect(
      checkPassword(
        passwords,
        "zigbee2mqtt",
        bridge.ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD!,
      ),
    ).toBe(true);
    expect(checkPassword(passwords, app, connection.mqtt!.password)).toBe(true);
    expect(connection.mqtt!.password).not.toBe(
      bridge.ZIGBEE2MQTT_CONFIG_MQTT_PASSWORD,
    );
    // Only hashes reach the broker.
    expect(passwords).not.toContain(connection.mqtt!.password);
    expect(acl).toBe(
      [
        "user sanctum.zigbee",
        "topic readwrite zigbee2mqtt/#",
        "",
        "user zigbee2mqtt",
        "topic readwrite zigbee2mqtt/#",
        "",
      ].join("\n"),
    );
    expect(config).toContain("allow_anonymous false");
  });

  it("hands the coordinator to Zigbee2MQTT with its serial settings", async () => {
    const { dataDir, docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();

    const container = docker.container("sanctum-zigbee2mqtt");
    expect(container?.options.HostConfig?.Devices).toEqual([
      {
        PathOnHost: zbt2,
        PathInContainer: "/dev/zigbee",
        CgroupPermissions: "rwm",
      },
    ]);
    expect(container?.options.HostConfig?.Binds).toEqual([
      "sanctum-zigbee2mqtt-data:/app/data",
    ]);
    expect(env(docker, "sanctum-zigbee2mqtt")).toMatchObject({
      Z2M_ONBOARD_NO_SERVER: "1",
      ZIGBEE2MQTT_CONFIG_SERIAL_PORT: "/dev/zigbee",
      ZIGBEE2MQTT_CONFIG_SERIAL_ADAPTER: "ember",
      ZIGBEE2MQTT_CONFIG_SERIAL_BAUDRATE: "460800",
      ZIGBEE2MQTT_CONFIG_SERIAL_RTSCTS: "true",
      ZIGBEE2MQTT_CONFIG_ADVANCED_LAST_SEEN: "ISO_8601",
      ZIGBEE2MQTT_CONFIG_AVAILABILITY_ENABLED: "true",
      ZIGBEE2MQTT_CONFIG_FRONTEND_ENABLED: "false",
      ZIGBEE2MQTT_CONFIG_ADVANCED_ADAPTER_DELAY: "0",
    });
    // The pick is kept, so a second coordinator changes nothing later.
    const saved = JSON.parse(
      await readFile(join(dataDir, "services.json"), "utf8"),
    );
    expect(saved.zigbeeCoordinator).toEqual({
      path: zbt2,
      adapter: "ember",
      profileId: "nabu-casa-zbt-2",
    });
    await dev.plug(conbee, "ttyACM1");
    docker.events = [];
    await services.reconcile();
    expect(docker.events).toEqual([]);
  });

  it("leaves running services alone, and replaces only what changed", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    const bridge = docker.container("sanctum-zigbee2mqtt")?.id;
    docker.events = [];

    await services.reconcile();
    expect(docker.events).toEqual([]);

    // A second app gets an account of its own: the broker is replaced with
    // the new accounts, the bridge keeps running.
    await services.need("zigbee2mqtt", "sanctum.other");
    await services.reconcile();
    expect(docker.events).toEqual([
      "stop sanctum-mosquitto",
      "remove sanctum-mosquitto",
      "create sanctum-mosquitto 2.1.2",
      "start sanctum-mosquitto",
    ]);
    expect(docker.container("sanctum-zigbee2mqtt")?.id).toBe(bridge);
    expect(brokerFiles(docker).passwords).toContain("sanctum.other:");
    // The image is still in use, so it stays.
    expect(docker.imageOf("sanctum-mosquitto")).toBeDefined();
  });

  it("keeps services as they are across a manager restart", async () => {
    const { docker, dev, services, start } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    const first = await services.need("zigbee2mqtt", app);
    await services.reconcile();
    docker.events = [];

    const restarted = await start();
    await restarted.reconcile();

    expect(docker.events).toEqual([]);
    expect(restarted.status("zigbee2mqtt")).toMatchObject({ state: "running" });
    const again = await restarted.need("zigbee2mqtt", app);
    expect(again.connection).toEqual(first.connection);
  });

  it("starts the containers a reboot or a person stopped", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    for (const container of docker.containers.values()) {
      container.running = false;
    }
    docker.events = [];

    await services.reconcile();

    expect(docker.events).toEqual([
      "start sanctum-mosquitto",
      "start sanctum-zigbee2mqtt",
    ]);
  });

  it("waits for a coordinator, then uses the one plugged in", async () => {
    const { docker, dev, services } = await setup();
    await services.need("zigbee2mqtt", app);
    await services.reconcile();

    expect(services.status("mosquitto")).toMatchObject({ state: "running" });
    // The home has never had one: it waits, and nothing is wrong.
    expect(services.status("zigbee2mqtt")).toMatchObject({
      state: "waiting",
      problem: "No Zigbee coordinator is plugged in",
      neverSetUp: true,
    });
    expect(docker.container("sanctum-zigbee2mqtt")).toBeUndefined();

    await dev.plug(zbt2, "ttyACM0");
    await services.reconcile();
    expect(services.status("zigbee2mqtt")).toMatchObject({ state: "running" });
    expect(services.status("zigbee2mqtt")).not.toHaveProperty("neverSetUp");
  });

  it("stops Zigbee2MQTT while its coordinator is unplugged", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    const bridge = docker.container("sanctum-zigbee2mqtt");

    await dev.unplug(zbt2, "ttyACM0");
    await services.reconcile();
    expect(bridge?.running).toBe(false);
    expect(services.status("zigbee2mqtt")).toMatchObject({
      state: "waiting",
      problem: `The Zigbee coordinator ${zbt2} is not plugged in`,
    });
    // The one it used is gone, which is something to put right.
    expect(services.status("zigbee2mqtt")).not.toHaveProperty("neverSetUp");

    // It may come back as another tty; the by-id path stays the same.
    await dev.plug(zbt2, "ttyACM1");
    await services.reconcile();
    expect(docker.container("sanctum-zigbee2mqtt")).toBe(bridge);
    expect(bridge?.running).toBe(true);
  });

  it("asks which coordinator when several are plugged in, and uses the chosen one", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await dev.plug(conbee, "ttyACM1");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    expect(services.status("zigbee2mqtt")).toMatchObject({
      state: "waiting",
      problem: expect.stringMatching(/Several .* choose one/),
    });

    await expect(
      services.chooseZigbeeCoordinator("/dev/ttyUSB9"),
    ).rejects.toThrow(ServiceRequestError);
    const { chosen } = await services.chooseZigbeeCoordinator(conbee);
    expect(chosen).toEqual({ path: conbee, adapter: "deconz" });
    await services.reconcile();

    expect(env(docker, "sanctum-zigbee2mqtt")).toMatchObject({
      ZIGBEE2MQTT_CONFIG_SERIAL_ADAPTER: "deconz",
      ZIGBEE2MQTT_CONFIG_SERIAL_BAUDRATE: "38400",
      ZIGBEE2MQTT_CONFIG_SERIAL_RTSCTS: "false",
      ZIGBEE2MQTT_CONFIG_ADVANCED_ADAPTER_DELAY: "200",
    });
    expect(
      docker.container("sanctum-zigbee2mqtt")?.options.HostConfig?.Devices,
    ).toEqual([expect.objectContaining({ PathOnHost: conbee })]);
  });

  it("saves serial overrides and backs up the stopped bridge before replacing its adapter", async () => {
    const { docker, dev, services, dataDir } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    const current = await services.adapterSettings();
    expect(current.active).toBe(true);
    expect(current.candidates[0]).toMatchObject({
      baudRate: 460800,
      rtscts: true,
    });
    const change = {
      revision: current.revision,
      path: zbt2,
      adapter: "ember" as const,
      baudRate: 115200,
      rtscts: false,
      replace: false,
    };
    const saved = await services.configureAdapter(change);
    const selected = await services.chooseZigbeeCoordinator(zbt2);
    expect(selected.chosen).toMatchObject({
      adapter: "ember",
      baudRate: 115200,
      rtscts: false,
    });
    expect((await services.adapterSettings()).revision).toBe(saved.revision);
    await services.reconcile();
    expect(env(docker, "sanctum-zigbee2mqtt")).toMatchObject({
      ZIGBEE2MQTT_CONFIG_SERIAL_BAUDRATE: "115200",
      ZIGBEE2MQTT_CONFIG_SERIAL_RTSCTS: "false",
    });
    await expect(services.configureAdapter(change)).rejects.toThrow("changed");
    await dev.plug(conbee, "ttyACM1");
    const replacement = {
      revision: saved.revision,
      path: conbee,
      adapter: "deconz" as const,
      replace: true,
    };
    await expect(
      services.configureAdapter({ ...replacement, replace: false }),
    ).rejects.toThrow("Confirm");
    docker.getArchiveError = new Error("No space");
    await expect(services.configureAdapter(replacement)).rejects.toThrow(
      "No space",
    );
    expect((await services.adapterSettings()).chosen?.path).toBe(zbt2);
    docker.getArchiveError = null;
    await services.reconcile();
    docker.events = [];
    expect((await services.configureAdapter(replacement)).chosen?.path).toBe(
      conbee,
    );
    const stopped = docker.events.indexOf("stop sanctum-zigbee2mqtt");
    const read = docker.events.indexOf("read sanctum-zigbee2mqtt-data");
    expect(stopped).toBeGreaterThanOrEqual(0);
    expect(read).toBeGreaterThan(stopped);
    const backups = join(dataDir, "backups");
    const copy = (await readdir(backups)).find((name) =>
      name.startsWith("zigbee2mqtt-"),
    )!;
    expect(await readdir(join(backups, copy))).toContain(
      "sanctum-zigbee2mqtt-data.tar",
    );
    await services.reconcile();
    expect(env(docker, "sanctum-zigbee2mqtt")).toMatchObject({
      ZIGBEE2MQTT_CONFIG_SERIAL_ADAPTER: "deconz",
    });
  });

  it("downloads the saved image to back up a bridge that is turned off", async () => {
    const { docker, dev, services, dataDir, onChange } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    docker.volumeData.set("sanctum-zigbee2mqtt-data", "network data");
    onChange.mockImplementation(() => services.reconcile());
    await services.release("zigbee2mqtt", app);
    await services.reconcile();
    expect(docker.images.size).toBe(0);
    await dev.plug(conbee, "ttyACM1");
    const { revision } = await services.adapterSettings();
    docker.events = [];
    const next = await services.configureAdapter({
      revision,
      path: conbee,
      adapter: "deconz",
      replace: true,
    });
    expect(next.chosen?.path).toBe(conbee);
    const pulled = docker.events.indexOf(`pull ${zigbee2mqttImage}`);
    expect(pulled).toBeGreaterThanOrEqual(0);
    expect(
      docker.events.indexOf("read sanctum-zigbee2mqtt-data"),
    ).toBeGreaterThan(pulled);
    const backups = join(dataDir, "backups");
    const [copy] = await readdir(backups);
    expect(
      await readFile(
        join(backups, copy!, "sanctum-zigbee2mqtt-data.tar"),
        "utf8",
      ),
    ).toBe("network data");
  });

  it("refuses a USB adapter removed after the scan", async () => {
    const { dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    const { revision } = await services.adapterSettings();
    await dev.unplug(zbt2, "ttyACM0");
    await expect(
      services.configureAdapter({
        revision,
        path: zbt2,
        adapter: "ember",
        replace: false,
      }),
    ).rejects.toThrow("unplugged");
    expect((await services.adapterSettings()).chosen).toBeNull();
  });

  it("serializes a manual choice with an automatic pick waiting to save", async () => {
    const { docker, dev, services, store } = await setup();
    await services.need("zigbee2mqtt", app);
    // The broker's first start has its own save, which the spy below must
    // not catch.
    await services.reconcile();
    await dev.plug(zbt2, "ttyACM0");
    const update = store.update.bind(store);
    let manual: Promise<unknown> | undefined;
    vi.spyOn(store, "update").mockImplementationOnce(async (change) => {
      // The scan saw only the ZBT-2. Before its automatic pick is saved,
      // a person plugs in and selects the ConBee. Its turn follows the pick.
      await dev.plug(conbee, "ttyACM1");
      manual = services.chooseZigbeeCoordinator(conbee);
      return update(change);
    });

    await services.reconcile();
    await manual;

    expect(store.current().zigbeeCoordinator?.path).toBe(conbee);
    // The next reconcile uses the person's choice.
    await services.reconcile();
    expect(
      docker.container("sanctum-zigbee2mqtt")?.options.HostConfig?.Devices,
    ).toEqual([expect.objectContaining({ PathOnHost: conbee })]);
  });

  it("erases a service's data once no app needs it, and not before", async () => {
    const { dataDir, docker, dev, services, onChange } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    const backups = join(dataDir, "backups");
    await mkdir(join(backups, "zigbee2mqtt-20261101T000000-2.14.1"), {
      recursive: true,
    });

    await expect(services.eraseData("zigbee2mqtt")).rejects.toThrow(
      ServiceBusyError,
    );
    expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(true);

    onChange.mockImplementation(() => services.reconcile());
    await services.release("zigbee2mqtt", app);
    await services.reconcile();
    await services.eraseData("zigbee2mqtt");
    await services.eraseData("zigbee2mqtt");

    expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(false);
    expect(await readdir(backups)).toEqual([]);
    // The broker's is no app's to erase.
    await expect(services.eraseData("mosquitto")).rejects.toThrow(
      UnknownServiceError,
    );
  });

  it.each(["checking", "kept-back"] as const)(
    "forgets a %s image change and its volumes when erasing data",
    async (status) => {
      const { docker, dataDir, dev, services, store, start } = await setup();
      await dev.plug(zbt2, "ttyACM0");
      const backup = join(dataDir, "backups", "zigbee2mqtt-old");
      await mkdir(backup, { recursive: true });
      const oldVolume = "sanctum-zigbee2mqtt-kept-data";
      await ensureVolume(docker, oldVolume);
      await ensureVolume(docker, "sanctum-zigbee2mqtt-data");
      await store.update((draft) => {
        draft.images = { zigbee2mqtt: "zigbee2mqtt:old" };
        draft.imageChanges = {
          zigbee2mqtt: {
            from: status === "checking" ? zigbee2mqttImage : "zigbee2mqtt:old",
            to: status === "checking" ? "zigbee2mqtt:new" : zigbee2mqttImage,
            status,
            startedAt: "2026-01-01T00:00:00Z",
            backup,
            volumes: [{ name: oldVolume, target: "/app/data" }],
          },
        };
      });

      await services.eraseData("zigbee2mqtt");

      expect(docker.volumes.has(oldVolume)).toBe(false);
      expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(false);
      expect(store.current().images?.zigbee2mqtt).toBeUndefined();
      expect(store.current().imageChanges?.zigbee2mqtt).toBeUndefined();
      expect(await readdir(join(dataDir, "backups"))).toEqual([]);
      const restarted = await start();
      await restarted.need("zigbee2mqtt", app);
      await restarted.reconcile();
      expect(restarted.status("zigbee2mqtt")).toMatchObject({
        state: "running",
        image: zigbee2mqttImage,
      });
    },
  );

  it("removes a copy container a crash left before erasing", async () => {
    const { docker, dev, services, onChange } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    // A container can outlive the manager, holding the volume.
    docker.run({
      name: "sanctum-zigbee2mqtt-copy",
      Image: docker.container("sanctum-zigbee2mqtt")!.options.Image,
      Labels: {
        "sanctum.managed": "true",
        "sanctum.role": "zigbee2mqtt-copy",
      },
      HostConfig: { Binds: ["sanctum-zigbee2mqtt-data:/app/data"] },
    });
    onChange.mockImplementation(() => services.reconcile());
    await services.release("zigbee2mqtt", app);
    await services.reconcile();

    await services.eraseData("zigbee2mqtt");

    expect(docker.container("sanctum-zigbee2mqtt-copy")).toBeUndefined();
    expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(false);
  });

  it("does not confirm erasure when its backups cannot be read", async () => {
    const { dataDir, services } = await setup();
    await writeFile(join(dataDir, "backups"), "not a directory");

    await expect(services.eraseData("zigbee2mqtt")).rejects.toMatchObject({
      code: "ENOTDIR",
    });
  });

  it("doesn't erase a service an app asked for just before", async () => {
    const { docker, dev, services, onChange } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    onChange.mockImplementation(() => services.reconcile());
    await services.release("zigbee2mqtt", app);
    await services.reconcile();

    const needing = services.need("zigbee2mqtt", app);
    const erasing = services.eraseData("zigbee2mqtt");

    await needing;
    await expect(erasing).rejects.toThrow(ServiceBusyError);
    expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(true);
  });

  it("removes services no app needs, and keeps their data", async () => {
    const { dataDir, docker, dev, services, onChange, start } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    await services.need("zigbee2mqtt", app);
    await services.reconcile();
    docker.events = [];

    onChange.mockImplementation(async () => {
      expect([...services.wanted()]).toEqual([]);
      expect(new Set(services.held())).toEqual(
        new Set(["mosquitto", "zigbee2mqtt"]),
      );
      const restarted = await start();
      expect(new Set(restarted.held())).toEqual(
        new Set(["mosquitto", "zigbee2mqtt"]),
      );
      return services.reconcile();
    });
    await services.release("zigbee2mqtt", app);
    await services.reconcile();

    expect([...services.held()]).toEqual([]);
    expect(docker.events).toEqual([
      "stop sanctum-zigbee2mqtt",
      "remove sanctum-zigbee2mqtt",
      "stop sanctum-mosquitto",
      "remove sanctum-mosquitto",
    ]);
    expect(docker.images.size).toBe(0);
    expect(docker.volumes.has("sanctum-zigbee2mqtt-data")).toBe(true);
    expect(services.list().every((service) => service.state === "off")).toBe(
      true,
    );
    const saved = JSON.parse(
      await readFile(join(dataDir, "services.json"), "utf8"),
    );
    expect(saved).toMatchObject({ apps: {}, mqttAccounts: {} });
    // It holds the broker passwords.
    expect((await stat(join(dataDir, "services.json"))).mode & 0o777).toBe(
      0o600,
    );
  });

  it("replaces a service the manager brings a new image for", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    const old = "eclipse-mosquitto:2.0.22";
    docker.load(old, { title: "mosquitto", version: "2.0.22" });
    docker.run({
      name: "sanctum-mosquitto",
      Image: old,
      Labels: {
        "sanctum.managed": "true",
        "sanctum.role": "mosquitto",
        "sanctum.definition": "from-an-older-manager",
      },
    });

    await services.need("zigbee2mqtt", app);
    await services.reconcile();

    expect(docker.imageOf("sanctum-mosquitto")?.tags.has(mosquittoImage)).toBe(
      true,
    );
    // service-image-change.test.ts follows the change from here.
    expect(
      [...docker.images.values()].some((image) => image.tags.has(old)),
    ).toBe(true);
  });

  it("refuses a container with a service's name that it did not make", async () => {
    const { docker, dev, services } = await setup();
    await dev.plug(zbt2, "ttyACM0");
    docker.load("eclipse-mosquitto:latest", { title: "mine", version: "1" });
    const mine = docker.run({
      name: "sanctum-mosquitto",
      Image: "eclipse-mosquitto:latest",
    });

    await services.need("zigbee2mqtt", app);
    await services.reconcile();

    expect(services.status("mosquitto")).toMatchObject({
      state: "failed",
      problem: "Refusing to manage unlabelled sanctum-mosquitto",
    });
    expect(docker.container("sanctum-mosquitto")).toBe(mine);
    // The bridge still starts; it reconnects once there is a broker.
    expect(services.status("zigbee2mqtt")).toMatchObject({ state: "running" });
  });

  it("only lets apps ask for services meant for them", async () => {
    const { services } = await setup();

    await expect(services.need("mosquitto", app)).rejects.toThrow(
      UnknownServiceError,
    );
    await expect(services.need("postgres", app)).rejects.toThrow(
      UnknownServiceError,
    );
    await expect(services.need("zigbee2mqtt", "zigbee")).rejects.toThrow(
      ServiceRequestError,
    );
  });
});
