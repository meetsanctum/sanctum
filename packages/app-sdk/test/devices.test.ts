import { describe, expect, it } from "vitest";

import {
  attentionOf,
  button,
  capabilities,
  capabilityOf,
  deviceFirmware,
  devicePress,
  deviceRegistration,
  deviceRelease,
  deviceReport,
  knownParts,
  light,
  lightMove,
  hasLowBattery,
  lowBattery,
  lowCharge,
  maintenanceOf,
  onBattery,
  pressParts,
  switchCapability,
  type CapabilityInfo,
  type DeviceInfo,
  type FirmwareInfo,
} from "../src/index.js";

// The capability contract: the same state and commands whatever driver
// brings a device.

describe("lights", () => {
  it("report their state in one shape", () => {
    expect(
      light.state.parse({
        on: true,
        brightness: 40,
        colorMode: "temperature",
        colorTemperature: 370,
      }),
    ).toEqual({
      on: true,
      brightness: 40,
      colorMode: "temperature",
      colorTemperature: 370,
    });
    // A driver that names fields its own way is refused.
    expect(light.state.safeParse({ isOn: true }).success).toBe(false);
    expect(light.state.safeParse({ on: true, brightness: 101 }).success).toBe(
      false,
    );
  });

  it("take commands that ask for state", () => {
    expect(
      light.desired(light.command.parse({ on: true, brightness: 60 })),
    ).toEqual({
      on: true,
      brightness: 60,
    });
    expect(
      light.desired(light.command.parse({ colorTemperature: 300 })),
    ).toEqual({
      colorMode: "temperature",
      colorTemperature: 300,
    });
    expect(
      light.desired(light.command.parse({ hue: 120, saturation: 80 })),
    ).toEqual({
      colorMode: "color",
      hue: 120,
      saturation: 80,
    });
  });

  it("refuse commands that ask for nothing or for two colours at once", () => {
    for (const command of [
      {},
      { transitionSeconds: 2 },
      { hue: 120 },
      { hue: 120, saturation: 80, colorTemperature: 300 },
      { on: true, colour: "red" },
    ]) {
      expect(light.command.safeParse(command).success).toBe(false);
    }
  });

  it("carry out only what their features allow", () => {
    const plain = light.features.parse({});
    const tunable = light.features.parse({
      brightness: true,
      colorTemperature: { min: 153, max: 500 },
    });

    expect(light.supports(plain, { on: true })).toBe(true);
    // Dimming to nothing turns any light off.
    expect(light.supports(plain, { brightness: 0 })).toBe(true);
    expect(light.supports(plain, { brightness: 40 })).toBe(false);
    expect(light.supports(tunable, { brightness: 40 })).toBe(true);
    expect(light.supports(tunable, { colorTemperature: 300 })).toBe(true);
    expect(light.supports(tunable, { colorTemperature: 600 })).toBe(false);
    expect(light.supports(tunable, { hue: 120, saturation: 80 })).toBe(false);
  });
});

describe("switches", () => {
  it("are on or off", () => {
    expect(switchCapability.state.parse({ on: false })).toEqual({ on: false });
    expect(switchCapability.desired({ on: true })).toEqual({ on: true });
    expect(
      switchCapability.command.safeParse({ on: true, brightness: 1 }).success,
    ).toBe(false);
  });
});

describe("buttons", () => {
  it("declare their press actions, each once", () => {
    expect(
      button.features.parse({ actions: ["single", "double", "on_press"] }),
    ).toEqual({ actions: ["single", "double", "on_press"], holds: [] });
    for (const actions of [[], ["single", "single"], ["two words"], [""]]) {
      expect(button.features.safeParse({ actions }).success).toBe(false);
    }
  });

  it("say which of their actions are holds, which last until their release", () => {
    expect(
      button.features.parse({
        actions: ["up_press", "up_hold"],
        holds: ["up_hold"],
      }),
    ).toEqual({ actions: ["up_press", "up_hold"], holds: ["up_hold"] });
    expect(
      button.features.safeParse({ actions: ["single"], holds: ["hold"] })
        .success,
    ).toBe(false);
    expect(
      deviceRelease.parse({ key: "0x0017880104e45724", capability: "button" }),
    ).toEqual({ key: "0x0017880104e45724", capability: "button" });
    expect(
      deviceRelease.safeParse({
        key: "remote",
        capability: "button",
        action: "hold",
      }).success,
    ).toBe(false);
  });

  it("name the button and the press of each action", () => {
    expect(pressParts("up_hold")).toEqual({ button: "up", press: "hold" });
    expect(pressParts("button_1_double")).toEqual({
      button: "button_1",
      press: "double",
    });
    expect(pressParts("single")).toEqual({ button: null, press: "single" });
    expect(pressParts("brightness_move_up")).toEqual({
      button: null,
      press: "brightness_move_up",
    });
    expect(pressParts("on_press")).toEqual({ button: "on", press: "press" });
  });

  it("take a press word before press as one press, as ESPHome names them", () => {
    for (const action of ["double_press", "triple_press", "long_press"]) {
      expect(pressParts(action)).toEqual({ button: null, press: action });
    }
    expect(pressParts("up_long_press")).toEqual({
      button: "up",
      press: "long_press",
    });
    expect(pressParts("press_press")).toEqual({
      button: "press",
      press: "press",
    });
  });

  it("have no state and take no commands", () => {
    expect(button.state.safeParse({ action: "single" }).success).toBe(false);
    expect(button.command.safeParse({ on: true }).success).toBe(false);
    expect(capabilityOf("button").supports({ actions: ["single"] }, {})).toBe(
      false,
    );
  });

  it("are pressed by one of their actions, by the driver's key", () => {
    expect(
      devicePress.parse({
        key: "0x00158d0003c4d5e6",
        capability: "button",
        action: "single",
      }),
    ).toEqual({
      key: "0x00158d0003c4d5e6",
      capability: "button",
      action: "single",
    });
    expect(
      devicePress.safeParse({ key: "remote", capability: "button" }).success,
    ).toBe(false);
  });
});

describe("every capability kind", () => {
  it.each(Object.values(capabilities))(
    "$kind has a tier and says whether shared clients may use it",
    (capability) => {
      expect([
        "read",
        "write",
        "destructive",
        "irreversible-external",
      ]).toContain(capability.tier);
    },
  );
});

describe("what a driver says of firmware", () => {
  it("has progress only while an update is under way", () => {
    expect(
      deviceFirmware.parse({ key: "lamp", state: "updating", progress: 34.5 }),
    ).toEqual({
      key: "lamp",
      state: "updating",
      progress: 34.5,
      remainingSeconds: null,
      problem: null,
    });
    expect(
      deviceFirmware.safeParse({ key: "lamp", state: "current", progress: 100 })
        .success,
    ).toBe(false);
    expect(
      deviceFirmware.safeParse({
        key: "lamp",
        state: "updating",
        progress: 101,
      }).success,
    ).toBe(false);
  });
});

describe("registering a device", () => {
  it("names it by the driver's own key and lists its capabilities", () => {
    expect(
      deviceRegistration.parse({
        key: "0x00158d0001a2b3c4",
        name: "Kitchen lamp",
        type: "light",
        capabilities: [{ id: "light", kind: "light" }],
      }),
    ).toEqual({
      key: "0x00158d0001a2b3c4",
      name: "Kitchen lamp",
      manufacturer: null,
      model: null,
      type: "light",
      shownAs: null,
      capabilities: [
        {
          id: "light",
          kind: "light",
          features: { brightness: false, colorTemperature: null, color: false },
        },
      ],
      // Nothing known of its firmware, and it cannot be asked how it is.
      firmware: null,
      probe: false,
      identify: false,
    });
  });

  it("says what the device is, as a type a driver may say", () => {
    const plug = {
      key: "plug",
      name: "Relay",
      capabilities: [{ id: "power", kind: "switch" }],
    };
    expect(deviceRegistration.parse({ ...plug, type: "plug" }).type).toBe(
      "plug",
    );
    // A type is required, one this version has, and not one only the
    // household chooses.
    expect(deviceRegistration.safeParse(plug).success).toBe(false);
    for (const type of [
      null,
      "curtain",
      "door",
      "window",
      "",
      "Plug",
      "smart plug",
      7,
    ]) {
      expect(
        deviceRegistration.safeParse({ ...plug, type }).success,
        String(type),
      ).toBe(false);
    }
  });

  it("may say what a new device starts shown as, one its type lists", () => {
    const box = {
      key: "box",
      name: "Living Room",
      type: "media-player",
      capabilities: [
        {
          id: "media",
          kind: "media",
          features: { playback: ["play", "pause"], volume: null },
        },
      ],
    };
    expect(deviceRegistration.parse(box).shownAs).toBeNull();
    expect(deviceRegistration.parse({ ...box, shownAs: "tv" }).shownAs).toBe(
      "tv",
    );
    expect(
      deviceRegistration.parse({ ...box, shownAs: "speaker" }).shownAs,
    ).toBe("speaker");
    // Not one its type doesn't list, nor its own, nor one there is none of.
    for (const shownAs of ["door", "media-player", "radio", ""]) {
      expect(
        deviceRegistration.safeParse({ ...box, shownAs }).success,
        shownAs,
      ).toBe(false);
    }
  });

  it("says what its firmware is, and only with whether it can be updated", () => {
    const lamp = {
      key: "lamp",
      name: "Kitchen lamp",
      type: "light",
      capabilities: [{ id: "light", kind: "light" }],
    };
    expect(
      deviceRegistration.parse({
        ...lamp,
        firmware: { version: "1.126.9", updatable: true },
        probe: true,
        identify: false,
      }),
    ).toMatchObject({
      firmware: { version: "1.126.9", updatable: true, sleeps: false },
      probe: true,
      identify: false,
    });
    expect(
      deviceRegistration.parse({ ...lamp, firmware: { updatable: false } })
        .firmware,
    ).toEqual({ version: null, updatable: false, sleeps: false });
    expect(
      deviceRegistration.safeParse({ ...lamp, firmware: { version: "1.0" } })
        .success,
    ).toBe(false);
  });

  it("takes a button with the actions it declares, and none without", () => {
    const remote = {
      key: "remote",
      name: "Wireless mini switch",
      type: "button",
    };
    expect(
      deviceRegistration.parse({
        ...remote,
        capabilities: [
          { id: "button", kind: "button", features: { actions: ["single"] } },
        ],
      }).capabilities,
    ).toEqual([
      {
        id: "button",
        kind: "button",
        features: { actions: ["single"], holds: [] },
      },
    ]);
    expect(
      deviceRegistration.safeParse({
        ...remote,
        capabilities: [{ id: "button", kind: "button" }],
      }).success,
    ).toBe(false);
  });

  it("takes a device with no capabilities, one Sanctum cannot use", () => {
    expect(
      deviceRegistration.parse({
        key: "purifier",
        name: "Air purifier",
        type: "unknown",
        capabilities: [],
      }).capabilities,
    ).toEqual([]);
  });

  it("refuses unknown kinds and repeated ids", () => {
    const device = { key: "plug", name: "Plug", type: "switch" };
    for (const capabilities of [
      [{ id: "power", kind: "outlet" }],
      [
        { id: "l1", kind: "switch" },
        { id: "l1", kind: "switch" },
      ],
    ]) {
      expect(
        deviceRegistration.safeParse({ ...device, capabilities }).success,
      ).toBe(false);
    }
  });
});

describe("reporting a device", () => {
  it("says whether it answers, what it reported, or both", () => {
    expect(
      deviceReport.safeParse({ key: "plug", availability: "offline" }).success,
    ).toBe(true);
    expect(
      deviceReport.safeParse({ key: "plug", states: { power: { on: true } } })
        .success,
    ).toBe(true);
    expect(deviceReport.safeParse({ key: "plug" }).success).toBe(false);
  });
});

describe("what needs attention", () => {
  const plug: DeviceInfo = {
    id: "plug",
    name: "Hall plug",
    driver: "sanctum.zigbee",
    manufacturer: null,
    model: null,
    roomId: "hall",
    driverName: "TRADFRI control outlet",
    type: "plug",
    availability: "online",
    lastSeenAt: null,
    capabilities: [],
    firmware: null,
    probe: true,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    ownType: "plug",
    leftAt: null,
    problem: null,
  };

  it("is nothing for a device that answers, in a room", () => {
    expect(attentionOf(plug, true)).toEqual([]);
  });

  it("puts the most pressing first, and leaves a low battery to upkeep", () => {
    expect(
      attentionOf(
        { ...plug, availability: "offline", battery: 8, roomId: null },
        true,
      ),
    ).toEqual(["offline", "room"]);
    expect(attentionOf({ ...plug, battery: 8 }, true)).toEqual([]);
  });

  it("says only that one its network no longer has left", () => {
    expect(
      attentionOf(
        {
          ...plug,
          availability: "offline",
          battery: 5,
          roomId: null,
          leftAt: "2026-10-31T12:00:00.000Z",
        },
        true,
      ),
    ).toEqual(["left"]);
  });

  it("puts what its driver says is wrong after left and before offline", () => {
    const problem = {
      id: "keyMismatch",
      words: "Its key doesn't match",
      repair: null,
    };
    expect(
      attentionOf(
        { ...plug, availability: "offline", roomId: null, problem },
        true,
      ),
    ).toEqual(["problem", "offline", "room"]);
    expect(
      attentionOf(
        { ...plug, problem, leftAt: "2026-10-31T12:00:00.000Z" },
        true,
      ),
    ).toEqual(["left"]);
  });

  it("asks for a room only once the home has rooms", () => {
    expect(attentionOf({ ...plug, roomId: null }, false)).toEqual([]);
    expect(attentionOf({ ...plug, roomId: null }, true)).toEqual(["room"]);
  });

  it("never counts a device that sleeps as offline", () => {
    expect(attentionOf({ ...plug, availability: "unknown" }, true)).toEqual([]);
  });

  describe("for what stays on", () => {
    const switchPart = (on: boolean | null): CapabilityInfo => ({
      id: "switch",
      kind: "switch",
      features: {},
      state: on === null ? null : { on },
      observed: on === null ? null : { on },
      desired: null,
      sync: "synced",
      setBy: null,
      changedAt: null,
      readingError: false,
    });
    const fridge = (on: boolean | null): DeviceInfo => ({
      ...plug,
      type: "fridge",
      shownAs: "fridge",
      capabilities: [switchPart(on)],
    });

    it("says it is off, after offline and before a room", () => {
      expect(attentionOf({ ...fridge(false), roomId: null }, true)).toEqual([
        "off",
        "room",
      ]);
      expect(attentionOf(fridge(true), true)).toEqual([]);
    });

    it("says nothing of its switch while it is offline or hasn't said", () => {
      expect(
        attentionOf({ ...fridge(false), availability: "offline" }, true),
      ).toEqual(["offline"]);
      expect(attentionOf(fridge(null), true)).toEqual([]);
    });

    it("is nothing for a plug that is off, or an appliance that may be", () => {
      expect(
        attentionOf({ ...fridge(false), type: "plug", shownAs: null }, true),
      ).toEqual([]);
      expect(
        attentionOf({ ...fridge(false), type: "fan", shownAs: "fan" }, true),
      ).toEqual([]);
    });
  });
});

describe("a light's move", () => {
  it("goes up or down at a rate, or stops, and asks for no state", () => {
    expect(lightMove.parse({ move: "up", percentPerSecond: 25 })).toEqual({
      move: "up",
      percentPerSecond: 25,
    });
    expect(lightMove.parse({ move: "stop" })).toEqual({ move: "stop" });
    for (const move of [
      { move: "up" },
      { move: "down", percentPerSecond: 0 },
      { move: "stop", percentPerSecond: 25 },
      { move: "sideways", percentPerSecond: 25 },
    ]) {
      expect(lightMove.safeParse(move).success, JSON.stringify(move)).toBe(
        false,
      );
    }
  });
});

describe("what a device needs from the household", () => {
  const now = Date.parse("2026-10-31T12:00:00Z");
  const hoursAgo = (hours: number) =>
    new Date(now - hours * 60 * 60_000).toISOString();
  const firmware = (changes: Partial<FirmwareInfo> = {}): FirmwareInfo => ({
    version: "1.0",
    updatable: true,
    sleeps: false,
    state: "current",
    progress: null,
    remainingSeconds: null,
    problem: null,
    checkedAt: null,
    startedAt: null,
    endedAt: null,
    ...changes,
  });
  const remote = {
    availability: "online" as const,
    lastSeenAt: hoursAgo(1),
    battery: 64,
    batteryLow: null,
    firmware: firmware({ updatable: false, sleeps: true }),
  };
  const unsaid = { battery: null, batteryLow: null };

  it("is on a battery once it says its charge or whether its battery is low, or its driver says it sleeps", () => {
    expect(onBattery(remote)).toBe(true);
    expect(onBattery({ ...unsaid, firmware: remote.firmware })).toBe(true);
    expect(onBattery({ ...unsaid, firmware: firmware() })).toBe(false);
    expect(onBattery({ ...unsaid, firmware: null })).toBe(false);
    // Its word alone, and still once its battery is no longer low.
    expect(onBattery({ battery: null, batteryLow: true, firmware: null })).toBe(
      true,
    );
    expect(
      onBattery({ battery: null, batteryLow: false, firmware: null }),
    ).toBe(true);
  });

  it("goes quiet on its battery after it said its battery was no longer low", () => {
    expect(
      maintenanceOf(
        {
          availability: "unknown",
          lastSeenAt: hoursAgo(48),
          battery: null,
          batteryLow: false,
          firmware: null,
        },
        now,
      ),
    ).toBe("quiet");
  });

  it("has a low battery under 10%", () => {
    expect(lowBattery).toBe(10);
    expect(maintenanceOf({ ...remote, battery: 10 }, now)).toBeNull();
    expect(maintenanceOf({ ...remote, battery: 9 }, now)).toBe("battery");
  });

  it("has a low battery once the device says so, at any charge or none", () => {
    expect(hasLowBattery({ battery: 63, batteryLow: true })).toBe(true);
    expect(hasLowBattery({ battery: null, batteryLow: true })).toBe(true);
    expect(hasLowBattery({ battery: 63, batteryLow: false })).toBe(false);
    expect(hasLowBattery(unsaid)).toBe(false);
    expect(maintenanceOf({ ...remote, batteryLow: true }, now)).toBe("battery");
    expect(
      maintenanceOf({ ...remote, battery: null, batteryLow: true }, now),
    ).toBe("battery");
  });

  it("says a low battery's charge only while the charge itself is low", () => {
    expect(lowCharge({ battery: 9 })).toBe(9);
    expect(lowCharge({ battery: 63 })).toBeUndefined();
    expect(lowCharge({ battery: null })).toBeUndefined();
  });

  it("is quiet once nothing knows whether it answers and it has said nothing for a day", () => {
    const unknown = { ...remote, availability: "unknown" as const };
    expect(maintenanceOf({ ...unknown, lastSeenAt: hoursAgo(25) }, now)).toBe(
      "quiet",
    );
    // Quiet comes before its low charge, which it said before it went quiet.
    expect(
      maintenanceOf({ ...unknown, battery: 6, lastSeenAt: hoursAgo(25) }, now),
    ).toBe("quiet");
    // Not for a day yet, never heard from at all, or still answering.
    expect(maintenanceOf({ ...unknown, lastSeenAt: hoursAgo(20) }, now)).toBe(
      null,
    );
    expect(maintenanceOf({ ...unknown, lastSeenAt: null }, now)).toBeNull();
    expect(
      maintenanceOf({ ...remote, lastSeenAt: hoursAgo(48) }, now),
    ).toBeNull();
    // A device on mains that went quiet is offline, not this.
    expect(
      maintenanceOf(
        {
          availability: "unknown",
          lastSeenAt: hoursAgo(48),
          ...unsaid,
          firmware: firmware(),
        },
        now,
      ),
    ).toBeNull();
  });

  it("needs an update while one is to start, under way, waiting or didn't finish", () => {
    const light = {
      availability: "online" as const,
      lastSeenAt: hoursAgo(0),
      ...unsaid,
    };
    for (const state of [
      "available",
      "waiting",
      "updating",
      "failed",
    ] as const) {
      expect(
        maintenanceOf({ ...light, firmware: firmware({ state }) }, now),
      ).toBe("update");
    }
    expect(maintenanceOf({ ...light, firmware: firmware() }, now)).toBeNull();
    expect(
      maintenanceOf({ ...light, firmware: firmware({ state: null }) }, now),
    ).toBeNull();
    expect(maintenanceOf({ ...light, firmware: null }, now)).toBeNull();
  });
});

describe("a device from a core newer than this build", () => {
  const power: CapabilityInfo = {
    id: "power",
    kind: "switch",
    features: {},
    state: { on: true },
    observed: { on: true },
    desired: null,
    sync: "synced",
    setBy: null,
    changedAt: null,
    readingError: false,
  };
  // A kind this build has not heard of, as a later core might serve it.
  const valve = {
    ...power,
    id: "valve",
    kind: "valve",
  } as unknown as CapabilityInfo;
  const device = (capabilities: CapabilityInfo[]): DeviceInfo => ({
    id: "tap",
    name: "Garden tap",
    driver: "sanctum.example",
    manufacturer: null,
    model: null,
    roomId: null,
    driverName: "Tap",
    type: "plug",
    availability: "online",
    lastSeenAt: null,
    capabilities,
    firmware: null,
    probe: false,
    identify: false,
    battery: null,
    batteryLow: null,
    shownAs: null,
    ownType: "plug",
    leftAt: null,
    problem: null,
  });

  it("keeps the parts of the kinds it knows and skips the others", () => {
    const tap = device([valve, power]);
    expect(knownParts(tap)).toEqual({ ...tap, capabilities: [power] });
  });

  it("is left with no parts when it knows none of them", () => {
    expect(knownParts(device([valve])).capabilities).toEqual([]);
  });

  it("is the same device when it knows every part", () => {
    const tap = device([power]);
    expect(knownParts(tap)).toBe(tap);
  });
});
