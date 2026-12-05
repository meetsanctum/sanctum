import { describe, expect, it } from "vitest";

import { createPullProgress } from "../src/update/pull-progress.js";
import { createServer } from "../src/server.js";
import { createHost } from "./host.js";

// How far a release's download has come: each layer's download and
// extraction by its size, and both of the release's images in turn.

describe("a pull's share", () => {
  it("weighs each layer's download and extraction by its size", () => {
    const pull = createPullProgress();
    pull.see({ status: "Pulling from sanctum-core", id: "dev-2" });
    pull.see({ status: "Pulling fs layer", id: "a" });
    pull.see({ status: "Pulling fs layer", id: "b" });
    pull.see({ status: "Already exists", id: "c" });
    expect(pull.share()).toBe(0);

    pull.see({
      status: "Downloading",
      id: "a",
      progressDetail: { current: 30, total: 100 },
    });
    pull.see({
      status: "Downloading",
      id: "b",
      progressDetail: { current: 0, total: 300 },
    });
    // 30 of 100 downloaded: 15 of 400 bytes' worth.
    expect(pull.share()).toBeCloseTo(15 / 400);

    pull.see({ status: "Download complete", id: "a" });
    pull.see({
      status: "Extracting",
      id: "a",
      progressDetail: { current: 50, total: 100 },
    });
    expect(pull.share()).toBeCloseTo(75 / 400);

    pull.see({ status: "Pull complete", id: "a" });
    pull.see({ status: "Download complete", id: "b" });
    pull.see({ status: "Pull complete", id: "b" });
    expect(pull.share()).toBe(1);
  });

  it("never goes back when a larger layer's size turns up late", () => {
    const pull = createPullProgress();
    pull.see({
      status: "Downloading",
      id: "a",
      progressDetail: { current: 100, total: 100 },
    });
    const before = pull.share();
    pull.see({
      status: "Downloading",
      id: "b",
      progressDetail: { current: 0, total: 900 },
    });
    expect(pull.share()).toBe(before);
  });
});

describe("the update's download", () => {
  it("says how much of the release is on the host while it pulls, and nothing after", async () => {
    const host = await createHost();
    host.release("dev-2");
    const server = createServer({ version: "dev-1" }, { host });
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => (resume = resolve));
    let pulls = 0;
    host.docker.modem.followProgress = (_stream, done, onProgress) => {
      pulls += 1;
      onProgress?.({
        status: "Downloading",
        id: "layer",
        progressDetail: { current: 50, total: 100 },
      });
      // The core's image waits halfway down, so the test can ask.
      if (pulls === 1) void paused.then(() => done(null));
      else done(null);
    };
    const download = async () =>
      (await server.inject({ method: "GET", url: "/api/update" })).json()
        .download;

    expect(await download()).toBeNull();
    await server.inject({
      method: "POST",
      url: "/api/update",
      payload: { version: "dev-2" },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Half of the core's layer downloaded: a quarter of half the release.
    expect(await download()).toBeCloseTo(0.125);

    resume();
    await host.updates.wait();
    expect(await download()).toBeNull();
    await server.close();
  });
});
