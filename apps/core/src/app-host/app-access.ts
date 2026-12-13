import {
  capabilityKinds,
  controlPermission,
  entityReadPermission,
  peopleReadPermission,
  outsideReadPermission,
  placesLocationPermission,
  placesReadPermission,
  readPermission,
  registerPermission,
  standardEntityTypes,
  type CoreEventName,
} from "@meetsanctum/app-sdk";

/**
 * What an app sees of the home's devices: the kinds it may read, and, for a
 * driver, the devices it brings, whole.
 */
export function deviceViewOf(appId: string, permissions: readonly string[]) {
  return {
    kinds: deviceKinds(permissions).reads,
    ...(permissions.includes(registerPermission) ? { own: appId } : {}),
  };
}

/** The capability kinds an app may read and control. Controlling a kind includes reading it. */
export function deviceKinds(permissions: readonly string[]) {
  const controls = new Set(
    capabilityKinds.filter((kind) =>
      permissions.includes(controlPermission(kind)),
    ),
  );
  const reads = new Set(
    capabilityKinds.filter(
      (kind) =>
        controls.has(kind) || permissions.includes(readPermission(kind)),
    ),
  );
  return { reads, controls };
}

/** The standard entity types an app may read. */
export function entityTypes(permissions: readonly string[]) {
  return standardEntityTypes
    .map((type) => type.id)
    .filter((type) => permissions.includes(entityReadPermission(type)));
}

// Why an app may not follow one of the core's events (events-for-apps.ts), or
// null when it may read what the event is about: a driver hears of its own
// devices.
export function followRefusal(
  name: CoreEventName,
  permissions: readonly string[],
) {
  const [noun] = name.split(".");
  const { reads } = deviceKinds(permissions);
  if (name === "device.pressed" && !reads.has("button")) {
    return `does not hold ${readPermission("button")}`;
  }
  if (
    noun === "device" &&
    reads.size === 0 &&
    !permissions.includes(registerPermission)
  ) {
    return "holds no devices.read: permission";
  }
  if (noun === "place" && !permissions.includes(placesReadPermission)) {
    return `does not hold ${placesReadPermission}`;
  }
  if (noun === "location" && !permissions.includes(placesLocationPermission)) {
    return `does not hold ${placesLocationPermission}`;
  }
  if (noun === "outside" && !permissions.includes(outsideReadPermission)) {
    return `does not hold ${outsideReadPermission}`;
  }
  if (noun === "person" && !permissions.includes(peopleReadPermission)) {
    return `does not hold ${peopleReadPermission}`;
  }
  // About the app itself, its permissions or its settings.
  if (noun === "permissions" || noun === "settings") {
    return null;
  }
  if (noun === "entity" && entityTypes(permissions).length === 0) {
    return "holds no entities.read: permission for a standard type";
  }
  return null;
}
