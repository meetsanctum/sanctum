import type { Socket } from "node:net";
import { afterEach, describe, expect, it } from "vitest";

import type { FakeBox } from "./fake-boxes.js";
import {
  added,
  homeOf,
  livingRoom,
  networkApp,
  plugIn,
  stateOf,
  timings,
} from "./homes.js";
import { Line } from "./line.js";
import { withTheLibrarysPowers } from "./powers.js";

// Boxes that break off a pairing or send nonsense in it, as anything on the
// network that answers under a box's name could: the attempt ends, and the app
// goes on. Always over the network, with the library's own connections.

const lines: Line[] = [];
afterEach(() => {
  for (const line of lines.splice(0)) line.close();
});

async function start(box: FakeBox) {
  await plugIn(box);
  const airplay = await Line.open(box.airplayPort, "airplay");
  const companion = await Line.open(box.companionPort, "companion");
  lines.push(airplay, companion);
  box.airplayPort = airplay.port;
  box.companionPort = companion.port;
  const { core } = await homeOf(networkApp({ timings }), [box]);
  return { box, core, airplay, companion };
}

/** Adds it as far as that goes, and says how it ended. */
async function adding({ core, box }: Awaited<ReturnType<typeof start>>) {
  try {
    const attempt = await core.startAdd(box.key);
    if (attempt.state?.kind !== "asking") return attempt.state;
    const airplayCode = box.code("airplay");
    const state = await attempt.answer({ airplayCode });
    if (state.kind !== "asking") return state;
    return await attempt.answer({ companionCode: box.code("companion") });
  } catch (error) {
    return { kind: "failed", error };
  }
}

const nonsense = (length: number) =>
  Buffer.from(Array.from({ length }, (_, at) => (at * 167 + 13) & 255));

// Near its end is a key, a proof or something sealed.
const flipped = (bytes: Buffer) => {
  const flipped = Buffer.from(bytes);
  flipped[flipped.length - 8]! ^= 1;
  return flipped;
};

const ways: Record<string, (answer: Buffer, toApp: Socket) => Buffer | void> = {
  "hangs up": (_answer, toApp) => void toApp.destroy(),
  "resets the connection": (_answer, toApp) => void toApp.resetAndDestroy(),
  "hangs up halfway through its answer": (answer, toApp) =>
    void toApp.end(answer.subarray(0, answer.length >> 1)),
  "sends nonsense": () => nonsense(500),
  "sends a megabyte of nonsense": () => nonsense(1024 * 1024),
  "sends its answer twice": (answer) => Buffer.concat([answer, answer]),
  "changes a bit of its answer": flipped,
};

const steps = [
  ["airplay", 1],
  ["airplay", 2],
  ["airplay", 3],
  ["airplay", 4],
  ["companion", 1],
  ["companion", 2],
  ["companion", 3],
] as const;

/** Without a code or key in it, a changed bit says something else. */
const says = (protocol: string, step: number) =>
  Object.entries(ways).filter(
    ([name]) => !(protocol === "airplay" && step === 1 && name.includes("bit")),
  );

describe.each(steps)("a box that, in %s's answer %i,", (protocol, step) => {
  it.each(says(protocol, step))("%s", async (name, way) => {
    const made = await start(livingRoom());
    made[protocol].way = (answer, toApp, nth) =>
      nth === step ? (way(answer, toApp) ?? undefined) : answer;
    const how = await adding(made);
    delete made[protocol].way;
    if (how?.kind === "done") {
      // Said twice, its last answer is as good.
      expect([name, step]).toEqual([
        "sends its answer twice",
        protocol === "airplay" ? 4 : 3,
      ]);
    } else {
      await added(made.core, made.box);
    }
  });
});

it("adds a box with the library's own powers", { timeout: 30_000 }, () =>
  withTheLibrarysPowers(async () => {
    const { core, box } = await start(livingRoom());
    await added(core, box);
  }),
);

it("gives up on a box that falls silent", { timeout: 30_000 }, async () => {
  const silent = async (protocol: "airplay" | "companion", step: number) => {
    const made = await start(livingRoom());
    made[protocol].way = (answer, _toApp, nth) =>
      nth === step ? undefined : answer;
    expect((await adding(made))?.kind).not.toBe("done");
    delete made[protocol].way;
    await added(made.core, made.box);
  };
  await Promise.all([silent("airplay", 2), silent("companion", 1)]);
});

it.each(["changes a bit of its answer", "sends a megabyte of nonsense"])(
  "connects again to a box that, once connected, %s",
  async (name) => {
    const { core, box, airplay, companion } = await start(livingRoom());
    await added(core, box);
    await core.until(() => box.players.length === 1, "player open");
    const from = core.reports.length;
    for (const [line, count] of [
      [companion, () => box.connects],
      [airplay, () => box.playersOpened],
    ] as const) {
      const before = count();
      const broken = new Promise<void>((done) => {
        line.way = (answer, toApp) => {
          delete line.way;
          done();
          return ways[name]!(answer, toApp) ?? undefined;
        };
      });
      // Companion tells that something plays; AirPlay is asked every 2 s.
      box.play({ title: `After ${before}` });
      await broken;
      await core.until(() => count() > before, "connected again");
    }
    box.play({ title: "Weather" });
    await core.until(
      () => stateOf(core, box)?.media?.title === "Weather",
      "said what plays",
    );
    await core.until(
      () => core.reports.slice(from).some((r) => r.availability === "online"),
      "takes commands again",
    );
    await core.command(box.key, "media", "media", { volumeStep: "up" });
    expect(box.pressed).toEqual(["up"]);
  },
);
