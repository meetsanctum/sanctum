import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

import { contractOf } from "../src/app-host/contract.js";
import { askAssistant } from "./ask-support.js";
import { loadAppPackages } from "./runner-apps.js";
import { claimed, post, testCore } from "./support.js";

describe("the catalog's apps, from their packages", () => {
  const catalog = resolve(import.meta.dirname, "../../../catalog/apps");
  let packages: Awaited<ReturnType<typeof loadAppPackages>>;

  beforeAll(async () => {
    packages = await loadAppPackages(catalog, "official");
  }, 30_000);

  it("have manifests whose every schema compiles", () => {
    expect(packages.map(({ app }) => app.id).sort()).toEqual([
      "sanctum.apple-home-devices",
      "sanctum.assistant",
      "sanctum.energy",
      "sanctum.esphome",
      "sanctum.moods",
      "sanctum.natural-light",
      "sanctum.ollama",
      "sanctum.shelly",
      "sanctum.weather",
      "sanctum.zigbee",
    ]);
    for (const { manifest } of packages) {
      const contract = contractOf(manifest!);
      const checks = [
        ...[...contract.actions.values()].flatMap(({ input, output }) => [
          input,
          output,
        ]),
        ...contract.events.values(),
        ...[...contract.entityTypes.values()].map(({ state }) => state),
      ];
      for (const check of checks) {
        const result = check({});
        expect(
          !result.success &&
            result.issues.some(({ message }) =>
              message.startsWith("Its schema failed"),
            ),
        ).toBe(false);
      }
    }
  });

  it("start and do their work against the core", async () => {
    const started = await testCore({
      apps: packages,
    });
    const { token } = await claimed(started);
    const call = (app: string, action: string, input: object) =>
      post(started, `/api/apps/${app}/actions/${action}`, input, { token });

    const energy = () => call("sanctum.energy", "energy.overview", {});
    const initial = await energy();
    expect(initial.statusCode).toBe(200);
    const setup = initial.json();
    const configure = await call("sanctum.energy", "energy.update", {
      revision: setup.revision,
      change: {
        type: "setup",
        settings: { ...setup.settings, storage: "tank" },
      },
    });
    expect(configure.statusCode).toBe(200);
    expect((await energy()).json()).toMatchObject({
      settings: { storage: "tank" },
      revision: 1,
    });

    const room = (
      await post(started, "/api/places/rooms/add", { name: "Den" }, { token })
    ).json() as { id: string };
    const moods = await call("sanctum.moods", "moods.moods", {
      roomId: room.id,
    });
    // Its refinement, that a span ends apart from where it starts, is one only
    // the app can run.
    const refused = await call("sanctum.moods", "moods.scheduleMood", {
      roomId: room.id,
      moodId: "no-such-mood",
      start: 600,
      end: 600,
    });
    const settings = await post(
      started,
      "/api/apps/sanctum.natural-light/settings/update",
      { nope: 1 },
      { token },
    );

    // The Assistant matches a typed request with the home's names and asks
    // the lights tool, which finds none in the new room.
    const asked = await askAssistant(started, token, {
      text: "Turn off the lights in the den",
    });

    expect(moods.statusCode).toBe(200);
    expect(asked.reply).toEqual("Den has no lights.");
    expect(refused.statusCode).toBe(400);
    expect(settings.statusCode).toBe(400);
    expect(
      started.logs.filter((line) =>
        /was not installed|schema failed|does not fit|refuses/.test(line),
      ),
    ).toEqual([]);
  });
});
