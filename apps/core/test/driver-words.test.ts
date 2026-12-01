import { toStaticManifest } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { checkManifest } from "../src/app-host/contract.js";
import {
  devicesSeenBy,
  lampsCore,
  openLive,
  radio,
  settled,
} from "./devices-support.js";
import lamps from "./fixtures/apps/lamps/index.js";
import { get, post, type TestCore } from "./support.js";

// A driver's words, in English and German: what's wrong with a device, what
// adding and repairing ask and why its driver refuses. The core keeps every
// language with a device and a found device, and a client gets the home's
// language where screens follow it, while the activity log keeps English.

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
  it("require a compatible core range in a package's manifest", () => {
    const manifest = toStaticManifest(lamps);
    expect(checkManifest(manifest)).toBe(manifest);
    expect(() => checkManifest({ ...manifest, core: "^2.1.0" })).toThrow(
      /requires app API 2\.2\.0/,
    );
  });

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
    // The activity log keeps English.
    expect(
      core.activity
        .recent()
        .filter((entry) => entry.action === "device.problem")
        .map((entry) => entry.detail?.problem),
    ).toEqual(["Its plug is loose", "Its key doesn't match"]);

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
    const list = vi.spyOn(core.devices, "list");

    const changed = await post(
      core,
      "/api/places/home/update",
      { language: "de" },
      maya,
    );
    expect(changed.statusCode).toBe(200);
    await settled();
    expect(list).not.toHaveBeenCalled();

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

  it("reach live clients again when the home's language changes", async () => {
    const { core, maya, lamp } = await lampsCore({ screenLanguage: true });
    await radio.rekey("lamp-1", secret);
    await radio.sayFound([
      { key: "lamp-8", name: "Porch lamp", asks: ["key"] },
    ]);
    await settled();
    const live = await openLive(core, maya.token);

    await post(core, "/api/places/home/update", { language: "de" }, maya);
    await settled();

    const device = live.messages.find(
      (each) => each.type === "device" && each.id === lamp,
    );
    expect(device?.device).toMatchObject({
      problem: { words: "Sein Schlüssel passt nicht" },
    });
    const pairing = live.messages.filter((each) => each.type === "pairing");
    expect(pairing.at(-1)?.pairing).toMatchObject({
      found: [{ key: "lamp-8", asks: [{ label: "Schlüssel" }] }],
    });
    live.socket.close();
  });
});
