import { and, eq, gte } from "drizzle-orm";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, onTestFinished } from "vitest";

import { openCoreDatabase } from "../src/database.js";
import { devices } from "../src/devices/schema.js";
import { createRollups } from "../src/history/compile.js";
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
