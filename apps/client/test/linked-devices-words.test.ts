import { homeClock } from "@meetsanctum/app-sdk/clock";
import type { ClientInfo } from "@meetsanctum/auth-protocol";
import { describe, expect, it } from "vitest";

import {
  lastSeenFact,
  listSeenText,
  seenText,
} from "../src/linked-devices-words";

const clock = homeClock({ timeZone: "UTC" });
const now = new Date("2026-10-28T12:00:00Z");
const tablet: ClientInfo = {
  id: "tablet",
  name: "Kitchen tablet",
  kind: "shared",
  platform: "web",
  transport: "pinned",
  address: null,
  personId: null,
  createdAt: "2026-10-28T11:50:00Z",
  lastSeenAt: null,
  connectedSince: null,
  current: false,
  reduceEffects: false,
  reduceMotion: false,
  bigLightsSwitch: false,
};

describe("a client's detail", () => {
  it.each([
    [null, "Never seen"],
    ["2026-10-28T11:59:00Z", "Seen just now"],
    ["2026-10-28T11:35:00Z", "Seen 25 minutes ago"],
    ["2026-10-28T10:30:00Z", "Seen an hour ago"],
    ["2026-10-28T03:00:00Z", "Seen 9 hours ago"],
  ])("says when it was last seen (%s)", (lastSeenAt, text) => {
    expect(seenText(clock, lastSeenAt, now)).toBe(text);
  });

  it("uses the home's date for a device last seen more than a day ago", () => {
    const zurich = homeClock({ timeZone: "Europe/Zurich" });
    expect(
      seenText(
        zurich,
        "2026-10-27T23:30:00Z",
        new Date("2026-10-29T12:00:00Z"),
      ),
    ).toBe("Seen on 28 Oct");
  });

  it.each([
    [{}, "Never seen"],
    [{ lastSeenAt: "2026-10-28T03:00:00Z" }, "Seen today"],
    [{ connectedSince: "2026-10-27T03:00:00Z" }, "Seen today"],
    [{ current: true }, "Seen today"],
    [{ lastSeenAt: "2026-10-27T23:00:00Z" }, "Seen yesterday"],
    [{ lastSeenAt: "2026-10-24T09:00:00Z" }, "Seen on 24 Oct"],
  ] as const)(
    "says in its line the day it was last seen (%o)",
    (changes, text) => {
      expect(listSeenText(clock, { ...tablet, ...changes }, now)).toBe(text);
    },
  );

  it.each([
    [{}, "Never"],
    [{ current: true }, "Now"],
    [{ connectedSince: "2026-10-28T03:00:00Z" }, "Now"],
    [{ lastSeenAt: "2026-10-28T11:59:00Z" }, "Just now"],
    [{ lastSeenAt: "2026-10-28T11:35:00Z" }, "25 minutes ago"],
    [{ lastSeenAt: "2026-10-28T10:30:00Z" }, "An hour ago"],
    [{ lastSeenAt: "2026-10-28T03:00:00Z" }, "9 hours ago"],
    [{ lastSeenAt: "2026-10-26T09:00:00Z" }, "26 Oct"],
  ] as const)("counts back from now in its Details (%o)", (changes, text) => {
    expect(lastSeenFact(clock, { ...tablet, ...changes }, now)).toBe(text);
  });
});
