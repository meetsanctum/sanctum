import {
  asRegistered,
  capabilityOf,
  servesSwitchesAsLights,
  compare,
  isCapabilityKind,
  pickProblem,
  shownType,
  thermostatFeatures,
  type CapabilityInfo,
  type CapabilityKind,
  type DeviceInfo,
  type Language,
  type LightFeatures,
} from "@meetsanctum/app-sdk";

import { ownDeviceType } from "./classification.js";
import { shownCycle, shownCycleSettings } from "./cycles.js";
import type { DeviceReads } from "./reads.js";
import type { deviceCapabilities, devices } from "./schema.js";
import { shownState } from "./sync.js";

// How a device is shown: what the core keeps of it, as DeviceInfo, and what
// each view of it holds. A device's problem is in the language of the home's
// screens, and each client gets it in its own (shownIn).

type DeviceRow = typeof devices.$inferSelect;
type CapabilityRow = typeof deviceCapabilities.$inferSelect;
export type StoredProblem = DeviceRow["problem"];
const compareNames = compare("en");

export function createDeviceViews(
  reads: DeviceReads,
  language: () => Language,
  hidden: () => ReadonlySet<string>,
) {
  function snapshot(id: string) {
    const row = reads.device(id);
    if (!row || hidden().has(row.driver)) return null;
    return {
      info: deviceInfo(
        row,
        reads.capabilities(id),
        row.problem ? language() : "en",
      ),
      problem: row.problem,
    };
  }

  // Every device, those of removed drivers too.
  function loadEvery(): DeviceInfo[] {
    const shownIn = language();
    const byDevice = new Map<string, CapabilityRow[]>();
    for (const capability of reads.everyCapability()) {
      byDevice.set(capability.deviceId, [
        ...(byDevice.get(capability.deviceId) ?? []),
        capability,
      ]);
    }
    return reads
      .everyDevice()
      .map((device) =>
        deviceInfo(device, byDevice.get(device.id) ?? [], shownIn),
      )
      .sort((a, b) => compareNames(a.name, b.name));
  }

  return {
    load(id: string): DeviceInfo | null {
      return snapshot(id)?.info ?? null;
    },
    snapshot,
    loadEvery,
    // A device as a client reading another language sees it: only its
    // driver's problem differs, which the core keeps in every language the
    // driver has it in.
    shownIn(
      device: DeviceInfo,
      language: Language,
      stored?: StoredProblem,
    ): DeviceInfo {
      if (!device.problem) return device;
      const problem =
        stored === undefined ? reads.device(device.id)?.problem : stored;
      return problem
        ? { ...device, problem: pickProblem(problem, language) }
        : device;
    },
    loadAll(): DeviceInfo[] {
      const gone = hidden();
      return loadEvery().filter((device) => !gone.has(device.driver));
    },
  };
}

/**
 * What a device is shown with: every client sees every device, shared
 * clients too. Apps see the kinds they may read, and a driver the devices it
 * brings whole.
 */
export type View = {
  kinds?: ReadonlySet<CapabilityKind>;
  /** The driver app whose own devices this shows whole by default. */
  own?: string;
  /** The kinds the driver may see on its own devices when restricted. */
  ownKinds?: ReadonlySet<CapabilityKind>;
};

// A machine's Running and finished settings, only where it may run one.
function cycleSettingsField(
  type: string,
  capabilities: readonly { kind: string }[],
  device: DeviceRow,
) {
  const cycleSettings = shownCycleSettings(
    type,
    capabilities,
    device.cycleSettings,
    device.cycle,
  );
  return cycleSettings ? { cycleSettings } : {};
}

// A machine's cycle, only while it has one (cycles.ts).
function cycleField(stored: DeviceRow["cycle"], type: string) {
  const cycle = shownCycle(stored, type);
  return cycle ? { cycle } : {};
}

/**
 * A device as one view sees it, or nothing when it sees none of it. A
 * client sees every device, one with no capabilities too, which the
 * household still names, places and removes. An app sees a device through
 * the kinds it may read, so it sees none of one that has no capabilities,
 * unless it's the driver that brings it, which sees all of it.
 */
export function viewOf(device: DeviceInfo, view: View = {}): DeviceInfo | null {
  const isOwn = view.own === device.driver;
  const whole = isOwn ? asRegistered(device) : device;
  const kinds = isOwn ? view.ownKinds : view.kinds;
  if (!kinds) return whole;
  const capabilities = whole.capabilities.filter((capability) =>
    kinds.has(capability.kind),
  );
  if (!capabilities.length) return null;
  // A cycle is told from what the plug draws, so only a view that may see
  // that sees it.
  const { cycle, cycleSettings, ...rest } = whole;
  return {
    ...rest,
    ...(kinds.has("power") && {
      ...(cycle && { cycle }),
      ...(cycleSettings && { cycleSettings }),
    }),
    capabilities,
  };
}

// A plug or a switch the household shows as a light is served as the light
// it powers: each of its switches as an on/off light, to every screen and
// to the apps that may read lights, whose commands the core turns into the
// switch's (devices.ts). Its driver still sees and switches its switches.
// One that has a light of its own keeps its switches as they are, so each
// part is still what it was, and none is served as what it isn't.
const onOffLight: LightFeatures = {
  brightness: false,
  colorTemperature: null,
  color: false,
};

/**
 * The kind the core keeps a capability as: a switch for one served as a
 * light, whose history and commands stay the switch's, and its own kind for
 * every other.
 */
export function storedKind(
  device: DeviceInfo,
  capability: Pick<CapabilityInfo, "kind">,
): CapabilityKind {
  return capability.kind === "light" && servesSwitchesAsLights(device)
    ? "switch"
    : capability.kind;
}

// A capability's features with what its kind has added since its driver
// registered it, such as a button's holds, until the driver does again:
// a driver that is not running may never register it again.
function featuresOf(capability: CapabilityRow) {
  const parsed = capabilityOf(capability.kind).features.safeParse(
    capability.features,
  );
  return parsed.success ? parsed.data : capability.features;
}

/**
 * Whether the core serves a stored capability. One of a kind this build
 * doesn't have, as one stored by a build that had it, is left out until its
 * driver registers it again, and so is a thermostat stored in the shape it
 * had before cooling and auto: its targets and modes mean something else
 * now, and only its driver can say what it has.
 */
export function isServedCapability(capability: {
  kind: string;
  features: unknown;
}): boolean {
  if (!isCapabilityKind(capability.kind)) return false;
  return (
    capability.kind !== "thermostat" ||
    thermostatFeatures.safeParse(capability.features).success
  );
}

/**
 * A device and its capabilities as the core keeps them, for whoever may see
 * all of it, its driver's words in a language, without those the core
 * doesn't serve (isServedCapability).
 */
function deviceInfo(
  device: DeviceRow,
  stored: CapabilityRow[],
  language: Language,
): DeviceInfo {
  const capabilities = stored.filter(isServedCapability);
  const ownType = ownDeviceType(device);
  const type = shownType(ownType, device.shownAs);
  // Only a plug or a switch offers a light (showAs).
  const asLights =
    type === "light" &&
    device.shownAs === "light" &&
    !capabilities.some((each) => each.kind === "light");
  return {
    id: device.id,
    name: device.name ?? device.driverName,
    driver: device.driver,
    manufacturer: device.manufacturer,
    model: device.model,
    roomId: device.roomId,
    driverName: device.driverName,
    type,
    // Only a choice in effect: one that no longer fits is kept, not served.
    shownAs: type === device.shownAs ? type : null,
    ownType,
    // Said only of one the household left out of its room's summaries.
    ...(device.inRoomSummaries ? {} : { inRoomSummaries: false as const }),
    availability: device.availability,
    lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
    firmware: device.firmware,
    ...cycleField(device.cycle, type),
    ...cycleSettingsField(type, capabilities, device),
    probe: device.probe,
    identify: device.identify,
    battery: device.battery,
    batteryLow: device.batteryLow,
    leftAt: device.leftAt?.toISOString() ?? null,
    problem: device.problem ? pickProblem(device.problem, language) : null,
    capabilities: capabilities
      .sort((a, b) => a.position - b.position)
      .map(
        (capability) =>
          ({
            id: capability.id,
            ...(asLights && capability.kind === "switch"
              ? { kind: "light", features: onOffLight }
              : { kind: capability.kind, features: featuresOf(capability) }),
            state: shownState(capability),
            observed: capability.observed,
            desired: capability.desired,
            sync: capability.sync,
            setBy: capability.setBy,
            changedAt: capability.changedAt?.toISOString() ?? null,
            ...(capability.kind === "sensor" && {
              reportedAt: capability.reportedAt?.toISOString() ?? null,
            }),
            readingError: capability.readingError,
          }) as CapabilityInfo,
      ),
  };
}
