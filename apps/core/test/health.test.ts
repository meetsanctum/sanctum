import { describe, expect, it } from "vitest";

import { loadConfig } from "../src/config.js";
import { testCore } from "./support.js";

describe("core health", () => {
  it("reports status and version, to anyone", async () => {
    const { server } = await testCore();
    const response = await server.inject({ method: "GET", url: "/api/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      service: "core",
      status: "ok",
      version: "1.2.3",
      updatePending: false,
      phase: "running",
      readiness: "everyone",
    });
  });
});

describe("loadConfig", () => {
  it("applies defaults", () => {
    expect(loadConfig({})).toEqual({
      host: "127.0.0.1",
      port: 4100,
      // Smart speakers fetch announcements here.
      speakerPort: 4180,
      speakerPublishedPort: 4180,
      // Wall displays connect only once someone lets them.
      displayPort: undefined,
      displayPublishedPort: undefined,
      homeAssistantPort: undefined,
      clientDir: "/app/client",
      allowedOrigins: [],
      dataDir: "./data",
      // HTTPS unless `pnpm dev` asks for plain HTTP.
      plainHttp: false,
      officialAppsDir: "/app/catalog/official",
      appsApart: [],
      packagesDir: "/packages",
      kitDir: "/app/kit",
      managerSocket: "../manager/data/manager.sock",
      stopsWithInput: false,
      // A new home starts with these, and adds the rest.
      newHomeApps: [
        "sanctum.moods",
        "sanctum.natural-light",
        "sanctum.weather",
      ],
      version: "dev",
    });
    expect(loadConfig({ CORE_PLAIN_HTTP: "true" }).plainHttp).toBe(true);
  });

  it("listens for wall displays on the port the manager gives", () => {
    expect(
      loadConfig({
        CORE_DISPLAY_PORT: "4140",
        CORE_DISPLAY_PUBLISHED_PORT: "42071",
      }),
    ).toMatchObject({ displayPort: 4140, displayPublishedPort: 42071 });
    expect(loadConfig({ CORE_DISPLAY_PORT: "4140" })).toMatchObject({
      displayPort: 4140,
      displayPublishedPort: 4140,
    });
  });

  it("answers Home Assistant's check only with displays on", () => {
    expect(
      loadConfig({
        CORE_DISPLAY_PORT: "4140",
        CORE_HOME_ASSISTANT_PORT: "8123",
      }),
    ).toMatchObject({ homeAssistantPort: 8123 });
    expect(
      loadConfig({ CORE_HOME_ASSISTANT_PORT: "8123" }).homeAssistantPort,
    ).toBeUndefined();
  });

  it("reads where the image keeps its apps and which more to run", () => {
    expect(
      loadConfig({
        CORE_OFFICIAL_APPS_DIR: "/srv/official",
        CORE_APPS_APART: "sanctum.example@1.0.0+abc, ",
      }),
    ).toMatchObject({
      officialAppsDir: "/srv/official",
      appsApart: ["sanctum.example@1.0.0+abc"],
    });
  });

  it("reads a comma-separated list of allowed origins", () => {
    expect(
      loadConfig({
        CORE_ALLOWED_ORIGINS: " http://localhost:5173, app://sanctum,",
      }).allowedOrigins,
    ).toEqual(["http://localhost:5173", "app://sanctum"]);
  });

  it("reads the starter app ids and accepts an empty list", () => {
    expect(
      loadConfig({ CORE_NEW_HOME_APPS: " sanctum.weather, sanctum.moods, " })
        .newHomeApps,
    ).toEqual(["sanctum.weather", "sanctum.moods"]);
    expect(loadConfig({ CORE_NEW_HOME_APPS: "" }).newHomeApps).toEqual([]);
  });

  it("rejects an invalid port", () => {
    expect(() => loadConfig({ CORE_PORT: "99999" })).toThrow();
  });
});
