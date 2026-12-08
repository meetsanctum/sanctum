import { z } from "zod";
import {
  ActionError,
  defineAction,
  defineApp,
  deviceTypeOf,
  mediaCommand,
  type Actor,
  type DeclaredType,
  type AppContext,
  type BlobType,
  type DeviceJoining,
  type DriverAdd,
  type DriverAddResult,
  type DriverCommand,
  type DriverDevice,
  type DriverMove,
  type DriverRemoval,
  type DriverRepair,
  type DriverRepairResult,
  type FoundReport,
  type LightFeatures,
  type ThermostatFeatures,
} from "@meetsanctum/app-sdk";

import { capabilities, capabilityIds } from "./capabilities.js";

// A driver app for the tests, loaded from its package like a catalog app. It
// brings lamps, plugs, remotes, climate sensors, motion sensors (motion,
// light level and temperature, with their settings), contact sensors and
// media players, microphones, thermostats and plugs that measure what they
// draw from a pretend radio, the
// way the Zigbee app brings them from Zigbee2MQTT: it registers them when it
// starts and says those are all it has, carries out the commands the core hands
// it, and reports what the devices say back, remotes' presses and releases, and
// sensors' readings and battery. A lamp's brightness moves by itself while a
// remote is held, until the core stops it, and then says where it got to. While
// the core lets devices join, gadgets join it and say how they are getting on,
// and it takes gadgets off the air when the core removes them. Lamps' firmware
// can be updated and every gadget but a remote and a sensor can be asked how it
// is. It lists lamps it heard nearby as found, and adds one when asked, with
// the key on its label where it has one. Tests play the radio's side through
// the `radio` export.

type Gadget = {
  // A purifier does nothing the core has a capability for.
  kind:
    | "light"
    | "switch"
    | "button"
    | "sensor"
    | "motion"
    | "contact"
    | "media"
    | "audio"
    | "thermostat"
    | "power"
    | "purifier";
  name: string;
  // What the driver says it is, if it says.
  type?: string;
  lightFeatures?: LightFeatures;
  // A thermostat's, where it isn't the heater its kind is.
  thermostatFeatures?: ThermostatFeatures;
  state: Record<string, unknown>;
  // Whether it still answers; an unplugged one takes nothing.
  answers: boolean;
};

// What the driver says a gadget is: a switch whose name or model says it is
// a plug is one, a purifier is nothing Sanctum uses, and the rest are what
// their kind is.
const plugWords = /\b(plugs?|outlets?|sockets?)\b/i;
function typeOf(gadget: Gadget): DeclaredType {
  if (gadget.kind === "purifier") return "unknown";
  if (gadget.kind === "power") return "plug";
  if (gadget.kind === "switch") {
    return plugWords.test(`${gadget.name} ${models.switch}`)
      ? "plug"
      : "switch";
  }
  return deviceTypeOf([gadget.kind]);
}

const models = {
  light: "Lamp",
  switch: "Plug",
  button: "Remote",
  sensor: "Climate sensor",
  motion: "Motion sensor",
  contact: "Contact sensor",
  media: "Media box",
  audio: "Microphone",
  thermostat: "Thermostat",
  power: "Energy plug",
  purifier: "Air purifier",
};
// A climate sensor's two readings and its battery, as it first says them.
const climate = { temperature: 21.5, humidity: 48, battery: 87 };
// A motion sensor's first report: no motion, its settings, its light level,
// its temperature and its battery.
const motion = {
  motion: false,
  sensitivity: "medium",
  clearAfter: 60,
  indicator: true,
  illuminance: 320,
  temperature: 21,
  battery: 90,
};

class Radio {
  readonly gadgets = new Map<string, Gadget>();
  // Every command that reached the radio, with the actor behind it.
  readonly received: { command: DriverCommand; actor: Actor }[] = [];
  // Whether gadgets report back after a command; off, a command is never
  // confirmed.
  confirms = true;
  started = 0;
  stopped = 0;
  onStop?: (ctx: AppContext) => Promise<void>;
  // Until when gadgets may join, and every time the core opened or closed
  // the radio for them, with the actor behind it.
  openUntil: Date | null = null;
  readonly pairing: { seconds: number; actor: Actor }[] = [];
  // How long the radio actually lets gadgets join, if not as asked, and
  // its clock, which a test sets to the core's.
  windowMs: number | undefined;
  clock = () => new Date();
  // Whether it refuses to let gadgets join, as a radio without its stick.
  refusesToOpen = false;
  // Every removal the core asked for, with the actor behind it.
  readonly removals: { removal: DriverRemoval; actor: Actor }[] = [];
  // The lamps a firmware update is out for, and every firmware call and
  // probe the core made, with the actor behind it.
  readonly updates = new Set<string>();
  readonly firmwareCalls: { hook: string; key: string; actor: Actor }[] = [];
  readonly probes: { key: string; actor: Actor }[] = [];
  // Every gadget the core had show itself, with the actor behind it.
  readonly identifies: { key: string; actor: Actor }[] = [];
  // Whether asking a gadget never comes back, as a radio that hangs.
  probeHangs = false;
  // Each lamp's key, as on its label, once it changed; every repair the core
  // asked for with the actor behind it; and what repairing and removing
  // did, in order.
  readonly keys = new Map<string, string>();
  readonly repairs: { repair: DriverRepair; actor: Actor }[] = [];
  readonly turns: string[] = [];
  // How long a repair takes, and whether it refuses in words it doesn't
  // declare, as a careless driver would.
  repairMs = 0;
  repairRefusesOddly = false;
  // The lamps it last said it found, every add the core asked for with the
  // actor behind it, how long one takes, and whether it answers without
  // registering the lamp, as a careless driver would.
  found: FoundReport[] = [];
  readonly adds: { add: DriverAdd; actor: Actor }[] = [];
  addMs = 0;
  addForgets = false;
  // The refusal it gives adding a lamp at all, whatever it asked, by key:
  // tooLate, which it declares, or one it doesn't, as a careless driver.
  readonly refusesAdding = new Map<string, string>();
  // How long a stopped lamp takes to say where it got to; Zigbee2MQTT reads
  // one back half a second after its stop.
  stopReportMs = 0;
  // Every move the core asked of a lamp, with the actor behind it, and the
  // lamps moving now: which way, how fast and since when.
  readonly moves: { move: DriverMove; actor: Actor }[] = [];
  // Commands and moves in the order they reached the radio, such as
  // "lamp-1 up" or "lamp-1 command".
  readonly heard: string[] = [];
  readonly moving = new Map<
    string,
    { up: boolean; percentPerSecond: number; from: number; at: number }
  >();
  // The driver's own context, from start until stop.
  private ctx?: AppContext;

  // Puts a gadget in range, as pairing would.
  async add(
    key: string,
    kind: Gadget["kind"],
    name = key,
    type?: string,
    lightFeatures?: LightFeatures,
  ) {
    this.gadgets.set(key, {
      kind,
      name,
      type,
      lightFeatures,
      state:
        kind === "light"
          ? {
              on: false,
              ...((lightFeatures?.brightness ?? true) && { brightness: 100 }),
              ...((!lightFeatures || lightFeatures.colorTemperature) && {
                colorMode: "temperature",
                colorTemperature: 370,
              }),
            }
          : kind === "sensor"
            ? { ...climate }
            : kind === "motion"
              ? { ...motion }
              : kind === "contact"
                ? { open: false, battery: 95 }
                : kind === "media"
                  ? { on: true, activity: "idle", volume: 30, muted: false }
                  : kind === "audio"
                    ? { muted: false }
                    : kind === "thermostat"
                      ? {
                          mode: "heat",
                          temperature: 19.5,
                          heatTarget: 20,
                          coolTarget: null,
                          action: "heating",
                        }
                      : kind === "power"
                        ? { on: false, power: 0, energy: 12.5 }
                        : { on: false },
      answers: true,
    });
    if (this.ctx) {
      await this.bring(key);
    }
    return key;
  }

  // Puts a heat pump in range: a thermostat that also cools and keeps a
  // range, cooling from 16° to 30°, its targets at least 2° apart.
  async addHeatPump(key: string, name = key) {
    const thermostatFeatures: ThermostatFeatures = {
      modes: ["off", "heat", "cool", "auto"],
      heat: { min: 5, max: 30, step: 0.5 },
      cool: { min: 16, max: 30, step: 0.5 },
      gap: 2,
    };
    this.gadgets.set(key, {
      kind: "thermostat",
      name,
      thermostatFeatures,
      state: {
        mode: "heat",
        temperature: 19.5,
        heatTarget: 20,
        coolTarget: 24,
        action: "heating",
      },
      answers: true,
    });
    if (this.ctx) {
      await this.bring(key);
    }
    return key;
  }

  async open(seconds: number, actor: Actor) {
    this.pairing.push({ seconds, actor });
    if (this.refusesToOpen) {
      throw new Error("the radio is not ready");
    }
    this.openUntil = new Date(
      this.clock().getTime() + (this.windowMs ?? seconds * 1000),
    );
    return { until: this.openUntil.toISOString() };
  }

  close(actor: Actor) {
    this.pairing.push({ seconds: 0, actor });
    this.openUntil = null;
  }

  // A gadget joins and says how it is getting on: once it is ready, the
  // driver brings it in. One the core cannot use stops there, and so does
  // one that fails.
  async join(
    key: string,
    kind: Gadget["kind"] | "doorbell",
    name = key,
    ends: "ready" | "failed" = "ready",
  ) {
    const ctx = this.ctx!;
    await ctx.devices.joining({ key, stage: "joined" });
    await ctx.devices.joining({ key, stage: "interviewing" });
    if (ends === "failed") {
      await ctx.devices.joining({ key, stage: "failed" });
    } else if (kind === "doorbell") {
      await ctx.devices.joining({
        key,
        stage: "unsupported",
        description: name,
      });
    } else {
      await this.add(key, kind, name);
      await ctx.devices.joining({ key, stage: "ready", description: name });
    }
  }

  // Says how a joining gadget is getting on, as the driver would.
  tell(key: string, stage: string) {
    return this.ctx!.devices.joining({ key, stage } as DeviceJoining);
  }

  // Takes a gadget off the air and says what it still has, before the core
  // forgets it. One that does not answer stays unless the removal is
  // forced; one the radio never had is gone already.
  async remove(removal: DriverRemoval, actor: Actor) {
    this.removals.push({ removal, actor });
    this.turns.push(`remove ${removal.key}`);
    const gadget = this.gadgets.get(removal.key);
    if (gadget && !gadget.answers && !removal.force) {
      throw new Error(`${removal.key} does not answer`);
    }
    this.gadgets.delete(removal.key);
    await this.ctx?.devices.present({ keys: [...this.gadgets.keys()] });
  }

  // The core asks about a lamp's firmware: whether an update is out for
  // it, to start it or to stop it. The lamp says how it goes.
  async firmware(hook: string, { key }: DriverDevice, actor: Actor) {
    this.firmwareCalls.push({ hook, key, actor });
    const gadget = this.gadgets.get(key);
    if (!gadget?.answers) {
      throw new Error(`${key} does not answer`);
    }
    if (hook === "check") {
      await this.sayFirmware(key, {
        state: this.updates.has(key) ? "available" : "current",
      });
    } else if (hook === "update") {
      await this.sayFirmware(key, { state: "updating", progress: 0 });
    } else {
      await this.sayFirmware(key, { state: "available" });
    }
  }

  // Says what a lamp's firmware is doing, as the radio learns it.
  sayFirmware(
    key: string,
    firmware: {
      state: string;
      progress?: number;
      remainingSeconds?: number;
      problem?: string;
    },
  ) {
    return this.ctx!.devices.firmware({ key, ...firmware } as never);
  }

  // A lamp's key changed, as when someone set it up elsewhere, so it no
  // longer answers to the one the radio has.
  rekey(key: string, to: string) {
    this.keys.set(key, to);
    return this.sayProblem(key, "keyMismatch");
  }

  // Says what's wrong with a gadget, or that nothing is.
  sayProblem(key: string, problem: string | null) {
    return this.ctx!.devices.problem({ key, problem });
  }

  // Sets a lamp right with the key someone typed, or refuses it.
  async repair(
    repair: DriverRepair,
    actor: Actor,
  ): Promise<DriverRepairResult> {
    this.repairs.push({ repair, actor });
    this.turns.push(`repair ${repair.key}`);
    if (this.repairMs > 0) {
      await new Promise((done) => setTimeout(done, this.repairMs));
    }
    this.turns.push(`repaired ${repair.key}`);
    if (this.repairRefusesOddly) {
      return { refused: { question: "key", refusal: "tooShort" } };
    }
    if (repair.answers.key !== this.keys.get(repair.key)) {
      return { refused: { question: "key", refusal: "wrongKey" } };
    }
    await this.sayProblem(repair.key, null);
  }

  // Says which lamps it heard nearby and could add.
  sayFound(found: FoundReport[]) {
    this.found = found;
    return this.ctx!.devices.found(found);
  }

  // Adds a lamp it found, once its key matches the one on its label where
  // it has one.
  async addFound(add: DriverAdd, actor: Actor): Promise<DriverAddResult> {
    this.adds.push({ add, actor });
    this.turns.push(`add ${add.key}`);
    if (this.addMs > 0) {
      await new Promise((done) => setTimeout(done, this.addMs));
    }
    this.turns.push(`added ${add.key}`);
    const refusal = this.refusesAdding.get(add.key);
    if (refusal) return { refused: { refusal } };
    const key = this.keys.get(add.key);
    if (key !== undefined && add.answers.key !== key) {
      return { refused: { question: "key", refusal: "wrongKey" } };
    }
    if (this.addForgets) return;
    const listed = this.found.find((each) => each.key === add.key);
    await this.add(add.key, "light", listed?.name ?? add.key);
  }

  // Asks a gadget how it is: one that answers says so a moment later.
  probe({ key }: DriverDevice, actor: Actor): Promise<void> {
    this.probes.push({ key, actor });
    if (this.probeHangs) {
      return new Promise(() => undefined);
    }
    if (this.gadgets.get(key)?.answers) {
      setImmediate(() => void this.say(key).catch(() => undefined));
    }
    return Promise.resolve();
  }

  // Has a gadget show itself, as a lamp blinks.
  identify({ key }: DriverDevice, actor: Actor): Promise<void> {
    this.identifies.push({ key, actor });
    return Promise.resolve();
  }

  async unplug(key: string) {
    this.gadgets.get(key)!.answers = false;
    await this.ctx?.devices.report({ key, availability: "offline" });
  }

  // A remote's button is pressed.
  async pressButton(key: string, action: string) {
    await this.ctx?.devices.press({
      key,
      capability: capabilityIds.button,
      action,
    });
  }

  // A remote's button is let go after a hold.
  async releaseButton(key: string) {
    await this.ctx?.devices.release({ key, capability: capabilityIds.button });
  }

  // A lamp's brightness moves by itself, from the lowest to full at most,
  // and says where it got to once stopped, as Zigbee2MQTT reads it back.
  async moveLight(asked: DriverMove, actor: Actor) {
    const { move, key } = asked;
    const gadget = this.gadgets.get(key);
    if (!gadget) {
      throw new ActionError("not_found", `No gadget ${key}`);
    }
    if (!gadget.answers) {
      throw new Error(`${key} does not answer`);
    }
    this.moves.push({ move: asked, actor });
    this.heard.push(`${key} ${move.move}`);
    const at = this.clock().getTime();
    const going = this.moving.get(key);
    if (going) {
      const moved = (going.percentPerSecond * (at - going.at)) / 1000;
      const level = going.from + (going.up ? moved : -moved);
      gadget.state.brightness = Math.round(Math.min(100, Math.max(1, level)));
      this.moving.delete(key);
    }
    if (move.move === "stop") {
      const say = () => void this.say(key).catch(() => undefined);
      if (this.stopReportMs > 0) setTimeout(say, this.stopReportMs);
      else setImmediate(say);
      return;
    }
    this.moving.set(key, {
      up: move.move === "up",
      percentPerSecond: move.percentPerSecond,
      from: gadget.state.brightness as number,
      at,
    });
  }

  // Something other than the core changed it, such as its wall switch.
  // A media player shows a picture of what it plays, as a driver hands
  // one over: the bytes to the core, then their hash in its state.
  async picture(key: string, type: BlobType, data: Uint8Array) {
    const { hash } = await this.ctx!.blobs.put({ type, data });
    const gadget = this.gadgets.get(key)!;
    gadget.state.media = {
      ...(gadget.state.media as object | undefined),
      artwork: hash,
    };
    await this.say(key);
    return hash;
  }

  async press(key: string, state: Record<string, unknown>) {
    const gadget = this.gadgets.get(key)!;
    Object.assign(gadget.state, state);
    await this.say(key);
  }

  async attach(ctx: AppContext) {
    this.started += 1;
    this.ctx = ctx;
    for (const key of this.gadgets.keys()) {
      await this.bring(key);
    }
    await ctx.devices.present({ keys: [...this.gadgets.keys()] });
  }

  detach() {
    this.stopped += 1;
    this.ctx = undefined;
  }

  async carryOut(command: DriverCommand, actor: Actor) {
    if (command.kind === "media") mediaCommand.parse(command.command);
    const gadget = this.gadgets.get(command.key);
    if (!gadget) {
      throw new ActionError("not_found", `No gadget ${command.key}`);
    }
    if (!gadget.answers) {
      throw new Error(`${command.key} does not answer`);
    }
    this.received.push({ command, actor });
    this.heard.push(`${command.key} command`);
    // An announcement plays and changes nothing it reports.
    if (command.kind === "audio" && "announce" in command.command) return;
    const { transitionSeconds: _, ...fields } = command.command as Record<
      string,
      unknown
    >;
    if (gadget.kind === "media") {
      playMedia(gadget.state, fields);
    } else {
      Object.assign(gadget.state, fields);
    }
    if ("colorTemperature" in fields) {
      gadget.state.colorMode = "temperature";
      delete gadget.state.hue;
      delete gadget.state.saturation;
    }
    if ("hue" in fields) {
      gadget.state.colorMode = "color";
      delete gadget.state.colorTemperature;
    }
    if (this.confirms) {
      // The gadget says what it did a moment later, as a radio does.
      setImmediate(() => void this.say(command.key).catch(() => undefined));
    }
  }

  reset() {
    this.gadgets.clear();
    this.received.length = 0;
    this.confirms = true;
    this.started = 0;
    this.stopped = 0;
    this.onStop = undefined;
    this.openUntil = null;
    this.pairing.length = 0;
    this.windowMs = undefined;
    this.clock = () => new Date();
    this.refusesToOpen = false;
    this.removals.length = 0;
    this.updates.clear();
    this.firmwareCalls.length = 0;
    this.probes.length = 0;
    this.identifies.length = 0;
    this.probeHangs = false;
    this.keys.clear();
    this.repairs.length = 0;
    this.turns.length = 0;
    this.repairMs = 0;
    this.repairRefusesOddly = false;
    this.found = [];
    this.adds.length = 0;
    this.addMs = 0;
    this.addForgets = false;
    this.refusesAdding.clear();
    this.stopReportMs = 0;
    this.moves.length = 0;
    this.heard.length = 0;
    this.moving.clear();
    this.ctx = undefined;
  }

  private async bring(key: string) {
    const gadget = this.gadgets.get(key)!;
    await this.ctx!.devices.register({
      key,
      name: gadget.name,
      manufacturer: "Test",
      model: models[gadget.kind],
      // What a test says it is goes over the wire as it is, one a core
      // refuses too.
      type: (gadget.type as DeclaredType | undefined) ?? typeOf(gadget),
      capabilities: gadget.lightFeatures
        ? [
            {
              id: capabilityIds.light,
              kind: "light",
              features: gadget.lightFeatures,
            },
          ]
        : gadget.thermostatFeatures
          ? [
              {
                id: capabilityIds.thermostat,
                kind: "thermostat",
                features: gadget.thermostatFeatures,
              },
            ]
          : capabilities[gadget.kind],
      // A lamp's firmware can be updated, a plug's only read; a remote
      // sleeps between presses, and a sensor between readings.
      firmware: sleeps(gadget)
        ? null
        : { version: "1.0.0", updatable: gadget.kind === "light" },
      probe: !sleeps(gadget),
      // A lamp blinks; nothing else shows itself.
      identify: gadget.kind === "light",
    });
    await this.ctx!.devices.report({
      key,
      availability: "online",
      ...reportOf(gadget),
    });
  }

  private async say(key: string) {
    const gadget = this.gadgets.get(key)!;
    if (gadget.kind === "button" || gadget.kind === "purifier") return;
    await this.ctx?.devices.report({ key, ...reportOf(gadget) });
  }
}

const sleeps = (gadget: Gadget) =>
  gadget.kind === "purifier" ||
  gadget.kind === "button" ||
  gadget.kind === "sensor" ||
  gadget.kind === "motion" ||
  gadget.kind === "contact";

// What a media player does with a command: a step of the volume moves it by
// 5, stop leaves it idle, a place in what's playing is where it is now, and
// next and previous change nothing it says; the rest is the state asked for.
function playMedia(
  state: Record<string, unknown>,
  command: Record<string, unknown>,
) {
  if ("volumeStep" in command) {
    const step = command.volumeStep === "up" ? 5 : -5;
    state.volume = Math.max(0, Math.min(100, (state.volume as number) + step));
  } else if ("playback" in command) {
    if (command.playback === "stop") state.activity = "idle";
  } else if ("position" in command) {
    state.media = {
      ...(state.media as object | undefined),
      position: command.position,
      positionAt: new Date().toISOString(),
    };
  } else {
    Object.assign(state, command);
  }
}

// What a gadget says of itself: a remote has no state, only presses; a
// sensor says its readings and its battery.
function reportOf(gadget: Gadget) {
  if (gadget.kind === "button" || gadget.kind === "purifier") return {};
  if (gadget.kind === "motion") {
    const { illuminance, temperature, battery, ...sensed } = gadget.state;
    return {
      states: {
        occupancy: sensed,
        illuminance: { value: illuminance },
        temperature: { value: temperature },
      },
      battery: battery as number,
    };
  }
  if (gadget.kind === "contact") {
    const { open, battery } = gadget.state;
    return { states: { contact: { open } }, battery: battery as number };
  }
  if (gadget.kind === "power") {
    const { on, power, energy } = gadget.state;
    return {
      states: {
        [capabilityIds.switch]: { on },
        [capabilityIds.meter]: { power, energy },
      },
    };
  }
  if (gadget.kind === "sensor") {
    const { temperature, humidity, battery } = gadget.state;
    return {
      states: {
        temperature: { value: temperature },
        humidity: { value: humidity },
      },
      battery: battery as number,
    };
  }
  return { states: { [capabilityIds[gadget.kind]]: { ...gadget.state } } };
}

export const radio = new Radio();

export default defineApp({
  id: "test.lamps",
  name: { en: "Lamps", de: "Lampen" },
  version: "0.1.0",
  core: "^2.1.0",
  permissions: [
    { id: "devices.register", reason: "For the test.", needed: true },
  ],
  actions: [
    // A setting of one of its devices, as a device's page changes it.
    defineAction({
      id: "lamps.nudge",
      title: { en: "Nudge it", de: "Anstupsen" },
      tier: "write",
      aboutDevice: { done: { en: "Nudged it", de: "Hat es angestupst" } },
      input: z.object({
        device: z.string(),
        effect: z.enum(["refused", "failed", "offline"]).optional(),
      }),
      output: z.object({}),
      async run(ctx, { effect }) {
        if (effect === "refused") throw new ActionError("conflict");
        if (effect === "failed") throw new Error("It didn't answer");
        if (effect === "offline") {
          await ctx.devices.report({ key: "lamp-1", availability: "offline" });
        }
        return {};
      },
    }),
  ],
  events: [],
  async start(ctx) {
    await radio.attach(ctx);
  },
  async stop(ctx) {
    try {
      await radio.onStop?.(ctx);
    } finally {
      radio.detach();
    }
  },
  driver: {
    async command(ctx, command) {
      await radio.carryOut(command, ctx.actor);
    },
    pairing: {
      open: async (ctx, { seconds }) => radio.open(seconds, ctx.actor),
      close: async (ctx) => radio.close(ctx.actor),
    },
    async remove(ctx, removal) {
      await radio.remove(removal, ctx.actor);
    },
    firmware: {
      check: (ctx, device) => radio.firmware("check", device, ctx.actor),
      update: (ctx, device) => radio.firmware("update", device, ctx.actor),
      stop: (ctx, device) => radio.firmware("stop", device, ctx.actor),
    },
    async probe(ctx, device) {
      await radio.probe(device, ctx.actor);
    },
    async identify(ctx, device) {
      await radio.identify(device, ctx.actor);
    },
    async move(ctx, move) {
      await radio.moveLight(move, ctx.actor);
    },
    // In English and German, but for the loose plug, which is in English
    // only.
    problems: {
      keyMismatch: {
        words: {
          en: "Its key doesn't match",
          de: "Sein Schlüssel passt nicht",
        },
        repair: {
          help: {
            en: "Enter the key on its label.",
            de: "Gib den Schlüssel von seinem Etikett ein.",
          },
          asks: ["key"],
        },
      },
      loose: { words: "Its plug is loose" },
    },
    questions: {
      key: {
        label: { en: "Key", de: "Schlüssel" },
        kind: "secret",
        placeholder: { en: "On its label", de: "Auf seinem Etikett" },
        refusals: {
          wrongKey: {
            en: "That key doesn't match. Check its label.",
            de: "Der Schlüssel passt nicht. Sieh auf seinem Etikett nach.",
          },
        },
      },
    },
    refusals: {
      tooLate: {
        en: "It stopped listening. Turn it off and on again, then add it.",
        de: "Sie hört nicht mehr zu. Schalte sie aus und wieder ein, dann füge sie hinzu.",
      },
    },
    async repair(ctx, repair) {
      return radio.repair(repair, ctx.actor);
    },
    async add(ctx, add) {
      return radio.addFound(add, ctx.actor);
    },
  },
});
