import { expect, it, vi } from "vitest";

import { Unreachable } from "@meetsanctum/apple-home-connect";

import { createPairings } from "../src/pairing.js";
import { createSightings } from "../src/sightings.js";
import { createFakeBoxes, FakeBox } from "./fake-boxes.js";

function setup() {
  const box = new FakeBox({ deviceId: "6E:D2:21:38:B4:95", name: "TV" });
  const sightings = createSightings();
  sightings.take({ found: box.sightings(), lost: [] });
  const endpoint = sightings.boxes().get(box.key);
  if (endpoint?.kind !== "tv") throw new Error("No TV endpoint");
  const { boxes } = createFakeBoxes(box);
  const pairings = createPairings(boxes);
  const done = vi.fn(async () => {});
  const step = (answers: Record<string, string> = {}) =>
    pairings.step(box.key, endpoint, { attempt: "first", answers }, done);
  return { box, boxes, pairings, step };
}

it("ends the attempt where Companion's pairing can't be opened", async () => {
  const { box, boxes, pairings, step } = setup();
  await step();
  const pair = vi
    .spyOn(boxes, "pairCompanion")
    .mockRejectedValueOnce(new Unreachable("Companion refused to open"));
  await expect(step({ airplayCode: box.code("airplay") })).resolves.toEqual({
    refused: { refusal: "unreachable" },
  });
  expect(pair).toHaveBeenCalledOnce();
  expect(pairings.isOpen(box.key)).toBe(false);
  expect(box.open).toBe(0);
});

it.each(["airplay", "companion"] as const)(
  "closes a %s pairing that finishes opening after shutdown",
  async (protocol) => {
    const { box, boxes, pairings, step } = setup();
    let resolve!: () => void;
    const opening = new Promise<void>((done) => {
      resolve = done;
    });
    const pair =
      protocol === "airplay"
        ? vi.spyOn(boxes, "pairAirPlay").mockImplementationOnce(async () => {
            await opening;
            return box.pair("airplay");
          })
        : vi.spyOn(boxes, "pairCompanion").mockImplementationOnce(async () => {
            await opening;
            return box.pair("companion");
          });
    if (protocol === "companion") await step();
    const pending =
      protocol === "airplay"
        ? step()
        : step({ airplayCode: box.code("airplay") });
    await Promise.resolve();
    expect(pair).toHaveBeenCalledOnce();

    pairings.closeAll();
    resolve();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(pairings.isOpen(box.key)).toBe(false);
    expect(box.open).toBe(0);
    expect(box.showing.size).toBe(0);
  },
);
