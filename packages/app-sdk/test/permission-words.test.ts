import { describe, expect, it } from "vitest";

import {
  permissionIcons,
  permissionWords,
  serviceStorageWords,
} from "../src/index.js";

// How Sanctum names each permission, the same for every app, before the
// app's own reason.

describe("a permission's words", () => {
  it.each([
    ["places.read", "See your rooms", "door-closed"],
    ["places.location", "Know where your home is", "map-pin"],
    ["people.read", "See who lives here", "users"],
    ["devices.control:light", "Control your lights", "lightbulb"],
    ["devices.read:switch", "See your switches", "toggle-right"],
    ["devices.read:button", "See your remotes' presses", "circle-dot"],
    ["devices.read:motion", "Know when there's motion", "activity"],
    ["devices.read:sensor", "See what your sensors read", "thermometer"],
    ["devices.register", "Bring devices into your home", "square-plus"],
    ["workflows.manage", "Keep its own workflows", "workflow"],
    ["net:api.open-meteo.com", "Reach api.open-meteo.com", "globe"],
    ["entities.read:weather.forecast", "Read the forecast", "share-2"],
  ])("names %s “%s”", (id, title, icon) => {
    expect(permissionWords("en", id)).toEqual({ title, detail: null, icon });
  });

  it("names a service by what it does, or by its maker's name", () => {
    expect(permissionWords("en", "services:zigbee2mqtt")).toEqual({
      title: "Use your Zigbee stick",
      detail: null,
      icon: "radio-tower",
    });
    expect(permissionWords("en", "services:ollama").title).toBe(
      "Run AI models at home",
    );
    expect(permissionWords("en", "services:mosquitto").title).toBe(
      "Use Mosquitto",
    );
    expect(permissionWords("en", "services:redis").title).toBe("Use redis");
  });

  it("keeps the id of one it doesn't know", () => {
    for (const id of [
      "camera",
      "devices.read:toaster",
      "net:",
      "entities.read:example.list",
    ]) {
      const words = permissionWords("en", id);
      expect(permissionIcons).toContain(words.icon);
      expect(words.title).toContain(id.split(":").at(-1) || id);
    }
  });

  it.each(["en", "de"] as const)(
    "uses the service's display name in each network permission in %s",
    (language) => {
      for (const scope of ["udp", "ipv6", "multicast"]) {
        const known = permissionWords(language, `lan:${scope}:mosquitto`);
        expect(known.title).toContain("Mosquitto");
        expect(known.icon).toBe("network");
        for (const service of ["example", "constructor"]) {
          const words = permissionWords(language, `lan:${scope}:${service}`);
          expect(words.icon).toBe("network");
          expect(words.title).toBe(known.title.replace("Mosquitto", service));
        }
      }
    },
  );

  it("words each permission in German too, with the same icon", () => {
    expect(permissionWords("de", "devices.control:light")).toEqual({
      title: "Deine Lichter steuern",
      detail: null,
      icon: "lightbulb",
    });
    expect(permissionWords("de", "devices.read:audio")).toEqual({
      title: "Deine smarten Lautsprecher sehen",
      detail:
        "Ob ihre Mikrofone stummgeschaltet sind und wann sie zuletzt ihr Aktivierungswort gehört haben",
      icon: "mic",
    });
    expect(permissionWords("de", "net:api.open-meteo.com").title).toBe(
      "api.open-meteo.com erreichen",
    );
    expect(permissionWords("de", "services:mosquitto").title).toBe(
      "Mosquitto nutzen",
    );
    expect(permissionWords("de", "lan:tcp:6053")).toEqual({
      title: "Mit Geräten in deinem Netzwerk kommunizieren",
      detail: "Nur mit den Geräten, die sie gefunden hat",
      specific: {
        title: "Über Port 6053 mit Geräten in deinem Netzwerk kommunizieren",
        detail: "Nur mit den Geräten, die sie gefunden hat, über Port 6053",
      },
      icon: "network",
    });
    // Ports are written as they are, not as German groups a number.
    expect(permissionWords("de", "lan:tcp:49152-65535").specific?.title).toBe(
      "Über die Ports 49152 bis 65535 mit Geräten in deinem Netzwerk kommunizieren",
    );
    for (const id of ["camera", "devices.read:toaster"]) {
      expect(permissionWords("de", id).title).toBe(id);
    }
  });

  it("says what a service keeps beyond the app's data, where it's more", () => {
    expect(serviceStorageWords("en", "ollama")).toBe("A few GB per model");
    expect(serviceStorageWords("de", "ollama")).toBe("Ein paar GB pro Modell");
    expect(serviceStorageWords("en", "zigbee2mqtt")).toBeNull();
    expect(serviceStorageWords("en", "toString")).toBeNull();
  });
});
