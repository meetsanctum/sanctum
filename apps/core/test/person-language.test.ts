import type {
  AppInfo,
  DeviceInfo,
  DeviceProblem,
  Localized,
  PairingInfo,
} from "@meetsanctum/app-sdk";
import { describe, expect, it, onTestFinished } from "vitest";

import { lampsCore, openLive, radio, settled } from "./devices-support.js";
import {
  claimed,
  get,
  post,
  sharedClient,
  testCore,
  type TestCore,
} from "./support.js";

// A person's own language: the devices they sign in on read apps' and
// drivers' words in it, while shared ones keep the home's. It is kept on the
// person, and each live connection hears its language and what changes in
// it.

const secret = "c2VjcmV0IGtleSBvZiB0aGUga2l0Y2hlbiBsYW1w";
const appId = "sanctum.example";
const homeIn = (screenLanguage: boolean) =>
  lampsCore({ screenLanguage, lampAppId: appId });

async function lampsName(core: TestCore, token: string) {
  const apps = (await get(core, "/api/apps", { token })).json() as AppInfo[];
  return apps.find(({ id }) => id === appId)?.name;
}

const languages = (messages: { type: string }[]) =>
  messages.filter((each) => each.type === "language");

describe("a person's own language", () => {
  it("is kept on them, and read on their devices while shared ones keep the home's", async () => {
    const { core, maya } = await homeIn(true);
    const shared = sharedClient(core);
    const hers = await openLive(core, maya.token);
    const kitchen = await openLive(core, shared.token);

    const changed = await post(
      core,
      "/api/people/update",
      { id: maya.person.id, language: "de" },
      maya,
    );

    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toMatchObject({ language: "de" });
    expect(await lampsName(core, maya.token)).toBe("Lampen");
    expect(await lampsName(core, shared.token)).toBe("Lamps");
    expect((await get(core, "/api/auth/me", maya)).json().language).toBe("de");
    expect((await get(core, "/api/auth/me", shared)).json().language).toBe(
      "en",
    );
    await settled();
    expect(languages(hers.messages)).toEqual([
      { type: "language", language: "en" },
      { type: "language", language: "de" },
    ]);
    expect(languages(kitchen.messages)).toEqual([
      { type: "language", language: "en" },
    ]);

    // Same as the home again.
    await post(
      core,
      "/api/people/update",
      { id: maya.person.id, language: null },
      maya,
    );
    expect(await lampsName(core, maya.token)).toBe("Lamps");
    await settled();
    expect(languages(hers.messages).at(-1)).toEqual({
      type: "language",
      language: "en",
    });
    hers.socket.close();
    kitchen.socket.close();
  });

  it("follows the home's language while they have none of their own", async () => {
    const { core, maya } = await homeIn(true);
    const hers = await openLive(core, maya.token);

    await post(core, "/api/places/home/update", { language: "de" }, maya);

    expect(await lampsName(core, maya.token)).toBe("Lampen");
    await settled();
    expect(languages(hers.messages).at(-1)).toEqual({
      type: "language",
      language: "de",
    });
    hers.socket.close();
  });

  it("keeps an explicit preference that matched the home's old language", async () => {
    const core = await testCore({ screenLanguage: true });
    const maya = await claimed(core);
    const shared = sharedClient(core);
    const changed = await post(
      core,
      "/api/people/update",
      { id: maya.person.id, language: "en" },
      maya,
    );
    expect(changed.statusCode).toBe(200);
    const changedHome = await post(
      core,
      "/api/places/home/update",
      { language: "de" },
      maya,
    );
    expect(changedHome.statusCode).toBe(200);

    expect((await get(core, "/api/auth/me", maya)).json().language).toBe("en");
    expect((await get(core, "/api/auth/me", shared)).json().language).toBe(
      "de",
    );
  });

  it("reaches each live client in its own language as a device changes", async () => {
    const { core, maya, lamp } = await homeIn(true);
    await post(
      core,
      "/api/people/update",
      { id: maya.person.id, language: "de" },
      maya,
    );
    const shared = sharedClient(core);
    const hers = await openLive(core, maya.token);
    const kitchen = await openLive(core, shared.token);

    await radio.rekey("lamp-1", secret);
    await settled();

    const problem = (messages: { type: string; [field: string]: unknown }[]) =>
      (
        messages
          .filter((each) => each.type === "device" && each.id === lamp)
          .at(-1)?.device as DeviceInfo | undefined
      )?.problem?.words;
    expect(problem(hers.messages)).toBe("Sein Schlüssel passt nicht");
    expect(problem(kitchen.messages)).toBe("Its key doesn't match");
    hers.socket.close();
    kitchen.socket.close();
  });

  it("publishes a driver's revised problem text when only the German wording changes", async () => {
    const core = await testCore({ screenLanguage: true });
    const maya = await claimed(core);
    const { id: lamp } = core.devices.register(appId, {
      key: "lamp-1",
      name: "Kitchen lamp",
      type: "light",
      capabilities: [{ id: "light", kind: "light" }],
    });
    core.people.update(maya.person.id, { language: "de" });
    const hers = await openLive(core, maya.token);
    onTestFinished(() => hers.socket.close());
    const report = (de: string) => {
      const problem: DeviceProblem<Localized> = {
        id: "loose",
        words: { en: "Its plug is loose", de },
        repair: null,
      };
      core.problems.report(
        appId,
        { key: "lamp-1", problem: problem.id },
        () => problem,
      );
    };
    const seen = () =>
      hers.messages.flatMap((each) =>
        each.type === "device" && each.id === lamp
          ? [(each.device as DeviceInfo).problem?.words]
          : [],
      );
    report("Sein Stecker ist locker");
    await expect.poll(seen).toContain("Sein Stecker ist locker");
    report("Sein Netzstecker ist locker");
    await expect.poll(seen).toContain("Sein Netzstecker ist locker");

    const renamed = await post(
      core,
      "/api/devices/update",
      { id: lamp, name: "Kitchen light" },
      maya,
    );
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json<DeviceInfo>().problem?.words).toBe(
      "Sein Netzstecker ist locker",
    );
  });

  it("sends new pairing questions in each client's language", async () => {
    const { core, maya } = await homeIn(true);
    core.people.update(maya.person.id, { language: "de" });
    const hers = await openLive(core, maya.token);
    onTestFinished(() => hers.socket.close());
    const kitchen = await openLive(core, sharedClient(core).token);
    onTestFinished(() => kitchen.socket.close());

    await radio.sayFound([
      { key: "lamp-8", name: "Porch lamp", asks: ["key"] },
    ]);
    const label = (messages: typeof hers.messages) =>
      messages
        .filter((each) => each.type === "pairing")
        .flatMap((each) => (each.pairing as PairingInfo).found)
        .find((device) => device.key === "lamp-8")?.asks[0]?.label;
    await expect
      .poll(() => [label(hers.messages), label(kitchen.messages)])
      .toEqual(["Schlüssel", "Key"]);
  });

  it("leaves screens English while the core keeps them English", async () => {
    const { core, maya } = await homeIn(false);
    const hers = await openLive(core, maya.token);

    await post(
      core,
      "/api/people/update",
      { id: maya.person.id, language: "de" },
      maya,
    );

    expect(await lampsName(core, maya.token)).toBe("Lamps");
    await settled();
    expect(languages(hers.messages)).toEqual([
      { type: "language", language: "en" },
      { type: "language", language: "en" },
    ]);
    hers.socket.close();
  });

  it("is one Sanctum knows", async () => {
    const { core, maya } = await homeIn(true);

    const odd = await post(
      core,
      "/api/people/update",
      { id: maya.person.id, language: "fr" },
      maya,
    );

    expect(odd.statusCode).toBe(400);
    expect(core.people.get(maya.person.id)?.language).toBeNull();
  });
});
