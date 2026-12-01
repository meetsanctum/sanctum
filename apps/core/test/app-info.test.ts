import {
  defineApp,
  toStaticManifest,
  type StaticManifest,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { appInfoOf } from "../src/app-host/app-info.js";

// An installed app as clients see it: the colours it names for the page the
// shell draws reach them only as colours, whatever its sanctum-app.json says.

const manifest = (backdrop: unknown) =>
  ({
    ...toStaticManifest(
      defineApp({
        id: "sanctum.example",
        name: "Example",
        version: "0.1.0",
        core: "^2.0.0",
        permissions: [],
        actions: [],
        events: [],
      }),
    ),
    backdrop,
  }) as StaticManifest;

const now = { granted: [], state: "running" as const, settings: null };

describe("an app's colours", () => {
  it("reach clients as the manifest names them", () => {
    const backdrop = { from: "#0A5C7A", to: "#18BCF2" };
    expect(appInfoOf(manifest(backdrop), now, "en").backdrop).toEqual(backdrop);
  });

  it("are left out where the manifest names none", () => {
    expect(appInfoOf(manifest(null), now, "en")).not.toHaveProperty("backdrop");
    expect(appInfoOf(manifest(undefined), now, "en")).not.toHaveProperty(
      "backdrop",
    );
  });

  it("are left out where they aren't plain colours", () => {
    const backdrop = { from: "url(https://example.com/x)", to: "#18BCF2" };
    expect(appInfoOf(manifest(backdrop), now, "en")).not.toHaveProperty(
      "backdrop",
    );
  });
});

describe("how a driver adds devices", () => {
  const withHooks = (hooks: string[] | null) =>
    ({
      ...manifest(undefined),
      driver: hooks && { hooks },
    }) as StaticManifest;

  it("says whether it lets them join, adds those it finds, or both", () => {
    expect(
      appInfoOf(withHooks(["command", "pairing"]), now, "en").adds,
    ).toEqual({ joins: true });
    expect(appInfoOf(withHooks(["command", "add"]), now, "en").adds).toEqual({
      finds: true,
    });
    expect(
      appInfoOf(withHooks(["pairing", "discovered", "add"]), now, "en").adds,
    ).toEqual({ joins: true, finds: true });
  });

  it("says nothing for an app that adds none", () => {
    expect(appInfoOf(withHooks(["command"]), now, "en")).not.toHaveProperty(
      "adds",
    );
    expect(appInfoOf(withHooks(null), now, "en")).not.toHaveProperty("adds");
  });
});
