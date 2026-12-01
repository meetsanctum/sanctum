import type { AppInfo, DeviceInfo } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { lampsCore, openLive, radio, settled } from "./devices-support.js";
import { get, post, sharedClient, type TestCore } from "./support.js";

// A person's own language: the devices they sign in on read apps' and
// drivers' words in it, while shared ones keep the home's. It is kept on the
// person, and each live connection hears its language and what changes in
// it.

const secret = "c2VjcmV0IGtleSBvZiB0aGUga2l0Y2hlbiBsYW1w";

async function lampsName(core: TestCore, token: string) {
  const apps = (await get(core, "/api/apps", { token })).json() as AppInfo[];
  return apps.find(({ id }) => id === "test.lamps")?.name;
}

const languages = (messages: { type: string }[]) =>
  messages.filter((each) => each.type === "language");

describe("a person's own language", () => {
  it("is kept on them, and read on their devices while shared ones keep the home's", async () => {
    const { core, maya } = await lampsCore({ screenLanguage: true });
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
    const { core, maya } = await lampsCore({ screenLanguage: true });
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

  it("reaches each live client in its own language as a device changes", async () => {
    const { core, maya, lamp } = await lampsCore({ screenLanguage: true });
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

  it("leaves screens English while the core keeps them English", async () => {
    const { core, maya } = await lampsCore({ screenLanguage: false });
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
    const { core, maya } = await lampsCore({ screenLanguage: true });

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
