import {
  ActionError,
  type AppContext,
  type DriverCommand,
  type DriverDevice,
  type DriverMove,
  type DriverRemoval,
  type DriverStaysOn,
  type LightCommand,
  type MotionCommand,
  type SwitchCommand,
} from "@meetsanctum/app-sdk";

import { createBroker } from "./broker.js";
import { createDeviceList } from "./device-list.js";
import type { ZigbeeDeviceEntry } from "./devices.js";
import { createFirstList } from "./first-list.js";
import { createFirmwareUpdates } from "./firmware-updates.js";
import { createJoining } from "./joining.js";
import { createMotionTiming } from "./motion-timing.js";
import { motionPayload, type MotionMapping } from "./motion.js";
import { createPowerOn } from "./power-on.js";
import { createPowerPolls } from "./power-polls.js";
import { createHolds } from "./presses.js";
import { createDeviceReporter } from "./reports.js";
import { commandPayload, movePayload } from "./states.js";
import type { ZigbeeMessage } from "./types.js";
import {
  availabilityValue,
  isRecord,
  messageOf,
  numericValue,
  parseJson,
  stringValue,
} from "./values.js";

// The driver's side of Zigbee2MQTT, over its connection to the broker
// (broker.ts), from the app's start until its stop. It keeps the Drivers
// contract: the devices Zigbee2MQTT lists are registered with the core
// (device-list.ts), what they say is reported, and the core's commands are
// published on <device>/set for the device's report to confirm, as are its
// moves of a light's brightness while a remote is held, or for how long an
// Aqara motion sensor waits, as Zigbee2MQTT's device option
// (motion-timing.ts). While the core lets devices join, the driver says how
// each one that joins is getting on, and it asks Zigbee2MQTT to remove a
// device when the core removes it. It follows each device's firmware as
// Zigbee2MQTT publishes it with the device's state, and checks for, starts
// and stops updates over the air and asks a device how it is when someone
// asks.

export type BridgeOptions = {
  /** How long Zigbee2MQTT has to answer a request, in ms. */
  answerMs?: number;
  /** How long it has to remove a device, which waits for the device, in ms. */
  removeMs?: number;
  /** How long a command waits for a lost broker connection to come back, in ms. */
  reconnectWaitMs?: number;
  /** How long Zigbee2MQTT has to answer a firmware check, which waits for the device, in ms. */
  checkMs?: number;
  /** How long an update over the air may take before the driver gives up on it, in ms. */
  updateMs?: number;
  /** How often the driver tells the core of an update's progress at most, in ms. */
  progressEveryMs?: number;
  /** How often it tells the core an update is still under way, in ms. */
  heartbeatMs?: number;
  /** How long its start waits for Zigbee2MQTT's device list, in ms. */
  listWithinMs?: number;
  /** How long a plug that is on may say nothing before it is asked what it draws, in ms. */
  powerPollMs?: number;
};

export type BridgeStatus = {
  broker: "connecting" | "connected" | "disconnected";
  bridge: "online" | "offline" | "unknown";
  firmware: string | null;
  /** Until when new devices may join, while they may. */
  joinUntil: string | null;
};

export function createBridge(ctx: AppContext, options: BridgeOptions = {}) {
  // Removing a device that does not answer takes Zigbee2MQTT a while to
  // give up on; the core waits 30 seconds for the driver.
  const removeMs = options.removeMs ?? 25_000;
  // A check waits for the device to ask for its image; the core waits 30
  // seconds for the driver. An update answers only once it has ended,
  // which takes an hour or more.
  const checkMs = options.checkMs ?? 25_000;
  const updateMs = options.updateMs ?? 4 * 60 * 60_000;
  const status: Omit<BridgeStatus, "broker"> = {
    bridge: "unknown",
    firmware: null,
    joinUntil: null,
  };
  const firstList = createFirstList(options.listWithinMs ?? 20_000);
  const broker = createBroker(ctx, {
    reconnectWaitMs: options.reconnectWaitMs,
    answerMs: options.answerMs,
    deviceTopics: () => list.topics(),
    connected() {
      firstList.connected();
      list.refreshAll();
    },
    disconnected: () => firstList.disconnected(),
    arrived: (message) => firstList.receive(message, broker.base()),
    handle,
  });
  const { topic, publish, request } = broker;
  const joining = createJoining((key, stage, description) =>
    ctx.devices.joining({ key, stage, description }),
  );
  const list = createDeviceList({
    ctx,
    broker,
    firstList,
    joining,
    intervals: () => timing.intervals,
    forgetState(key) {
      wentOffline.delete(key);
      polls.forget(key);
      firmware.forget(key);
      timing.forget(key);
      powerOn.forget(key);
    },
    read,
  });
  // Each remote's holds, said once until its release.
  const holds = createHolds();
  const firmware = createFirmwareUpdates({
    ctx,
    devices: list.devices,
    send: broker.send,
    isOnline: () => status.bridge === "online" && broker.isConnected(),
    isClosed: broker.isClosed,
    checkMs,
    updateMs,
    progressEveryMs: options.progressEveryMs,
    heartbeatMs: options.heartbeatMs,
  });
  const timing = createMotionTiming({
    ctx,
    device: list.get,
    request,
    registerAgain: list.registerAgain,
  });
  const polls = createPowerPolls({
    device: list.get,
    get: (device, payload) =>
      publish(topic(device.friendlyName, "get"), payload),
    log: ctx.log,
    everyMs: options.powerPollMs,
  });
  const powerOn = createPowerOn({
    ctx,
    device: list.get,
    // Until the first list, every device may still be on the network.
    isOnNetwork: (key) => !list.hasList() || list.isListed(key),
    get: (device, payload) =>
      publish(topic(device.friendlyName, "get"), payload),
    set: (device, payload) =>
      publish(topic(device.friendlyName, "set"), payload),
    answerMs: options.answerMs,
  });
  const reportState = createDeviceReporter({
    ctx,
    timing,
    holds,
    firmware,
    polls,
    powerOn,
  });

  // Asks a device that is awake what it shows now, so the core learns it
  // without waiting for the device to change. Battery-powered devices
  // sleep and would not answer. Resolves once asked.
  async function ask(device: ZigbeeDeviceEntry) {
    const properties = device.capabilities.flatMap((each) => each.readable);
    if (device.battery || properties.length === 0) {
      return false;
    }
    await publish(
      topic(device.friendlyName, "get"),
      Object.fromEntries(properties.map((property) => [property, ""])),
    );
    return true;
  }

  function read(device: ZigbeeDeviceEntry) {
    ask(device).catch((error: unknown) => {
      ctx.log(`could not read ${device.friendlyName} (${messageOf(error)})`);
    });
  }

  // Changes a motion sensor's settings: Zigbee2MQTT's option first, which
  // it may refuse, then the sensor's own on <device>/set, which its report
  // confirms.
  async function setMotion(
    device: ZigbeeDeviceEntry,
    capability: MotionMapping,
    command: MotionCommand,
  ) {
    const { set, option } = motionPayload(capability, command);
    if (option !== null) {
      await timing.set(device, option);
    }
    if (Object.keys(set).length > 0) {
      await publish(topic(device.friendlyName, "set"), set);
    }
  }

  // Devices said to be offline since the app started.
  const wentOffline = new Set<string>();

  async function reportAvailability(
    device: ZigbeeDeviceEntry,
    payload: Buffer,
  ) {
    const availability = availabilityValue(payload);
    if (availability === "offline") {
      wentOffline.add(device.key);
      polls.forget(device.key);
    } else if (availability === "online" && wentOffline.delete(device.key)) {
      // Back online, it is read: what it shows may have changed while it
      // was away, and a plug that says nothing until asked is asked what it
      // draws again only once it says it is on.
      read(device);
    }
    // A battery-powered device that has not been heard from is likely
    // asleep rather than gone.
    await ctx.devices.report({
      key: device.key,
      availability:
        availability === "offline" && device.battery ? "unknown" : availability,
    });
  }

  async function noteEvent(payload: Buffer) {
    const event = parseJson(payload);
    if (!isRecord(event) || !isRecord(event.data)) {
      return;
    }
    await joining.event(event.type, event.data);
    const name =
      stringValue(event.data.friendly_name) ??
      stringValue(event.data.ieee_address) ??
      "a device";
    if (event.type === "device_joined") {
      ctx.log(`${name} joined the network`);
    } else if (event.type === "device_leave") {
      ctx.log(`${name} left the network`);
    } else if (event.type === "device_interview") {
      ctx.log(
        `${name}: interview ${stringValue(event.data.status) ?? "update"}`,
      );
    }
  }

  async function noteInfo(payload: Buffer) {
    const info = parseJson(payload);
    if (!isRecord(info)) {
      return;
    }
    const meta = isRecord(info.coordinator) ? info.coordinator.meta : null;
    const revision = isRecord(meta) ? meta.revision : null;
    status.firmware =
      typeof revision === "number" || typeof revision === "string"
        ? String(revision).trim().slice(0, 128) || null
        : null;
    const end = numericValue(info.permit_join_end);
    status.joinUntil =
      info.permit_join === true && end !== null
        ? new Date(end < 1e12 ? end * 1000 : end).toISOString()
        : null;
    await timing.configured(info.config);
  }

  async function handle({ topic: name, payload, retained }: ZigbeeMessage) {
    const bridge = topic("bridge", "");
    if (name.startsWith(bridge)) {
      const subject = name.slice(bridge.length);
      if (subject === "devices") {
        await list.sync(parseJson(payload));
      } else if (subject === "state") {
        const state = availabilityValue(payload);
        if (state !== status.bridge) {
          ctx.log(`Zigbee2MQTT is ${state}`);
          if (state === "online") {
            // The retained list may arrive while Zigbee2MQTT is stopped,
            // with nobody to answer the reads it led to.
            list.devices.forEach(read);
          }
        }
        status.bridge = state;
      } else if (subject === "info") {
        await noteInfo(payload);
      } else if (subject === "event") {
        await noteEvent(payload);
      }
      return;
    }
    const rest = name.slice(broker.base().length + 1);
    const suffix = "/availability";
    if (rest.endsWith(suffix)) {
      const device = list.byName(rest.slice(0, -suffix.length));
      if (device) {
        await reportAvailability(device, payload);
      }
      return;
    }
    // A device's retained state is older than anything the core may have
    // heard since; Zigbee2MQTT keeps none unless someone configured it to.
    const device = list.byName(rest);
    if (device && !retained) {
      await reportState(device, payload);
    }
  }

  // Forgets a device Zigbee2MQTT no longer has, its holds with it.
  function forget(key: string) {
    list.forget(key);
    holds.forget(key);
  }

  return {
    /**
     * Gets the broker account from the core, then connects and keeps
     * reconnecting until close. Resolves once it has started connecting.
     */
    open: () => broker.open(),

    /** Once its first device list is registered and said to the core. */
    listed: () => firstList.wait(),

    /** After the core restarted: its latest list, which are here and their states. */
    async resume() {
      await broker.inOrder(async () => {
        list.refreshAll();
        if (list.hasList()) {
          const unsaid = await list.resync();
          if (unsaid !== undefined) {
            throw new Error(`could not say which devices are here (${unsaid})`);
          }
        }
      });
    },

    /**
     * Moves a light's brightness up or down at a rate, or stops it, with
     * Zigbee2MQTT's brightness_move; once stopped, Zigbee2MQTT reads the
     * light back and publishes where it got to.
     */
    async move(move: DriverMove) {
      const device = list.get(move.key);
      const capability = device?.capabilities.find(
        (each) => each.id === move.capability && each.kind === "light",
      );
      if (!device || capability?.kind !== "light") {
        throw new ActionError(
          "not_found",
          `No Zigbee device ${move.key} with a light ${move.capability}`,
        );
      }
      const payload = movePayload(capability, move.move);
      if (!payload) {
        throw new ActionError(
          "conflict",
          `${device.friendlyName} cannot dim, so it cannot move`,
        );
      }
      await publish(topic(device.friendlyName, "set"), payload);
    },

    /** Carries out a command the core hands the driver; the device's report confirms it. */
    async command(command: DriverCommand) {
      const device = list.get(command.key);
      const capability = device?.capabilities.find(
        (each) => each.id === command.capability && each.kind === command.kind,
      );
      // A button, a sensor, a contact sensor and what a plug draws take no
      // commands, and the core sends them none.
      if (
        !device ||
        !capability ||
        capability.kind === "button" ||
        capability.kind === "sensor" ||
        capability.kind === "contact" ||
        capability.kind === "power"
      ) {
        throw new ActionError(
          "not_found",
          `No Zigbee device ${command.key} with a ${command.kind} ${command.capability}`,
        );
      }
      // The capability is of the command's kind (above).
      if (capability.kind === "motion") {
        await setMotion(device, capability, command.command as MotionCommand);
        return;
      }
      await publish(
        topic(device.friendlyName, "set"),
        commandPayload(
          capability,
          command.command as LightCommand | SwitchCommand,
        ),
      );
    },

    /**
     * Lets new devices join for `seconds`, or no longer with 0, once
     * Zigbee2MQTT says so. A device that joins is registered once its
     * interview succeeds.
     */
    async permitJoin(seconds: number) {
      await request("permit_join", { time: seconds });
      status.joinUntil =
        seconds > 0
          ? new Date(Date.now() + seconds * 1000).toISOString()
          : null;
      return { until: status.joinUntil };
    },

    /**
     * Has Zigbee2MQTT remove a device from the network, by its IEEE
     * address, which outlives renames. By force it drops the device from
     * its database even if the device does not answer. A device that is
     * not in its list, or that it says does not exist, as when the list
     * has yet to arrive, has gone already.
     */
    async remove({ key, force }: Pick<DriverRemoval, "key" | "force">) {
      if (list.hasList() && !list.isListed(key)) {
        forget(key);
        return;
      }
      try {
        await request("device/remove", { id: key, force }, removeMs);
      } catch (error) {
        if (!/does not exist/i.test(messageOf(error))) {
          throw error;
        }
      }
      forget(key);
      ctx.log(`removed ${key}${force ? " by force" : ""}`);
    },

    /** Has the devices that stay on start on after a power cut (power-on.ts). */
    staysOn: (staysOn: DriverStaysOn) => powerOn.staysOn(staysOn),

    /** Checks for, starts and stops updates over the air (firmware-updates.ts). */
    checkFirmware: (device: DriverDevice) => firmware.check(device),
    updateFirmware: (device: DriverDevice) => firmware.update(device),
    stopFirmware: (device: DriverDevice) => firmware.stop(device),

    /** Asks a device how it is now; its state answers (Check connection). */
    async probe({ key }: DriverDevice) {
      const device = list.get(key);
      if (!device) {
        throw new ActionError("not_found", `No Zigbee device ${key}`);
      }
      if (!(await ask(device))) {
        throw new ActionError(
          "conflict",
          `${device.friendlyName} sleeps or has nothing to read`,
        );
      }
    },

    /** Has a device show itself, as a light blinks (Blink). */
    async identify({ key }: DriverDevice) {
      const device = list.get(key);
      if (!device) {
        throw new ActionError("not_found", `No Zigbee device ${key}`);
      }
      if (!device.identify) {
        throw new ActionError(
          "conflict",
          `${device.friendlyName} cannot show itself`,
        );
      }
      await publish(topic(device.friendlyName, "set"), device.identify);
    },

    status(): BridgeStatus {
      const { joinUntil } = status;
      return {
        broker: broker.state(),
        ...status,
        joinUntil:
          joinUntil && Date.parse(joinUntil) > Date.now() ? joinUntil : null,
      };
    },

    async close() {
      broker.stop();
      firstList.close();
      firmware.close();
      polls.close();
      await broker.close();
    },
  };
}

export type Bridge = ReturnType<typeof createBridge>;
