import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { DeviceInfo, JoinedDevice } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { stageText } from "../src/add-devices-cards";
import { countdown } from "../src/add-devices-joining";
import { deviceDetail, deviceStatus } from "../src/device-line";
import { light, now, office, remote } from "./settings-devices-fixtures";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

// How Settings → Devices words a device's line and adding devices.

describe("a device's line", () => {
  it("names its room, what its driver calls it and whether it is offline", () => {
    expect(deviceDetail("en", light("a", "Desk lamp"), [office])).toBe(
      "No room · Hue Essential White and Color Ambiance A60",
    );
    expect(
      deviceDetail(
        "en",
        light("a", "Hue Essential White and Color Ambiance A60", {
          roomId: "office",
          availability: "offline",
        }),
        [office],
      ),
    ).toBe("Office · Offline");
  });

  it("says a sensor left out of its room's summaries isn't counting for it", () => {
    const pipe = light("pipe", "Heating Flow", {
      type: "sensor",
      inRoomSummaries: false,
    });
    expect(deviceDetail("en", { ...pipe, roomId: office.id }, [office])).toBe(
      "Office · Hue Essential White and Color Ambiance A60 · Not counting for Office",
    );
    expect(deviceDetail("en", pipe, [office])).toBe(
      "No room · Hue Essential White and Color Ambiance A60 · Not counting for Environment",
    );
  });

  it("says a battery's charge, and leads with a low one unless an update has news", () => {
    expect(deviceDetail("en", { ...remote, battery: 64 }, [office])).toBe(
      "Office · Wireless mini switch · Battery 64%",
    );
    const low = { ...remote, battery: 8 };
    expect(deviceDetail("en", low, [office])).toBe(
      "Office · Wireless mini switch",
    );
    expect(deviceStatus(clock, low, null, now)).toEqual({
      text: "Battery low, 8%: replace it soon",
      tone: "problem",
    });
    const updating = { text: "Updating, 40%", tone: "busy" } as const;
    expect(deviceStatus(clock, low, updating, now)).toBe(updating);
    // The device says its battery is low: its charge stays on its line.
    const flagged = { ...remote, battery: 63, batteryLow: true };
    expect(deviceDetail("en", flagged, [office])).toBe(
      "Office · Wireless mini switch · Battery 63%",
    );
    expect(deviceStatus(clock, flagged, null, now)).toEqual({
      text: "Battery low: replace it soon",
      tone: "problem",
    });
    expect(
      deviceStatus(clock, { ...flagged, battery: null }, null, now),
    ).toEqual({
      text: "Battery low: replace it soon",
      tone: "problem",
    });
    expect(deviceStatus(clock, remote, null, now)).toBeNull();
  });

  it("leads with a remote on a battery gone quiet, as Maintenance says it", () => {
    const quiet = {
      ...remote,
      battery: 6,
      availability: "unknown",
      lastSeenAt: "2026-10-27T09:10:00Z",
    } satisfies DeviceInfo;
    expect(deviceStatus(clock, quiet, null, now)).toEqual({
      text: "Not heard from since Tuesday: try a new battery",
      tone: "problem",
    });
    expect(deviceStatus(clock.inLanguage("de"), quiet, null, now)).toEqual({
      text: "Seit Dienstag nicht mehr gemeldet: Probier eine neue Batterie",
      tone: "problem",
    });
    // Not for a day yet: its low battery leads.
    expect(
      deviceStatus(
        clock,
        { ...quiet, lastSeenAt: "2026-10-31T01:00:00Z" },
        null,
        now,
      ),
    ).toEqual({ text: "Battery low, 6%: replace it soon", tone: "problem" });
  });

  it("leads with a device its network no longer has, instead of Offline", () => {
    const left = {
      ...remote,
      availability: "offline",
      battery: 8,
      leftAt: "2026-10-31T12:00:00.000Z",
      problem: null,
    } satisfies DeviceInfo;
    expect(deviceDetail("en", left, [office])).toBe(
      "Office · Wireless mini switch",
    );
    expect(
      deviceStatus(
        clock,
        left,
        { text: "Update available", tone: "plain" },
        now,
      ),
    ).toEqual({
      text: "Not paired any more: add it again or remove it",
      tone: "problem",
    });
  });

  it("leads with what its driver says is wrong, before its firmware's news", () => {
    const broken = {
      ...remote,
      problem: { id: "loose", words: "Its plug is loose", repair: null },
    } satisfies DeviceInfo;
    expect(
      deviceStatus(
        clock,
        broken,
        { text: "Update available", tone: "plain" },
        now,
      ),
    ).toEqual({ text: "Its plug is loose", tone: "problem" });
  });

  it("says a remote's press for a moment, by what it is called", () => {
    expect(deviceDetail("en", remote, [office], "single")).toBe(
      "Office · Wireless mini switch · Single press just now",
    );
    expect(deviceDetail("en", remote, [office], "up_hold")).toBe(
      "Office · Wireless mini switch · Up hold just now",
    );
  });
});

describe("adding devices' words", () => {
  const joined = (stage: JoinedDevice["stage"], known = false) =>
    ({
      driver: "sanctum.zigbee",
      key: "0x1",
      stage,
      description: null,
      deviceId: null,
      known,
      joinedAt: "2026-10-29T12:00:00Z",
    }) satisfies JoinedDevice;

  it("count down in minutes and seconds", () => {
    expect(countdown(240)).toBe("4:00");
    expect(countdown(65)).toBe("1:05");
  });

  it("say how far a device has come", () => {
    expect(stageText("en", joined("joined"))).toBe("Joining…");
    expect(stageText("en", joined("interviewing"))).toBe("Setting up…");
    expect(stageText("en", joined("ready"))).toBe("Ready");
    expect(stageText("en", joined("ready", true))).toBe("Joined again");
    expect(stageText("en", joined("unsupported"))).toBe(
      "Sanctum can't use this device",
    );
  });

  it("say that a device which joined has nothing Sanctum can use", () => {
    const purifier = { ...remote, type: "unknown" as const, capabilities: [] };
    expect(stageText("en", joined("ready"), purifier)).toBe(
      "Sanctum can't use this device",
    );
    expect(stageText("en", joined("ready", true), purifier)).toBe(
      "Sanctum can't use this device",
    );
    // One it can use is ready as before.
    expect(stageText("en", joined("ready"), remote)).toBe("Ready");
    expect(stageText("en", joined("interviewing"), purifier)).toBe(
      "Setting up…",
    );
  });
});
