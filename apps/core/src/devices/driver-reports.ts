import {
  ActionError,
  capabilityOf,
  deviceRegistrationForProtocol,
  deviceReport,
  type CapabilityKind,
  type MediaState,
} from "@meetsanctum/app-sdk";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";

import type { RecordActivity } from "../activity/activity.js";
import type { Blobs } from "../blobs/blobs.js";
import type { CoreDatabase } from "../database.js";
import { historySourcesOf } from "../history/sources.js";
import type { createDeviceLog } from "./activity.js";
import type { createCommandTracking } from "./commands.js";
import { unknownFirmware } from "./firmware.js";
import type { createNaming } from "./naming.js";
import type { DeviceReads } from "./reads.js";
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
// the players whose stored state waits for it, which isn't them answering:
// it leaves when they were last seen, the log and onReport alone.

type CapabilityRow = typeof deviceCapabilities.$inferSelect;
const artworkHash = sql`json_extract(${deviceCapabilities.observed}, '$.media.artwork')`;
const artworkAddress = sql<
  string | null
>`json_extract(${deviceCapabilities.observed}, '$.media.artworkKey')`;

function addressKey(address: string) {
  return createHash("sha256").update(address).digest("hex");
}

// Whether a report changes what a capability says, by the fields its kind's
// history comes from (CapabilityInfo.changedAt): its first report does.
function changedFields(
  capability: {
    kind: CapabilityKind;
    observed: Record<string, unknown> | null;
  },
  observed: Record<string, unknown>,
) {
  return (
    capability.observed === null ||
    historySourcesOf(capability.kind).some(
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
    reads: Pick<DeviceReads, "byKey">;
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
    artwork?: Pick<Blobs, "learn" | "fill">;
    driverIsHidden?: (driver: string) => boolean;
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

  function waitingFor(key: string) {
    return and(
      eq(deviceCapabilities.artworkCatalogKey, key),
      isNull(artworkHash),
    );
  }

  // A media state on its way in: teaches the catalog its key, noting it in
  // `learned`, or has its picture filled in.
  function withArtwork(
    driver: string,
    observed: Record<string, unknown>,
    learned: Set<string>,
  ) {
    const media = observed.media as MediaState["media"];
    if (!media?.artworkKey) {
      return { observed, artworkCatalogKey: null };
    }
    // An address can contain credentials. Keep only its digest and leave
    // it out of the state that devices and clients read.
    const { artworkKey, ...shown } = media;
    const key = addressKey(artworkKey);
    if (shown.artwork) {
      if (artwork?.learn(driver, key, shown.artwork)) learned.add(key);
      return {
        observed: { ...observed, media: shown },
        artworkCatalogKey: null,
      };
    }
    const hash = artwork?.fill(driver, key);
    return {
      observed: {
        ...observed,
        media: hash ? { ...shown, artwork: hash } : shown,
      },
      artworkCatalogKey: key,
    };
  }

  // Fills the stored state of the players that wait for a key's picture.
  function fillWaiting(driver: string, key: string) {
    const hash = artwork?.fill(driver, key);
    if (!hash || options.driverIsHidden?.(driver)) return;
    const waiting = db
      .selectDistinct({ id: devices.id })
      .from(devices)
      .innerJoin(
        deviceCapabilities,
        eq(deviceCapabilities.deviceId, devices.id),
      )
      .where(and(eq(devices.driver, driver), waitingFor(key)))
      .all();
    for (const { id } of waiting) {
      changing(id, () =>
        db
          .update(deviceCapabilities)
          .set({
            observed: sql`json_set(${deviceCapabilities.observed}, '$.media.artwork', ${hash})`,
          })
          .where(and(eq(deviceCapabilities.deviceId, id), waitingFor(key)))
          .run(),
      );
    }
  }

  return {
    // The catalog and its bytes start empty. A player filled from the
    // catalog waits for the next picture, even if its new hash differs.
    resetCatalogArtwork() {
      db.transaction(() => {
        db.update(deviceCapabilities)
          .set({
            observed: sql`json_remove(${deviceCapabilities.observed}, '$.media.artwork')`,
          })
          .where(
            and(
              isNotNull(deviceCapabilities.artworkCatalogKey),
              isNotNull(artworkHash),
            ),
          )
          .run();

        // A stored address never belongs in a device response. Older
        // reports with an address have no record of who supplied the hash.
        const legacy = db
          .select({
            deviceId: deviceCapabilities.deviceId,
            id: deviceCapabilities.id,
            address: artworkAddress,
          })
          .from(deviceCapabilities)
          .where(
            and(
              eq(deviceCapabilities.kind, "media"),
              isNotNull(artworkAddress),
            ),
          )
          .all();
        for (const { deviceId, id, address } of legacy) {
          if (typeof address !== "string") continue;
          db.update(deviceCapabilities)
            .set({
              artworkCatalogKey: addressKey(address),
              observed: sql`json_remove(${deviceCapabilities.observed}, '$.media.artworkKey', '$.media.artwork')`,
            })
            .where(
              and(
                eq(deviceCapabilities.deviceId, deviceId),
                eq(deviceCapabilities.id, id),
              ),
            )
            .run();
        }
      });
    },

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
      changing(id, () =>
        db.transaction(() => {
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
        }),
      );
      return { id };
    },

    // A driver reports what one of its own devices said, by its own key.
    report(driver: string, input: unknown) {
      const parsed = deviceReport.safeParse(input);
      if (!parsed.success) {
        throw invalid(
          `${driver} sent a report the core cannot take`,
          parsed.error,
        );
      }
      const {
        key,
        availability,
        states = {},
        battery,
        batteryLow,
      } = parsed.data;
      const device = reads.byKey(driver, key);
      if (!device) {
        throw new ActionError("not_found", `${driver} has no device ${key}`);
      }
      const observations = Object.entries(states).map(
        ([capabilityId, state]) => {
          const capability = capabilityRow(device.id, capabilityId);
          if (!capability) {
            throw new ActionError(
              "not_found",
              `${driver}'s device ${key} has no capability ${capabilityId}`,
            );
          }
          const observed = capabilityOf(capability.kind).state.safeParse(state);
          if (!observed.success) {
            throw invalid(
              `${driver} reported a ${capability.kind} state the core cannot take`,
              observed.error,
            );
          }
          return {
            capability,
            observed: observed.data as Record<string, unknown>,
          };
        },
      );
      const learned = new Set<string>();
      const resolved = observations.map(({ capability, observed }) => ({
        capability,
        ...(capability.kind === "media"
          ? withArtwork(driver, observed, learned)
          : { observed, artworkCatalogKey: null }),
      }));
      // The shared timestamp is visible without access to microphone state.
      const sharedAnswer =
        availability === "online" ||
        battery !== undefined ||
        batteryLow !== undefined ||
        observations.some(({ capability }) => capability.kind !== "audio");
      changing(device.id, () =>
        db.transaction(() => {
          const at = now();
          for (const {
            capability,
            observed: reported,
            artworkCatalogKey,
          } of resolved) {
            const observed = observe(capability, reported);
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
                artworkCatalogKey,
                ...settled,
                awaiting: settled.awaiting ?? null,
                ...(changedFields(capability, observed) && { changedAt: at }),
                updatedAt: at,
              })
              .where(
                and(
                  eq(deviceCapabilities.deviceId, device.id),
                  eq(deviceCapabilities.id, capability.id),
                ),
              )
              .run();
            commands.reported(device.id, capability.id, capability, observed);
          }
          // One its network no longer has stays offline until a list has it
          // again or its driver registers it, whatever a late report says.
          const left = device.leftAt !== null;
          if (battery !== undefined || batteryLow !== undefined) {
            deviceLog.battery(device, { battery, batteryLow }, at);
          }
          db.update(devices)
            .set({
              availability: left
                ? "offline"
                : (availability ?? device.availability),
              lastSeenAt: sharedAnswer ? at : device.lastSeenAt,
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
      if (sharedAnswer || observations.length > 0) {
        options.onReport?.(device.id);
      }
      for (const key of learned) fillWaiting(driver, key);
    },
  };
}
