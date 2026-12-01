import { rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { app, started } from "./packages-support.js";

vi.mock("../src/durable.js", async (original) => ({
  ...(await original<typeof import("../src/durable.js")>()),
  syncFileSystem: async () => {},
}));

describe("preparing an update's packages", () => {
  it("puts them in their folders while what's staged stays as it is", async () => {
    const { created, docker, folders, image, packages, state } =
      await started();
    const first = image(app("weather", "sanctum.weather", "0.3.0", "first"));
    const second = image(app("weather", "sanctum.weather", "0.3.0", "second"));
    await packages.stage(first);
    const before = (await state()).apps;

    await packages.prepare(second);

    const prepared = await state();
    expect(prepared.image).toBe(first);
    expect(prepared.apps).toEqual(before);
    const coming = prepared.next?.apps["sanctum.weather"];
    expect(prepared.next?.image).toBe(second);
    expect(coming?.folder).not.toBe(before["sanctum.weather"]!.current.folder);
    expect(await folders("sanctum.weather")).toEqual(
      [before["sanctum.weather"]!.current.folder, coming!.folder].sort(),
    );
    // The core before it asks for its own, which needs nothing unpacked.
    expect(await packages.stagedFor(first)).toEqual(before);
    expect(created()).toBe(2);
    expect(await folders("sanctum.weather")).toHaveLength(2);

    // A replacement drops the abandoned preparation even if its unpack fails.
    docker.getArchiveError = new Error("The disk is full");
    await packages.prepare(
      image(app("weather", "sanctum.weather", "0.3.0", "third")),
    );
    expect((await state()).next).toBeUndefined();
    expect(await folders("sanctum.weather")).toEqual([
      before["sanctum.weather"]!.current.folder,
    ]);
  });

  it("stages a prepared image without unpacking it again", async () => {
    const { created, image, packages, state } = await started();
    const first = image(app("weather", "sanctum.weather", "0.3.0", "first"));
    const second = image(app("weather", "sanctum.weather", "0.3.0", "second"));
    await packages.stage(first);
    const before = (await state()).apps["sanctum.weather"]!.current;
    await packages.prepare(second);
    const coming = (await state()).next!.apps["sanctum.weather"]!;

    const apps = await packages.stagedFor(second);

    expect(created()).toBe(2);
    expect(apps["sanctum.weather"]).toEqual({
      current: coming,
      previous: before,
    });
    const after = await state();
    expect(after.image).toBe(second);
    expect(after.next).toBeUndefined();
  });

  it("discards only the prepared image and preserves the running packages", async () => {
    const { folders, image, packages, state } = await started();
    const first = image(app("weather", "sanctum.weather", "0.3.0", "first"));
    const second = image(app("weather", "sanctum.weather", "0.3.0", "second"));
    await packages.stage(first);
    const before = await state();
    await packages.prepare(second);

    await packages.discardPrepared(first);
    expect((await state()).next?.image).toBe(second);
    await packages.discardPrepared(second);

    expect(await state()).toEqual(before);
    expect(await folders("sanctum.weather")).toEqual([
      before.apps["sanctum.weather"]!.current.folder,
    ]);
  });

  it("unpacks again when a prepared folder has gone", async () => {
    const { created, image, packages, root, state } = await started();
    const core = image(app("weather", "sanctum.weather", "0.3.0"));
    await packages.prepare(core);
    const { folder } = (await state()).next!.apps["sanctum.weather"]!;
    await rm(join(root, "sanctum.weather", folder), { recursive: true });

    await packages.stage(core);

    expect(created()).toBe(2);
    expect((await state()).apps["sanctum.weather"]!.current.folder).toBe(
      folder,
    );
  });

  it("says so and changes nothing when it can't", async () => {
    const { docker, image, log, packages, state } = await started();
    const first = image(app("weather", "sanctum.weather", "0.3.0"));
    await packages.stage(first);
    const before = await state();
    docker.getArchiveError = new Error("Docker went away");

    await packages.prepare(image(app("weather", "sanctum.weather", "0.4.0")));

    expect(log).toHaveBeenCalledWith(
      "Could not prepare the apps' packages: Docker went away",
    );
    expect(await state()).toEqual(before);
  });
});
