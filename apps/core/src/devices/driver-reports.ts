import {
  ActionError,
  capabilityOf,
  deviceRegistrationForProtocol,
  deviceReport,
  deviceTypeTraits,
  withActionWorkedOut,
  withoutImpossibleReadings,
  thermostatStateProblem,
  type ThermostatFeatures,
  type ThermostatState,
  type CapabilityKind,
  type PowerState,
} from "@meetsanctum/app-sdk";
import { and, eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import type { RecordActivity } from "../activity/activity.js";
import type { Blobs } from "../blobs/blobs.js";
import { durably, type CoreDatabase } from "../database.js";
import { changedStateFieldsOf } from "../history/sources.js";
import type { createDeviceLog } from "./activity.js";
import type { createCommandTracking } from "./commands.js";
import { deviceType } from "./classification.js";
import { cycleRuleOf } from "./cycles.js";
import { unknownFirmware } from "./firmware.js";
import type { createNaming } from "./naming.js";
import type { DeviceReads } from "./reads.js";
import { createPowerPacing, type HeldPower } from "./power-pacing.js";
import { writeCapabilities } from "./registration.js";
import { deviceCapabilities, devices } from "./schema.js";
import { observe, reconcile } from "./sync.js";

// What a driver says of its own devices, by its own keys: one it brings in
// or updates, and what one of them said. Each goes through `changing`, so
// whoever follows devices hears of it once it has committed.
//
// A media player's report that names its picture's key goes through the
// pictures' catalog (blobs.ts) on its way in: with a picture it teaches the
// key, without one it is filled from it. A key that gains a picture fills
// the players whose stored state names it with no picture, or with one that
// has gone, as after the core restarts; that isn't them answering, so it
// leaves when they were last seen, the log and onReport alone.
//
// What a plug draws goes on at the pace a person reads it (power-pacing.ts):
// a report whose reading is held changes nothing of the device but the rest
// of what it says. Only a report that says nothing else new leaves when
// it was last seen until the held reading goes on.

type CapabilityRow = typeof deviceCapabilities.$inferSelect;

// Whether a report moves changedAt: on its first report or when a tracked
// state field changes.
function changedFields(
  capability: {
    kind: CapabilityKind;
    observed: Record<string, unknown> | null;
  },
  observed: Record<string, unknown>,
) {
  return (
    capability.observed === null ||
    changedStateFieldsOf(capability.kind).some(
      (field: string) => capability.observed![field] !== observed[field],
    )
  );
}

function invalid(what: string, error: z.ZodError) {
  return new Error(`${what}: ${z.prettifyError(error)}`);
}

export function createDriverReports(
  db: CoreDatabase,
  options: {
    record: RecordActivity;
    deviceLog: ReturnType<typeof createDeviceLog>;
    commands: ReturnType<typeof createCommandTracking>;
    reads: Pick<DeviceReads, "byKey" | "address">;
    // One of a device's capabilities, if this build has its kind.
    capabilityRow: (
      deviceId: string,
      capabilityId: string,
    ) => CapabilityRow | undefined;
    // Runs a change, then tells live clients what it did to the device.
    changing: <T>(id: string, work: () => T) => T;
    // Names a device again after its room and what it is (naming.ts).
    rename: ReturnType<typeof createNaming>["rename"];
    // Called after a device's report has committed: it answered.
    onReport?: (id: string) => void;
    // The pictures' catalog by their source's address.
    artwork?: Pick<Blobs, "learn" | "fill" | "keyed" | "get">;
    now: () => Date;
  },
) {
  const {
    record,
    deviceLog,
    commands,
    reads,
    capabilityRow,
    changing,
    rename,
    artwork,
    now,
  } = options;

  // A media state on its way in: teaches the catalog its key, noting it in
  // `learned`, or has its picture filled in.
  function withArtwork(
    driver: string,
    observed: Record<string, unknown>,
    learned: Set<string>,
  ) {
    const media = observed.media as Record<string, unknown> | null | undefined;
    const key = media?.artworkKey;
    if (!artwork || !media || typeof key !== "string") return observed;
    // A picture of its own wins while the core has it.
    if (typeof media.artwork === "string" && artwork.get(media.artwork)) {
      if (artwork.learn(driver, key, media.artwork)) learned.add(key);
      return observed;
    }
    const hash = artwork.fill(driver, key);
    return hash
      ? { ...observed, media: { ...media, artwork: hash } }
      : observed;
  }

  // The media capabilities of a device that name a key and no picture the
  // core has.
  function waitingFor(id: string, key: string) {
    return db
      .select()
      .from(deviceCapabilities)
      .where(
        and(
          eq(deviceCapabilities.deviceId, id),
          eq(deviceCapabilities.kind, "media"),
        ),
      )
      .all()
      .filter(({ observed }) => {
        const playing = observed?.media as Record<string, unknown> | undefined;
        const shown = playing?.artwork;
        return (
          playing?.artworkKey === key &&
          !(typeof shown === "string" && artwork!.get(shown))
        );
      });
  }

  // Fills the stored state of the players that wait for a key's picture.
  function fillWaiting(key: string) {
    for (const id of artwork?.keyed(key) ?? []) {
      const driver = reads.address(id)?.driver;
      if (!driver || waitingFor(id, key).length === 0) {
        continue;
      }
      changing(id, () =>
        db.transaction(() => {
          for (const capability of waitingFor(id, key)) {
            const state = capability.observed;
            const playing = state!.media as Record<string, unknown>;
            const hash = artwork!.fill(driver, key);
            if (!hash) continue;
            db.update(deviceCapabilities)
              .set({
                observed: { ...state, media: { ...playing, artwork: hash } },
              })
              .where(
                and(
                  eq(deviceCapabilities.deviceId, id),
                  eq(deviceCapabilities.id, capability.id),
                ),
              )
              .run();
          }
        }),
      );
    }
  }

  const pacing = createPowerPacing({
    now,
    pass({ driver, key, capability, state, heardAt }: HeldPower) {
      try {
        take(driver, { key, states: { [capability]: state } }, heardAt);
      } catch (error) {
        // A removed device or meter has nothing to receive the reading.
        if (error instanceof ActionError && error.code === "not_found") return;
        console.error("Couldn't apply a held power reading.", error);
      }
    },
  });

  // What a driver reported of one of its devices; a held reading going on
  // passes `heardAt`, when it was heard, which it was last seen at.
  function take(driver: string, input: unknown, heardAt?: Date) {
    const parsed = deviceReport.safeParse(input);
    if (!parsed.success) {
      throw invalid(
        `${driver} sent a report the core cannot take`,
        parsed.error,
      );
    }
    const { key, availability, states = {}, battery, batteryLow } = parsed.data;
    const device = reads.byKey(driver, key);
    if (!device) {
      throw new ActionError("not_found", `${driver} has no device ${key}`);
    }
    const heard = Object.entries(states).map(([capabilityId, state]) => {
      const capability = capabilityRow(device.id, capabilityId);
      if (!capability) {
        throw new ActionError(
          "not_found",
          `${driver}'s device ${key} has no capability ${capabilityId}`,
        );
      }
      // A reading it can't have is taken out before the state is
      // judged, so the rest of the report still counts.
      const checked = withoutImpossibleReadings(
        capability.kind,
        capability.features,
        state,
      );
      if (checked.readingError && checked.state === null) {
        return { capability, observed: null, readingError: true };
      }
      const observed = capabilityOf(capability.kind).state.safeParse(
        checked.state,
      );
      if (!observed.success) {
        throw invalid(
          `${driver} reported a ${capability.kind} state the core cannot take`,
          observed.error,
        );
      }
      // A state its own features rule out, as a mode it lacks, is no
      // more taken than one that doesn't parse.
      const ruledOut =
        capability.kind === "thermostat"
          ? thermostatStateProblem(
              capability.features as ThermostatFeatures,
              observed.data as ThermostatState,
            )
          : null;
      if (ruledOut) {
        throw new Error(
          `${driver} reported a thermostat state the core cannot take: ${ruledOut}`,
        );
      }
      // A thermostat that can't tell what it does is taken to heat or
      // cool by its temperature against its targets.
      const said =
        capability.kind === "thermostat"
          ? withActionWorkedOut(
              observed.data as ThermostatState,
              capability.observed,
              checked.readingError,
            )
          : observed.data;
      return {
        capability,
        observed: said as Record<string, unknown>,
        readingError: checked.readingError,
      };
    });
    // A meter's reading held to go on later is left out (power-pacing.ts).
    const cycle = deviceTypeTraits(deviceType(device)).cycle;
    const observations = heard.filter(
      ({ capability, observed, readingError }) =>
        heardAt !== undefined ||
        capability.kind !== "power" ||
        observed === null ||
        pacing.goesOn(
          {
            driver,
            key,
            device: device.id,
            capability: capability.id,
            state: observed as PowerState,
            heardAt: now(),
          },
          device.availability === "online" &&
            !capability.readingError &&
            !readingError
            ? (capability.observed as PowerState | null)
            : null,
          cycle
            ? cycleRuleOf(cycle, device.cycleSettings, device.cycle?.standby)
            : undefined,
        ),
    );
    const isHeld = observations.length < heard.length;
    const learned = new Set<string>();
    for (const observation of observations) {
      if (
        observation.capability.kind !== "media" ||
        observation.observed === null
      ) {
        continue;
      }
      observation.observed = withArtwork(driver, observation.observed, learned);
    }
    // The shared timestamp is visible without access to microphone state.
    const sharedAnswer =
      availability === "online" ||
      battery !== undefined ||
      batteryLow !== undefined ||
      heard.some(({ capability }) => capability.kind !== "audio");
    changing(device.id, () =>
      db.transaction(() => {
        const at = now();
        let observationChanged = false;
        for (const {
          capability,
          observed: reported,
          readingError,
        } of observations) {
          const where = and(
            eq(deviceCapabilities.deviceId, device.id),
            eq(deviceCapabilities.id, capability.id),
          );
          if (reported === null) {
            observationChanged ||=
              isHeld &&
              (capability.observed !== null ||
                capability.readingError !== readingError);
            // A sensor whose only reading was impossible reads nothing
            // now. It takes no commands, so there is nothing to settle.
            db.update(deviceCapabilities)
              .set({
                observed: null,
                readingError,
                ...(capability.kind === "sensor" && { reportedAt: at }),
                ...(capability.observed !== null && { changedAt: at }),
                updatedAt: at,
              })
              .where(where)
              .run();
            continue;
          }
          const observed = observe(capability, reported);
          observationChanged ||=
            isHeld &&
            (JSON.stringify(capability.observed) !== JSON.stringify(observed) ||
              capability.readingError !== readingError);
          deviceLog.reported(
            device.id,
            capability,
            observed,
            at,
            commands.sentAt(device.id, capability.id),
          );
          const settled = reconcile(capability, observed);
          db.update(deviceCapabilities)
            .set({
              observed,
              ...settled,
              awaiting: settled.awaiting ?? null,
              readingError,
              ...(capability.kind === "sensor" && { reportedAt: at }),
              ...(changedFields(capability, observed) && { changedAt: at }),
              updatedAt: at,
            })
            .where(where)
            .run();
          commands.reported(device.id, capability.id, capability, observed);
        }
        // One its network no longer has stays offline until a list has it
        // again or its driver registers it, whatever a late report says.
        const left = device.leftAt !== null;
        if (battery !== undefined || batteryLow !== undefined) {
          deviceLog.battery(device, { battery, batteryLow }, at);
        }
        // A held reading going on was heard before any report since.
        const seenAt = heardAt ?? at;
        const isSeen =
          sharedAnswer &&
          (!isHeld ||
            observationChanged ||
            (availability !== undefined &&
              !left &&
              availability !== device.availability) ||
            (battery !== undefined && battery !== device.battery) ||
            (batteryLow !== undefined && batteryLow !== device.batteryLow)) &&
          !(device.lastSeenAt && device.lastSeenAt > seenAt);
        db.update(devices)
          .set({
            availability: left
              ? "offline"
              : (availability ?? device.availability),
            lastSeenAt: isSeen ? seenAt : device.lastSeenAt,
            battery: battery ?? device.battery,
            batteryLow: batteryLow ?? device.batteryLow,
          })
          .where(eq(devices.id, device.id))
          .run();
        if (availability && !left) {
          deviceLog.availability(device, availability);
        }
      }),
    );
    if (heardAt === undefined && (sharedAnswer || heard.length > 0)) {
      options.onReport?.(device.id);
    }
    for (const key of learned) fillWaiting(key);
  }

  return {
    // A driver brings one of its devices in, or updates it, by its own key.
    register(
      driver: string,
      input: unknown,
      protocol?: number,
    ): { id: string } {
      const parsed = deviceRegistrationForProtocol(protocol).safeParse(input);
      if (!parsed.success) {
        throw invalid(
          `${driver} registered a device the core cannot take`,
          parsed.error,
        );
      }
      const registration = parsed.data;
      const existing = db
        .select({ id: devices.id, firmware: devices.firmware })
        .from(devices)
        .where(
          and(eq(devices.driver, driver), eq(devices.key, registration.key)),
        )
        .get();
      const id = existing?.id ?? randomUUID();
      const register = () => {
        const at = now();
        const described = {
          driverName: registration.name,
          manufacturer: registration.manufacturer,
          model: registration.model,
          declaredType: registration.type,
          // What an update is doing outlives the driver saying again
          // what the device runs.
          firmware: registration.firmware && {
            ...(existing?.firmware ?? unknownFirmware),
            ...registration.firmware,
          },
          probe: registration.probe,
          identify: registration.identify,
          // A device its driver registers is on its network.
          leftAt: null,
          updatedAt: at,
        };
        if (existing) {
          db.update(devices).set(described).where(eq(devices.id, id)).run();
        } else {
          db.insert(devices)
            .values({
              id,
              driver,
              key: registration.key,
              ...described,
              // What its driver says it starts shown as; the household's
              // choice from then on, so a later registration leaves it.
              shownAs: registration.shownAs,
              autoNamed: true,
              availability: "unknown",
              createdAt: at,
            })
            .run();
          record({ action: "device.register", outcome: "ok", subjectId: id });
        }
        writeCapabilities(db, id, registration.capabilities, {
          at,
          forget: (capability) => commands.forget(id, capability),
        });
        // What it is may have changed with its capabilities, or with
        // what its driver says it is.
        rename(id);
      };
      // A new device's id is on the disk before apps hear of it and keep
      // it: lost, its driver would register it again under another id.
      changing(id, () =>
        existing ? db.transaction(register) : durably(db, register),
      );
      return { id };
    },

    // A driver reports what one of its own devices said, by its own key.
    report(driver: string, input: unknown) {
      take(driver, input);
    },

    // As the core stops: no held reading goes on.
    close() {
      pacing.close();
    },
  };
}
