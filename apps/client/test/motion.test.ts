import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { Tile } from "@meetsanctum/ui-sdk";
import { describe, expect, it } from "vitest";

import { motionText, placeMotionText } from "../src/motion";

// The device's own zone, which the expectations here are worked out in.
const clock = homeClock();

// What motion sensors say: words on a tile and in a room's line, and where in
// the home there is motion now.

const minute = 60_000;
// 15:00 where the tests run, so the day and yesterday are local.
const now = new Date(2026, 9, 31, 15, 0).getTime();
const ago = (ms: number) => new Date(now - ms).toISOString();

function sensor(
  roomId: string | null,
  motion: Tile["motion"],
  disabled = false,
): Tile {
  return {
    key: `${roomId}/occupancy`,
    deviceId: String(roomId),
    capabilityId: "occupancy",
    kind: "motion",
    roomId,
    name: `${roomId} motion sensor`,
    status: "",
    on: motion?.motion ?? false,
    look: "off",
    dims: false,
    disabled,
    motion,
  };
}

describe("a motion sensor's words", () => {
  it("count the home's days, not the device's", () => {
    const zurich = homeClock({ timeZone: "Europe/Zurich" });
    const newYork = homeClock({ timeZone: "America/New_York" });
    // 10:00 in New York and 15:00 in Zurich; quiet since 00:30 in Zurich,
    // 19:30 the day before in New York.
    const at = Date.parse("2026-10-31T14:00:00Z");
    const since = "2026-10-30T23:30:00Z";
    expect(motionText(zurich, false, since, at)).toBe("Quiet since 00:30");
    expect(motionText(newYork, false, since, at)).toBe("Quiet since yesterday");
    expect(motionText(zurich, false, "2026-10-28T09:00:00Z", at)).toBe(
      "Quiet since 28 Oct",
    );
  });

  it("say Motion now, or how long it has been quiet", () => {
    expect(motionText(clock, true, ago(5 * minute), now)).toBe("Motion now");
    expect(motionText(clock, false, ago(30_000), now)).toBe("Quiet");
    expect(motionText(clock, false, ago(12 * minute + 30_000), now)).toBe(
      "Quiet for 12 min",
    );
    expect(motionText(clock, false, ago(59 * minute), now)).toBe(
      "Quiet for 59 min",
    );
  });

  it("say since when from an hour, then yesterday, then the date", () => {
    expect(
      motionText(clock, false, new Date(2026, 9, 31, 14, 5).toISOString(), now),
    ).toBe("Quiet for 55 min");
    expect(
      motionText(clock, false, new Date(2026, 9, 31, 13, 5).toISOString(), now),
    ).toBe("Quiet since 13:05");
    expect(
      motionText(
        clock,
        false,
        new Date(2026, 9, 30, 23, 50).toISOString(),
        now,
      ),
    ).toBe("Quiet since yesterday");
    expect(
      motionText(clock, false, new Date(2026, 9, 28, 9, 0).toISOString(), now),
    ).toBe("Quiet since 28 Oct");
  });

  it("say only Quiet when it is not known since when", () => {
    expect(motionText(clock, false, null, now)).toBe("Quiet");
  });
});

describe("a room's motion", () => {
  it("is motion while any of its sensors that answers sees it", () => {
    expect(
      placeMotionText(
        clock,
        [
          sensor("office", { motion: false, changedAt: ago(3 * minute) }),
          sensor("office", { motion: true, changedAt: ago(minute) }),
        ],
        now,
      ),
    ).toBe("Motion now");
  });

  it("is quiet since the last of them went quiet, offline ones left out", () => {
    expect(
      placeMotionText(
        clock,
        [
          sensor("office", { motion: false, changedAt: ago(40 * minute) }),
          sensor("office", { motion: false, changedAt: ago(3 * minute) }),
          sensor("office", { motion: true, changedAt: ago(minute) }, true),
        ],
        now,
      ),
    ).toBe("Quiet for 3 min");
  });

  it("is Quiet while one of them has not said when it went quiet", () => {
    expect(
      placeMotionText(
        clock,
        [
          sensor("office", { motion: false, changedAt: ago(40 * minute) }),
          sensor("office", { motion: false, changedAt: null }),
        ],
        now,
      ),
    ).toBe("Quiet");
  });

  it("is nothing while none answers", () => {
    expect(
      placeMotionText(clock, [sensor("office", undefined)], now),
    ).toBeNull();
    expect(placeMotionText(clock, [], now)).toBeNull();
  });
});
