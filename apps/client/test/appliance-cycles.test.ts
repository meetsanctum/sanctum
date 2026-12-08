import type { CapabilityInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { homeClock } from "@meetsanctum/app-sdk/clock";
import { describe, expect, it } from "vitest";

import { activityWords } from "../src/activity/entries";
import { finishedText } from "../src/device-page-words";
import { onCount, tilesOf } from "../src/device-tiles";
import { entry } from "./activity-fixtures";
import { device, light, places, plug } from "./device-tiles-fixtures";

// A washing machine, a dryer or a dishwasher on a plug that measures: its
// tile says Running and for how long, then Finished, then Not running, from
// the cycle the core tells; its page says when it finished, and Activity
// how long it ran.

const now = Date.parse("2026-12-08T14:42:00.000Z");
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();

const meter: CapabilityInfo = {
  id: "meter",
  kind: "power",
  features: { energy: false },
  state: { power: 1900 },
  observed: { power: 1900 },
  desired: null,
  sync: "synced",
  setBy: null,
  changedAt: null,
  readingError: false,
};

const machine = (
  fields: Partial<DeviceInfo> = {},
  on = true,
  measures = true,
): DeviceInfo => ({
  ...device("a", "Washing Machine", "living", [
    plug("power", on),
    ...(measures ? [meter] : []),
  ]),
  type: "washing-machine",
  shownAs: "washing-machine",
  ownType: "plug",
  ...fields,
});

const tileOf = (each: DeviceInfo) =>
  tilesOf("en", [each], places, new Map(), now)[0]!;

describe("a machine's tile", () => {
  it("is White and says how long it has run while running", () => {
    const tile = tileOf(
      machine({ cycle: { state: "running", since: ago(42) } }),
    );
    expect([tile.look, tile.status, tile.finishedAt]).toEqual([
      "on",
      "Running · 42 min",
      undefined,
    ]);
    expect(
      tileOf(machine({ cycle: { state: "running", since: ago(72) } })).status,
    ).toBe("Running · 1 h 12 min");
    expect(
      tileOf(machine({ cycle: { state: "running", since: ago(0) } })).status,
    ).toBe("Running");
  });

  it("says Finished, not White, with when for its page", () => {
    const since = ago(10);
    const tile = tileOf(machine({ cycle: { state: "finished", since } }));
    expect([tile.look, tile.status, tile.finishedAt]).toEqual([
      "off",
      "Finished",
      since,
    ]);
  });

  it("says Not running while its plug is on and it runs nothing", () => {
    const tile = tileOf(machine());
    expect([tile.look, tile.status]).toEqual(["off", "Not running"]);
  });

  it("says Off while its plug is off, whatever it last did", () => {
    const tile = tileOf(
      machine({ cycle: { state: "finished", since: ago(10) } }, false),
    );
    expect([tile.look, tile.status, tile.finishedAt]).toEqual([
      "off",
      "Off",
      undefined,
    ]);
  });

  it("says On, as any switch, on a plug that doesn't measure", () => {
    const tile = tileOf(machine({}, true, false));
    expect([tile.look, tile.status]).toEqual(["on", "On"]);
  });

  it("is a plain switch when the plug is shown as something without cycles", () => {
    const tile = tileOf(machine({ type: "fan", shownAs: "fan" }));
    expect([tile.look, tile.status]).toEqual(["on", "On"]);
  });

  it("counts as on only while it runs when its plug measures", () => {
    for (const cycle of [
      undefined,
      { state: "finished" as const, since: ago(10) },
      { state: "running" as const, since: ago(42) },
    ]) {
      const each = machine({ cycle });
      expect(onCount([tileOf(each)], [each])).toBe(
        cycle?.state === "running" ? 1 : 0,
      );
    }
    for (const each of [
      machine({}, true, false),
      machine({ type: "fan", shownAs: "fan" }),
    ]) {
      expect(onCount([tileOf(each)], [each])).toBe(1);
    }
  });

  it.each([
    { other: plug("other", false), on: false },
    { other: plug("other", true), on: true },
    { other: light({ on: true }), on: true },
  ])(
    "keeps separate switch states with another $other.kind control on: $on",
    ({ other, on }) => {
      const each = machine({
        capabilities: [plug("power", true), other, meter],
        cycle: { state: "running", since: ago(42) },
      });
      const tiles = tilesOf("en", [each], places, new Map(), now);
      expect([tiles[0]!.look, tiles[0]!.status]).toEqual(["on", "On"]);
      expect(tiles[1]!.on).toBe(on);
      expect(tiles.every((tile) => !tile.status?.startsWith("Running"))).toBe(
        true,
      );
      expect(onCount(tiles, [each])).toBe(on ? 2 : 1);
    },
  );

  it("says it in German", () => {
    const [tile] = tilesOf(
      "de",
      [machine({ cycle: { state: "running", since: ago(72) } })],
      places,
      new Map(),
      now,
    );
    expect(tile!.status).toBe("Läuft · 1 Std. 12 Min.");
  });
});

describe("when a machine finished, on its page", () => {
  const clock = homeClock({
    language: "en",
    timeZone: "UTC",
    hourCycle: "24h",
  });
  const de = homeClock({ language: "de", timeZone: "UTC", hourCycle: "24h" });

  it("says the time, and yesterday for the day before", () => {
    expect(finishedText(clock, "2026-12-08T14:32:00.000Z", new Date(now))).toBe(
      "Finished at 14:32",
    );
    expect(finishedText(clock, "2026-12-07T22:10:00.000Z", new Date(now))).toBe(
      "Finished yesterday at 22:10",
    );
    expect(finishedText(de, "2026-12-08T14:32:00.000Z", new Date(now))).toBe(
      "Um 14:32 fertig",
    );
  });
});

describe("a machine's Finished in Activity", () => {
  const clock = homeClock({
    language: "en",
    timeZone: "UTC",
    hourCycle: "24h",
  });
  const finished = entry({
    action: "device.finished",
    at: "2026-12-08T14:32:00.000Z",
    who: { kind: "device" },
    detail: { startedAt: "2026-12-08T13:20:00.000Z" },
    subject: {
      type: "device",
      id: "a",
      name: "Bathroom Washing Machine",
      gone: false,
    },
  });

  it("names the machine on Home and says how long it ran", () => {
    expect(activityWords("en", clock, finished, "home")).toMatchObject({
      title: "Bathroom Washing Machine finished",
      detail: "Ran for 1 h 12 min",
      problem: false,
    });
  });

  it("says Finished alone on its own page, and in German", () => {
    expect(activityWords("en", clock, finished, "device").title).toBe(
      "Finished",
    );
    expect(activityWords("de", clock, finished, "home")).toMatchObject({
      title: "Bathroom Washing Machine: Fertig",
      detail: "Lief 1 Std. 12 Min.",
    });
  });

  it("leaves out how long when it isn't known", () => {
    expect(
      activityWords("en", clock, { ...finished, detail: { startedAt: null } })
        .detail,
    ).toBe("");
  });
});

describe("a machine's Running and finished settings in Activity", () => {
  const clock = homeClock({
    language: "en",
    timeZone: "UTC",
    hourCycle: "24h",
  });
  const changed = entry({
    action: "device.update",
    detail: { cycleSettings: { finishForMs: 600_000 } },
    subject: {
      type: "device",
      id: "a",
      name: "Bathroom Washing Machine",
      gone: false,
    },
  });

  it("says they changed, and who changed them", () => {
    expect(activityWords("en", clock, changed, "home")).toMatchObject({
      title: "Changed Running and finished for Bathroom Washing Machine",
      detail: "Alex",
    });
    expect(activityWords("en", clock, changed, "device").title).toBe(
      "Changed Running and finished",
    );
    expect(activityWords("de", clock, changed, "home").title).toBe(
      "Bathroom Washing Machine: Läuft und fertig geändert",
    );
  });
});
