import type { ActivityPage } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { connect } from "./agents-support.js";
import {
  devicesSeenBy,
  lampsCore,
  openLive,
  radio,
  settled,
} from "./devices-support.js";
import { get, post, type TestCore } from "./support.js";

// A driver's words, in English and German: what's wrong with a device, what
// adding and repairing ask and why its driver refuses. The core keeps every
// language with a device and a found device, and a client gets the home's
// language where screens follow it. The activity log keeps a problem's id,
// and words it in that language too when it is shown.

const secret = "c2VjcmV0IGtleSBvZiB0aGUga2l0Y2hlbiBsYW1w";

afterEach(() => vi.restoreAllMocks());

async function germanHome() {
  const home = await lampsCore({ screenLanguage: true });
  const changed = await post(
    home.core,
    "/api/places/home/update",
    { language: "de" },
    home.maya,
  );
  expect(changed.statusCode).toBe(200);
  return home;
}

async function problemOf(core: TestCore, token: string, id: string) {
  const devices = await devicesSeenBy(core, token);
  return devices.find((device: { id: string }) => device.id === id).problem;
}

const germanKey = {
  id: "key",
  label: "Schlüssel",
  kind: "secret",
  length: null,
  help: null,
  placeholder: "Auf seinem Etikett",
  refusals: {
    wrongKey: "Der Schlüssel passt nicht. Sieh auf seinem Etikett nach.",
  },
  lasts: null,
};

describe("a driver's words", () => {
  it("name a device's problem in the home's language, and English where the driver has none in it", async () => {
    const { core, maya, lamp, plug } = await germanHome();

    await radio.rekey("lamp-1", secret);
    await radio.sayProblem("plug-1", "loose");

    expect(await problemOf(core, maya.token, lamp)).toEqual({
      id: "keyMismatch",
      words: "Sein Schlüssel passt nicht",
      repair: {
        help: "Gib den Schlüssel von seinem Etikett ein.",
        asks: [germanKey],
      },
    });
    expect(await problemOf(core, maya.token, plug)).toMatchObject({
      words: "Its plug is loose",
    });
    const problems = core.activity
      .recent()
      .filter((entry) => entry.action === "device.problem");
    // The devices are named in the home's language.
    expect(problems.map((entry) => entry.detail)).toEqual([
      { name: "Steckdose", problemId: "loose" },
      { name: "Licht", problemId: "keyMismatch" },
    ]);
    const activity = await get(core, "/api/activity", maya);
    expect(activity.statusCode).toBe(200);
    expect(
      activity
        .json<ActivityPage>()
        .entries.filter((entry) => entry.action === "device.problem")
        .map((entry) => entry.detail),
    ).toEqual([
      { name: "Steckdose", problem: "Its plug is loose" },
      { name: "Licht", problem: "Sein Schlüssel passt nicht" },
    ]);
    const allowed = await post(
      core,
      "/api/agents/can-use/area",
      { id: "activity.read", on: true },
      maya,
    );
    expect(allowed.statusCode).toBe(200);
    const agent = core.auth.clients.createAgent({
      name: "Office computer",
      platform: "macos",
      addedBy: { kind: "person", id: maya.person.id },
    });
    const client = await connect(core, agent.token);
    onTestFinished(() => client.close());
    const answer = await client.callTool({
      name: "activity",
      arguments: { device: lamp },
    });
    expect(answer.structuredContent).toMatchObject({
      entries: expect.arrayContaining([
        expect.objectContaining({
          action: "device.problem",
          detail: { name: "Licht", problem: "Its key doesn't match" },
        }),
      ]),
    });

    // A refusal comes back by its id, which the question's words name.
    const refused = await post(
      core,
      "/api/devices/repair",
      { id: lamp, answers: { key: "not the key" } },
      maya,
    );
    expect(refused.json()).toEqual({
      refused: { question: "key", refusal: "wrongKey" },
    });
  });

  it("stay in English while screens don't follow the home's language", async () => {
    const { core, maya, lamp } = await lampsCore({ screenLanguage: false });
    await radio.rekey("lamp-1", secret);
    await settled();
    const live = await openLive(core, maya.token);

    const changed = await post(
      core,
      "/api/places/home/update",
      { language: "de" },
      maya,
    );
    expect(changed.statusCode).toBe(200);
    await settled();
    // Nothing changed for clients, so no device goes out again.
    expect(live.messages.filter((each) => each.type === "device")).toEqual([]);
    live.socket.close();

    expect(await problemOf(core, maya.token, lamp)).toMatchObject({
      words: "Its key doesn't match",
      repair: { asks: [{ label: "Key" }] },
    });
  });

  it("show what adding a found device asks in the home's language", async () => {
    const { core, maya } = await germanHome();

    await radio.sayFound([
      {
        key: "lamp-8",
        name: "Porch lamp",
        asks: ["key"],
        refusal: "tooLate",
      },
    ]);
    await settled();

    const found = (await get(core, "/api/devices/pairing", maya)).json().found;
    expect(found).toMatchObject([
      {
        key: "lamp-8",
        // A found device's name is the driver's, as it heard it.
        name: "Porch lamp",
        asks: [germanKey],
        refusals: {
          tooLate:
            "Sie hört nicht mehr zu. Schalte sie aus und wieder ein, dann füge sie hinzu.",
        },
        refusal: "tooLate",
      },
    ]);
  });

  it("reach live clients in the home's new language, which they read problems and found devices in again", async () => {
    const { core, maya, lamp } = await lampsCore({ screenLanguage: true });
    await radio.rekey("lamp-1", secret);
    await radio.sayFound([
      { key: "lamp-8", name: "Porch lamp", asks: ["key"] },
    ]);
    await settled();
    const live = await openLive(core, maya.token);

    await post(core, "/api/places/home/update", { language: "de" }, maya);
    await settled();

    expect(live.messages.filter((each) => each.type === "language")).toEqual([
      { type: "language", language: "en" },
      { type: "language", language: "de" },
    ]);
    expect(await problemOf(core, maya.token, lamp)).toMatchObject({
      words: "Sein Schlüssel passt nicht",
    });
    expect(
      (await get(core, "/api/devices/pairing", maya)).json(),
    ).toMatchObject({
      found: [{ key: "lamp-8", asks: [{ label: "Schlüssel" }] }],
    });
    live.socket.close();
  });
});
