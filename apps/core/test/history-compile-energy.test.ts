import { and, eq, gte, sql } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";

import { openCoreDatabase } from "../src/database.js";
import { devices } from "../src/devices/schema.js";
import { createRollups } from "../src/history/compile.js";
import { countedFrom } from "../src/history/counter-baseline.js";
import { riseUps, samplesOf } from "../src/history/statistics.js";
import {
  historySeries,
  historyStates,
  historyStatistics,
} from "../src/history/schema.js";

const minute = 60_000;

it.each([9, 11 * 24 * 60 + 9])(
  "keeps a counter baseline across compilation and %i minutes offline",
  async (returnsAt) => {
    const folder = await mkdtemp(join(tmpdir(), "sanctum-history-"));
    onTestFinished(() => rm(folder, { recursive: true, force: true }));
    const { db, close } = openCoreDatabase(folder);
    onTestFinished(close);
    const start = Date.parse("2026-12-01T12:00:00Z");
    const at = (minutes: number) => new Date(start + minutes * minute);
    db.insert(devices)
      .values({
        id: "meter",
        driver: "sanctum.example",
        key: "meter",
        driverName: "Washer plug",
        availability: "online",
        createdAt: at(0),
        updatedAt: at(0),
      })
      .run();
    const { id: seriesId } = db
      .insert(historySeries)
      .values({ deviceId: "meter", capabilityId: "meter", kind: "power" })
      .returning()
      .get();
    db.insert(historyStates)
      .values([
        {
          seriesId,
          at: at(0),
          availability: "online",
          state: { power: 0, energy: 12.5 },
        },
        {
          seriesId,
          at: at(1),
          availability: "offline",
          state: { power: 0, energy: 12.5 },
        },
      ])
      .run();
    const rollups = createRollups(db);
    rollups.compile(at(5).getTime());
    // Clean up while offline too: the counter baseline must outlive retention.
    rollups.compile(at(returnsAt - 1).getTime());
    rollups.purge(at(returnsAt - 1).getTime());
    db.insert(historyStates)
      .values({
        seriesId,
        at: at(returnsAt),
        availability: "online",
        state: { power: 2000, energy: 13 },
      })
      .run();
    rollups.compile(at(returnsAt + 1).getTime());

    const rows = db
      .select()
      .from(historyStatistics)
      .where(
        and(
          eq(historyStatistics.seriesId, seriesId),
          eq(historyStatistics.period, "5m"),
          gte(historyStatistics.start, at(returnsAt - 4)),
        ),
      )
      .all();
    const energy = rows.find((row) => row.field === "energy")!;
    expect((energy.mean * energy.seconds) / 3600).toBeCloseTo(0.5, 6);
    expect(energy.seconds).toBe(60);
    expect(rows.find((row) => row.field === "power")).toMatchObject({
      mean: 2000,
      seconds: 60,
    });
  },
);

it("counts on from before a drop to zero compiled in an earlier 5 minutes", async () => {
  const folder = await mkdtemp(join(tmpdir(), "sanctum-history-"));
  onTestFinished(() => rm(folder, { recursive: true, force: true }));
  const { db, close } = openCoreDatabase(folder);
  onTestFinished(close);
  const start = Date.parse("2026-12-01T12:00:00Z");
  const at = (minutes: number) => new Date(start + minutes * minute);
  db.insert(devices)
    .values({
      id: "meter",
      driver: "sanctum.example",
      key: "meter",
      driverName: "Washer plug",
      availability: "online",
      createdAt: at(0),
      updatedAt: at(0),
    })
    .run();
  const { id: seriesId } = db
    .insert(historySeries)
    .values({ deviceId: "meter", capabilityId: "meter", kind: "power" })
    .returning()
    .get();
  const reads = (minutes: number, energy: number) => ({
    seriesId,
    at: at(minutes),
    availability: "online" as const,
    state: { power: 0, energy },
  });
  const rollups = createRollups(db);
  // The plug reads zero as it starts, then what it had counted.
  db.insert(historyStates)
    .values([reads(0, 123.4), reads(4, 0)])
    .run();
  rollups.compile(at(5).getTime());
  db.insert(historyStates).values(reads(6, 123.45)).run();
  rollups.compile(at(10).getTime());

  const used = db
    .select()
    .from(historyStatistics)
    .where(
      and(
        eq(historyStatistics.seriesId, seriesId),
        eq(historyStatistics.period, "5m"),
        eq(historyStatistics.field, "energy"),
      ),
    )
    .all()
    .reduce((sum, row) => sum + (row.mean * row.seconds) / 3600, 0);
  expect(used).toBeCloseTo(0.05, 6);
});

it.each([false, true])(
  "preserves a reset above half its former peak through compilation and cleanup %s",
  async (purge) => {
    const folder = await mkdtemp(join(tmpdir(), "sanctum-history-"));
    onTestFinished(() => rm(folder, { recursive: true, force: true }));
    const { db, close } = openCoreDatabase(folder);
    onTestFinished(close);
    const start = Date.parse("2026-12-01T12:00:00Z");
    const at = (minutes: number) => new Date(start + minutes * minute);
    db.insert(devices)
      .values({
        id: "meter",
        driver: "sanctum.example",
        key: "meter",
        driverName: "Washer plug",
        availability: "online",
        createdAt: at(0),
        updatedAt: at(0),
      })
      .run();
    const { id: seriesId } = db
      .insert(historySeries)
      .values({
        deviceId: "meter",
        capabilityId: "meter",
        kind: "power",
      })
      .returning()
      .get();
    const reads = (minutes: number, energy: number) => ({
      seriesId,
      at: at(minutes),
      availability: "online" as const,
      state: { power: 0, energy },
    });
    const rollups = createRollups(db);
    db.insert(historyStates)
      .values([reads(0, 1), reads(1, 0), reads(29, 0.6)])
      .run();
    rollups.compile(at(30).getTime());
    const used = () =>
      db
        .select()
        .from(historyStatistics)
        .where(
          and(
            eq(historyStatistics.seriesId, seriesId),
            eq(historyStatistics.period, "5m"),
            eq(historyStatistics.field, "energy"),
          ),
        )
        .all()
        .reduce((sum, row) => sum + (row.mean * row.seconds) / 3600, 0);
    expect(used()).toBeCloseTo(0.6, 9);
    const boundary = purge ? 11 * 24 * 60 : 30;
    if (purge) {
      rollups.compile(at(boundary).getTime());
      rollups.purge(at(boundary).getTime());
    }
    // The readings used by state queries must reconstruct the same reset.
    const carried = db
      .select()
      .from(historyStates)
      .where(
        sql`${historyStates.id} in (${countedFrom(db, sql`${seriesId}`, at(boundary).getTime())})`,
      )
      .all()
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    expect(carried.map((row) => row.state?.energy)).toEqual([1, 0, 0.6]);
    const next = reads(boundary + 1, 0.61);
    const samples = samplesOf(
      "power",
      [...carried, next].map((row) => ({ ...row, at: row.at.getTime() })),
    ).get("energy")!;
    const queried = [
      ...riseUps(
        samples,
        at(boundary).getTime(),
        at(boundary + 5).getTime(),
        5 * minute,
      ).values(),
    ];
    expect(
      queried.reduce((sum, row) => sum + (row.mean * row.seconds) / 3600, 0),
    ).toBeCloseTo(0.01, 9);
    const before = used();
    db.insert(historyStates).values(next).run();
    rollups.compile(at(boundary + 5).getTime());
    expect(used() - before).toBeCloseTo(0.01, 9);
    // Returning to the peak after an hour still recovers the old counter.
    db.insert(historyStates)
      .values(reads(boundary + 61, 1.01))
      .run();
    rollups.compile(at(boundary + 65).getTime());
    expect(used() - before).toBeCloseTo(0.02, 9);
  },
);
