import {
  audioFeatures,
  capabilityOf,
  mediaFeatures,
  permissionIds,
  registerPermission,
  sameThermostatTarget,
  targetOf,
  takesTarget,
  thermostatFeatures,
  type AppDefinition,
  type CapabilityKind,
  type MediaPlayback,
  type ServiceConnection,
  type ThermostatRange,
} from "@meetsanctum/app-sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createDriverCore, type DriverCore } from "./driver-core.js";

// The capability test suite every driver app must pass: it maps its devices
// onto declared capabilities, reports their state in each kind's shape,
// carries out commands and reports them done, hands on each press of a
// button once, and reports errors: a device that stops answering, and a
// command for a device it does not know. A driver that adds the devices it
// finds also leaves out one removed while it starts. A driver's own tests
// run it with a harness that drives its protocol, such as a broker and a
// fake bridge.

export type DriverHarness = {
  app: AppDefinition;
  /** The capability kinds the driver brings. */
  kinds: readonly CapabilityKind[];
  /**
   * After the driver has started, makes one device of this kind appear to
   * it, the way pairing would, or as someone adds one it found through the
   * suite's core. Resolves to the driver's key for it.
   */
  add(kind: CapabilityKind, core: DriverCore): Promise<string>;
  /** Makes the device stop answering, as if it was unplugged. */
  unplug(key: string): Promise<void>;
  /** Presses one of a button's actions on the device, for drivers that bring buttons. */
  press?(key: string, action: string): Promise<void>;
  /** The services the driver asks for, such as its broker account. */
  services?: Record<string, ServiceConnection>;
  /** The app's migrations, for a driver with its own database. */
  migrationsFolder?: string;
  /** Sets up and tears down the protocol side around each test. */
  setUp?(): Promise<void>;
  tearDown?(): Promise<void>;
  /** How long a device may take to report, in ms. */
  timeoutMs?: number;
};

/**
 * Commands as the core hands them to a driver, one after the other, for a
 * capability with these features.
 */
export function sampleCommands(
  kind: CapabilityKind,
  features: unknown,
): Record<string, unknown>[] {
  // A button, a sensor, a contact sensor and a power meter take no
  // commands; a motion sensor's change its settings.
  if (
    kind === "button" ||
    kind === "sensor" ||
    kind === "contact" ||
    kind === "power"
  ) {
    return [];
  }
  if (kind === "switch") {
    return [{ on: true }, { on: false }];
  }
  if (kind === "media") {
    // Each thing it can do, and back again where that has a way back.
    const player = mediaFeatures.parse(features);
    const supportsPlayback = (command: MediaPlayback) =>
      player.playback.includes(command);
    return [
      ...(player.power ? [{ on: false }, { on: true }] : []),
      ...(supportsPlayback("play") ? [{ activity: "playing" }] : []),
      ...(supportsPlayback("seek") ? [{ position: 0 }] : []),
      ...(supportsPlayback("pause") ? [{ activity: "paused" }] : []),
      ...(["next", "previous"] as const)
        .filter(supportsPlayback)
        .map((playback) => ({ playback })),
      ...(player.volume === "level" ? [{ volume: 40 }, { volume: 20 }] : []),
      ...(player.volume !== null
        ? [{ volumeStep: "up" }, { volumeStep: "down" }]
        : []),
      ...(player.mute ? [{ muted: true }, { muted: false }] : []),
      ...(supportsPlayback("stop") ? [{ playback: "stop" }] : []),
    ];
  }
  if (kind === "thermostat") {
    // Each mode it has, off first where it can be off, ending in the first
    // it listed; then each side's target at each end of its range, on its
    // steps. The heating side ends low and the cooling side high, so the two
    // keep their gap without the device moving the other.
    const { modes, heat, cool, gap = 0 } = thermostatFeatures.parse(features);
    const on = modes.filter((mode) => mode !== "off");
    return [
      ...(modes.includes("off") ? [{ mode: "off" }] : []),
      ...[...on.slice(1), on[0]].map((mode) => ({ mode })),
      ...(heat
        ? [
            {
              heatTarget: stepAtOrBelow(heat, cool ? cool.max - gap : heat.max),
            },
            { heatTarget: heat.min },
          ]
        : []),
      ...(cool
        ? [
            {
              coolTarget: stepAtOrAbove(cool, heat ? heat.min + gap : cool.min),
            },
            { coolTarget: stepAtOrBelow(cool, cool.max) },
          ]
        : []),
    ].filter((command, index, all) => {
      // Two in a row asking the same are one.
      const before = all[index - 1];
      return !before || JSON.stringify(before) !== JSON.stringify(command);
    });
  }
  if (kind === "audio") {
    // Muted and back, where it can be muted.
    return audioFeatures.parse(features).mutes
      ? [{ muted: true }, { muted: false }]
      : [];
  }
  if (kind === "motion") {
    // Each setting it has, changed and back again.
    const motion = capabilityOf("motion").features.parse(features) as {
      sensitivity: string[] | null;
      clearAfter: { min: number; max: number } | null;
      indicator: boolean;
    };
    return [
      ...(motion.sensitivity
        ? [
            { sensitivity: motion.sensitivity.at(-1) },
            { sensitivity: motion.sensitivity[0] },
          ]
        : []),
      ...(motion.clearAfter
        ? [
            { clearAfter: motion.clearAfter.max },
            { clearAfter: motion.clearAfter.min },
          ]
        : []),
      ...(motion.indicator ? [{ indicator: false }, { indicator: true }] : []),
    ];
  }
  const light = capabilityOf("light").features.parse(features) as {
    brightness: boolean;
    colorTemperature: { min: number; max: number } | null;
    color: boolean;
  };
  const range = light.colorTemperature;
  return [
    { on: true },
    ...(light.brightness ? [{ on: true, brightness: 40 }] : []),
    ...(range
      ? [
          {
            on: true,
            colorTemperature: Math.round((range.min + range.max) / 2),
          },
        ]
      : []),
    ...(light.color ? [{ on: true, hue: 120, saturation: 80 }] : []),
    { on: false },
  ];
}

// The highest target a side takes at or below a temperature, and the lowest
// at or above one, never beyond its range.
function onSteps(range: ThermostatRange, steps: number) {
  const target = range.min + steps * range.step;
  if (takesTarget(range, target)) return target;
  if (target > range.max && takesTarget(range, range.max)) return range.max;
  return undefined;
}

function stepAtOrBelow(range: ThermostatRange, value: number) {
  const steps = Math.floor(
    (Math.min(value, range.max) - range.min) / range.step + 1e-6,
  );
  return (
    onSteps(range, Math.max(0, steps)) ??
    onSteps(range, Math.max(0, steps - 1)) ??
    range.min
  );
}

function stepAtOrAbove(range: ThermostatRange, value: number) {
  const steps = Math.ceil(
    (Math.max(value, range.min) - range.min) / range.step - 1e-6,
  );
  const target = onSteps(range, steps);
  return target ?? stepAtOrBelow(range, range.max);
}

// Every field the command asked for, as the device reported it, a target
// within float error at its side's step.
function confirms(
  state: Record<string, unknown> | undefined,
  desired: Record<string, unknown>,
  targetSteps: Partial<Record<string, number>> = {},
) {
  return (
    !!state &&
    Object.entries(desired).every(([field, value]) => {
      const reported = state[field];
      const step = targetSteps[field];
      return step !== undefined &&
        typeof reported === "number" &&
        typeof value === "number"
        ? sameThermostatTarget(step, reported, value)
        : reported === value;
    })
  );
}

// Each thermostat target field's step, from its side's range.
function thermostatTargetSteps(features: unknown) {
  const parsed = thermostatFeatures.parse(features);
  return Object.fromEntries(
    (["heat", "cool"] as const).flatMap((side) => {
      const range = parsed[side];
      return range ? [[targetOf[side], range.step]] : [];
    }),
  );
}

export function describeDriver(harness: DriverHarness) {
  const { app } = harness;
  const timeoutMs = harness.timeoutMs ?? 2_000;

  describe(`${app.id} meets the capability contract`, () => {
    let core: DriverCore;

    beforeEach(async () => {
      await harness.setUp?.();
      core = createDriverCore(app, {
        services: harness.services,
        migrationsFolder: harness.migrationsFolder,
      });
      await core.start();
    });

    afterEach(async () => {
      try {
        try {
          await core.stop();
        } finally {
          core.close();
        }
      } finally {
        await harness.tearDown?.();
      }
      // Even when it does not wait for the answer, a driver never sends
      // the core something it refuses.
      expect(core.refused).toEqual([]);
    });

    it("holds devices.register and takes its devices' commands", () => {
      expect(permissionIds(app.permissions)).toContain(registerPermission);
      expect(typeof app.driver?.command).toBe("function");
    });

    for (const kind of harness.kinds) {
      describe(`a ${kind}`, () => {
        // Adds one and waits for the driver to register it.
        async function bring() {
          const key = await harness.add(kind, core);
          const capabilityOfKind = () =>
            core.registered
              .get(key)
              ?.capabilities.find((each) => each.kind === kind);
          await core.until(
            () => !!capabilityOfKind(),
            `${key} registered with a ${kind}`,
            timeoutMs,
          );
          return { key, capability: capabilityOfKind()! };
        }

        it("is registered with the kind's features", async () => {
          const { capability } = await bring();
          expect(
            capabilityOf(kind).features.safeParse(capability.features).success,
          ).toBe(true);
        });

        if (kind === "button") {
          it("has each press handed on once, as it happens", async () => {
            const { key, capability } = await bring();
            if (!harness.press) {
              throw new Error("The harness cannot press a button");
            }
            const actions = capabilityOf("button").features.parse(
              capability.features,
            ) as { actions: string[] };
            for (const action of actions.actions.slice(0, 2)) {
              const from = core.presses.length;
              await harness.press(key, action);
              await core.until(
                () => core.presses.length > from,
                `${key} pressed ${action}`,
                timeoutMs,
              );
              expect(core.presses.slice(from)).toEqual([
                { key, capability: capability.id, action },
              ]);
            }
          });
        } else {
          it("has its state reported in the kind's shape", async () => {
            const { key, capability } = await bring();
            // The suite's core checks each report's shape as it arrives.
            await core.until(
              () => !!core.latest(key, capability.id),
              `${key} reported its ${kind} state`,
              timeoutMs,
            );
          });

          it("accepts commands and confirms those that ask for state", async () => {
            const { key, capability } = await bring();
            const commands = sampleCommands(kind, capability.features);
            const targetSteps =
              kind === "thermostat"
                ? thermostatTargetSteps(capability.features)
                : undefined;
            const [first] = commands;
            if (first) {
              await expect(
                core.command("not-a-device", capability.id, kind, first),
              ).rejects.toMatchObject({
                name: "ActionError",
                code: "not_found",
              });
            }
            for (const command of commands) {
              const from = core.reports.length;
              await core.command(key, capability.id, kind, command);
              const desired = capabilityOf(kind).desired(command) as Record<
                string,
                unknown
              >;
              // A command that asks for no state, such as a media player's
              // next track, is done once the driver takes it.
              if (Object.keys(desired).length === 0) continue;
              await core.until(
                () =>
                  core.reports
                    .slice(from)
                    .some(
                      (report) =>
                        report.key === key &&
                        confirms(
                          report.states[capability.id],
                          desired,
                          targetSteps,
                        ),
                    ),
                `${key} confirmed ${JSON.stringify(command)}`,
                timeoutMs,
              );
            }
          });
        }

        it("is reported offline once it stops answering", async () => {
          const { key } = await bring();
          await harness.unplug(key);
          await core.until(
            () =>
              core.reports.some(
                (report) =>
                  report.key === key && report.availability === "offline",
              ),
            `${key} reported offline`,
            timeoutMs,
          );
        });
      });
    }

    // A driver that adds the devices it finds reads its own from the core as
    // it starts; one removed between that read and its answer stays removed.
    // A driver that starts without reading them has nothing to miss.
    if (app.driver?.add) {
      it("leaves out a device removed while it starts", async () => {
        const [kind] = harness.kinds;
        if (!kind) throw new Error("The harness brings no kind of device");
        const key = await harness.add(kind, core);
        await core.until(
          () => core.registered.has(key),
          `${key} registered`,
          timeoutMs,
        );
        const capability = core.registered
          .get(key)!
          .capabilities.find((each) => each.kind === kind);
        if (!capability) throw new Error(`${key} has no ${kind}`);
        await core.stop();
        const presentedBefore = core.presented.length;
        const hold = core.holdDevices();
        let started = false;
        const starting = core.start().finally(() => {
          started = true;
        });
        // Handled now so a failed start isn't reported as unhandled while the
        // core waits; awaiting it below still fails the test.
        starting.catch(() => {});
        try {
          await core.until(
            () => hold.asked() || started,
            "the driver asking for its devices",
            timeoutMs,
          );
          if (hold.asked()) await core.remove(key);
        } finally {
          hold.release();
          await starting;
        }
        if (!hold.asked()) return;

        const presented = core.presented.slice(presentedBefore);
        expect(presented.length).toBeGreaterThan(0);
        for (const keys of presented) expect(keys).not.toContain(key);
        expect(core.registered.has(key)).toBe(false);
        // Nor does it keep it: a command for it finds no such device.
        const [command] = sampleCommands(kind, capability.features);
        if (command) {
          await expect(
            core.command(key, capability.id, kind, command),
          ).rejects.toMatchObject({ name: "ActionError", code: "not_found" });
        }
      });
    }
  });
}
