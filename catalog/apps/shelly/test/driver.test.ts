import { describe, expect, it } from "vitest";

import { FakeShelly, recording } from "./fake-shelly.js";
import {
  added,
  connected,
  home,
  homeWithTimings,
  shelly,
  timings,
} from "./homes.js";

// The Shelly driver against fake Shellys replaying the home's own: what it
// lists as found, adding with and without a password, the state each
// device reports and the commands it takes, a weak link that drops and
// comes back, a device that moves to a new address, and removal.

const thermostatOf = (
  core: Awaited<ReturnType<typeof home>>["core"],
  key: string,
) => core.latest(key, "thermostat") as Record<string, unknown> | undefined;

const offlineReports = (
  core: Awaited<ReturnType<typeof home>>["core"],
  key: string,
) =>
  core.reports.filter(
    (report) => report.key === key && report.availability === "offline",
  ).length;

describe("finding devices", () => {
  it("lists each Gen2 Shelly announced, by its model and address", async () => {
    const display = await shelly("wall-display");
    const relay = await shelly("plus-1");
    const meter = await shelly("pro-3em");
    const { core } = await home(display, relay, meter);

    await core.until(() => core.found.length === 3, "three found");
    expect(
      core.found.map(({ key, name, description, type }) => ({
        key,
        name,
        description,
        type,
      })),
    ).toEqual([
      {
        key: display.key,
        name: "Shelly Wall Display",
        description: "127.0.0.1",
        type: "thermostat",
      },
      {
        key: relay.key,
        name: "Shelly Plus 1",
        description: "127.0.0.1",
        type: "switch",
      },
      {
        key: meter.key,
        name: "Shelly Pro 3EM",
        description: "127.0.0.1",
        type: null,
      },
    ]);
  });

  it("leaves out what isn't a Gen2 Shelly, and what has gone", async () => {
    const display = await shelly("wall-display");
    const { core } = await home();
    await core.discovered({
      found: [
        { ...display.sighting(), txt: { gen: "1", app: "SHSW-1" } },
        { ...display.sighting(), name: "printer", service: "_ipp._tcp" },
      ],
      lost: [],
    });
    expect(core.found).toEqual([]);

    await core.discovered({ found: [display.sighting()], lost: [] });
    expect(core.found.map((each) => each.key)).toEqual([display.key]);
    await core.discovered({
      found: [],
      lost: [{ service: "_shelly._tcp", name: String(display.info.id) }],
    });
    expect(core.found).toEqual([]);
  });
});

describe("a Wall Display", () => {
  it("reports a sensor's recovered reading even when it equals its last reading", async () => {
    const display = await shelly("wall-display-heating");
    const { core } = await home(display);
    await added(core, display);
    await core.until(
      () => core.latest(display.key, "temperature") !== undefined,
      "its temperature",
    );
    const readings = () =>
      core.reports.filter(
        (report) =>
          report.key === display.key && "temperature" in report.states,
      );
    const before = readings().length;
    display.change({ "temperature:0": { tC: null }, "humidity:0": { rh: 50 } });
    await core.until(
      () =>
        (core.latest(display.key, "humidity") as { value: number })?.value ===
        50,
      "the update with no temperature reading",
    );
    expect(readings()).toHaveLength(before);
    display.change({ "temperature:0": { tC: 18.5 } });
    await core.until(
      () => readings().length === before + 1,
      "its recovered reading",
    );
    expect(core.latest(display.key, "temperature")).toEqual({ value: 18.5 });
  });

  it("passes on readings its sensors got wrong, which the core takes out as errors", async () => {
    const display = await shelly("wall-display-heating");
    const { core } = await home(display);
    await added(core, display);
    await core.until(
      () => core.latest(display.key, "humidity") !== undefined,
      "its humidity",
    );
    const wrong = (part: string) =>
      core.reports.some(
        (report) =>
          report.key === display.key && report.readingErrors?.includes(part),
      );

    // What a Wall Display says whose sensors have no driver in its firmware.
    display.change({
      "temperature:0": { tC: -275.15 },
      "humidity:0": { rh: -2 },
      "thermostat:0": { current_C: -275.1 },
    });
    await core.until(
      () => wrong("temperature") && wrong("humidity") && wrong("thermostat"),
      "its impossible readings",
    );

    expect(core.latest(display.key, "humidity")).toBeUndefined();
    expect(core.latest(display.key, "temperature")).toBeUndefined();
    expect(core.latest(display.key, "thermostat")).toMatchObject({
      temperature: null,
    });
  });

  it("is added with no question, then reports its thermostat and sensors", async () => {
    const display = await shelly("wall-display-heating");
    const { core } = await home(display);
    await added(core, display);

    expect(core.registered.get(display.key)).toMatchObject({
      name: "Shelly Wall Display",
      type: "thermostat",
    });
    await core.until(
      () => thermostatOf(core, display.key) !== undefined,
      "its thermostat",
    );
    expect(thermostatOf(core, display.key)).toEqual({
      mode: "heat",
      temperature: 18.5,
      heatTarget: 20,
      coolTarget: null,
      action: "heating",
    });
    expect(core.latest(display.key, "humidity")).toEqual({ value: 49 });
    expect(core.found).toEqual([]);
    // Added on the connection that checked it: one connection only.
    expect(display.sockets.size).toBe(1);
  });

  it("sets its target and turns it off and on, as its state then says", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);

    await core.command(display.key, "thermostat", "thermostat", {
      heatTarget: 22.5,
    });
    expect(thermostatOf(core, display.key)).toMatchObject({
      mode: "heat",
      heatTarget: 22.5,
      action: "heating",
    });
    await core.command(display.key, "thermostat", "thermostat", {
      mode: "off",
    });
    expect(thermostatOf(core, display.key)).toMatchObject({
      mode: "off",
      action: "idle",
    });
    await core.command(display.key, "thermostat", "thermostat", {
      mode: "heat",
    });
    expect(
      display.calls
        .filter((call) => call.method === "Thermostat.SetConfig")
        .map((call) => call.params),
    ).toEqual([
      { id: 0, config: { target_C: 22.5 } },
      { id: 0, config: { enable: false } },
      { id: 0, config: { enable: true } },
    ]);
  });

  it("reports what changes on its own screen, and its readings as they come", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);

    display.change({ "thermostat:0": { target_C: 19, output: false } });
    await core.until(
      () => thermostatOf(core, display.key)?.heatTarget === 19,
      "its new target",
    );
    expect(thermostatOf(core, display.key)).toMatchObject({ action: "idle" });

    // What it sent while it was recorded, a Sys it names in capitals
    // among it.
    display.replay();
    const last = recording("wall-display")
      .updates.flatMap((update) =>
        update.params["illuminance:0"] ? [update.params["illuminance:0"]] : [],
      )
      .at(-1) as { lux: number } | undefined;
    if (last) {
      await core.until(
        () =>
          (core.latest(display.key, "illuminance") as { value: number })
            ?.value === last.lux,
        "its latest light level",
      );
    }
  });

  it("recovers a status change whose notification was missed", async () => {
    const display = await shelly("wall-display");
    const { core } = await homeWithTimings({ refreshMs: 20 }, display);
    await added(core, display);
    await core.until(
      () => thermostatOf(core, display.key)?.heatTarget === 21,
      "its initial target",
    );

    display.status["thermostat:0"]!.target_C = 19;
    await core.until(
      () => thermostatOf(core, display.key)?.heatTarget === 19,
      "its silently changed target",
    );
  });

  it("updates its parts when a configuration event releases its relay", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);
    await core.until(
      () => thermostatOf(core, display.key) !== undefined,
      "its thermostat",
    );

    delete display.config["thermostat:0"];
    delete display.status["thermostat:0"];
    display.status.sys!.relays_in_thermostat = [];
    display.status.sys!.relay_in_thermostat = false;
    display.notify("NotifyEvent", {
      events: [{ component: "thermostat:0", event: "config_changed" }],
    });

    await core.until(
      () => core.registered.get(display.key)?.type === "switch",
      "its independent relay",
    );
    await core.until(
      () => core.latest(display.key, "switch") !== undefined,
      "its relay state",
    );
    expect(
      core.registered.get(display.key)?.capabilities.map((part) => part.id),
    ).toEqual(["humidity", "illuminance", "temperature", "switch"]);
    expect(core.latest(display.key, "switch")).toEqual({ on: true });
  });

  it("reports a command that changes nothing, so the core can confirm it", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);
    await core.until(
      () => thermostatOf(core, display.key)?.heatTarget === 21,
      "its target",
    );
    const thermostatReports = () =>
      core.reports.filter(
        (report) =>
          report.key === display.key && report.states?.thermostat !== undefined,
      ).length;
    const before = thermostatReports();

    await core.command(display.key, "thermostat", "thermostat", {
      heatTarget: 21,
    });
    await core.until(
      () => thermostatReports() === before + 1,
      "its thermostat reported again",
    );
    expect(thermostatOf(core, display.key)).toMatchObject({ heatTarget: 21 });
  });

  it("refuses a command for a part it hasn't", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);

    await expect(
      core.command(display.key, "switch", "switch", { on: true }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("a Plus 1", () => {
  it("accepts a command whose read-back times out and reports its notified state again", async () => {
    const relay = await shelly("plus-1");
    const { core } = await homeWithTimings({ firstPauseMs: 5_000 }, relay);
    await added(core, relay);
    await core.until(
      () => core.latest(relay.key, "switch") !== undefined,
      "its initial switch state",
    );
    const switchReports = () =>
      core.reports.filter(
        (report) =>
          report.key === relay.key && report.states.switch !== undefined,
      ).length;
    const before = switchReports();
    relay.unanswered.add("Switch.GetStatus");

    await expect(
      core.command(relay.key, "switch", "switch", { on: true }),
    ).resolves.toBeUndefined();
    await core.until(
      () => switchReports() === before + 2,
      "its notification and read-back fallback reported",
    );
    expect(core.latest(relay.key, "switch")).toEqual({ on: true });
    expect(relay.status["switch:0"]?.output).toBe(true);
    expect(relay.calls.filter((call) => call.method === "Switch.Set")).toEqual([
      { method: "Switch.Set", params: { id: 0, on: true } },
    ]);
  });

  it("switches its relay", async () => {
    const relay = await shelly("plus-1");
    const { core } = await home(relay);
    await added(core, relay);

    await core.command(relay.key, "switch", "switch", { on: true });
    expect(core.latest(relay.key, "switch")).toEqual({ on: true });
    expect(relay.calls.filter((call) => call.method === "Switch.Set")).toEqual([
      { method: "Switch.Set", params: { id: 0, on: true } },
    ]);
  });
});

describe("a weak link", () => {
  it("connects again by itself, online all along when it's back soon", async () => {
    const relay = await shelly("plus-1");
    const { core } = await home(relay);
    await added(core, relay);

    relay.status["switch:0"]!.output = true;
    relay.drop();
    await connected(core, relay, "switch", { on: true });
    expect(offlineReports(core, relay.key)).toBe(0);
    await core.command(relay.key, "switch", "switch", { on: true });
    expect(core.latest(relay.key, "switch")).toEqual({ on: true });
  });

  it("is offline only once it's been away a while, and online once it's back", async () => {
    const relay = await shelly("plus-1");
    const { core } = await home(relay);
    await added(core, relay);

    relay.unplug();
    await new Promise((resolve) => setTimeout(resolve, timings.offlineMs / 2));
    expect(offlineReports(core, relay.key)).toBe(0);
    await core.until(() => offlineReports(core, relay.key) === 1, "offline");
    await expect(
      core.command(relay.key, "switch", "switch", { on: true }),
    ).rejects.toThrow("It isn't reachable");

    relay.plugIn();
    await core.until(
      () => core.availability.get(relay.key) === "online",
      "online again",
    );
  });

  it("drops a connection that stops answering, and connects again", async () => {
    const relay = await shelly("plus-1");
    const { core } = await home(relay);
    await added(core, relay);

    for (const socket of relay.sockets) socket.pause();
    await expect(
      core.command(relay.key, "switch", "switch", { on: true }),
    ).rejects.toThrow("didn't answer");
    relay.status["switch:0"]!.output = true;
    await connected(core, relay, "switch", { on: true });
  });
});

describe("a device with a password", () => {
  it("uses a repaired password promptly when an older connection is still opening", async () => {
    const relay = await shelly("plus-1");
    relay.password = "old one";
    const { core } = await homeWithTimings({ longestPauseMs: 5_000 }, relay);
    const attempt = await core.startAdd(relay.key);
    await attempt.answer({ password: "old one" });
    expect(attempt.state).toEqual({ kind: "done" });

    relay.password = "new one";
    await expect(
      core.command(relay.key, "switch", "switch", { on: true }),
    ).rejects.toThrow("password");
    await core.until(
      () => core.problems.has(relay.key) && relay.sockets.size === 0,
      "its password problem and closed connection",
    );
    relay.answerMs = 200;
    const received = relay.received;
    await core.discovered({ found: [relay.sighting()], lost: [] });
    await core.until(
      () => relay.received > received,
      "the old password retry opening",
    );
    relay.answerMs = 0;
    expect(
      await core.repair(relay.key, { password: "new one" }),
    ).toBeUndefined();
    await core.until(
      () => !core.problems.has(relay.key),
      "its repaired connection",
      1_000,
    );
    await core.command(relay.key, "switch", "switch", { on: true });
    expect(core.latest(relay.key, "switch")).toEqual({ on: true });
  });

  it("asks for it as it's added, and refuses a wrong one", async () => {
    const display = await shelly("wall-display");
    display.password = "correct horse";
    const { core } = await home(display);

    const attempt = await core.startAdd(display.key);
    expect(attempt.state).toMatchObject({
      kind: "asking",
      asks: [{ id: "password" }],
    });
    await attempt.answer({ password: "battery staple" });
    expect(attempt.state).toMatchObject({
      kind: "asking",
      refused: { question: "password", refusal: "wrongPassword" },
    });
    await attempt.answer({ password: "correct horse" });
    expect(attempt.state).toEqual({ kind: "done" });
    expect([...core.secrets.values()]).toContain("correct horse");

    // It connects again with it after a restart.
    display.status["thermostat:0"]!.target_C = 19;
    display.restart();
    await core.until(
      () => thermostatOf(core, display.key)?.heatTarget === 19,
      "its target after reconnecting",
    );
    await core.command(display.key, "thermostat", "thermostat", {
      heatTarget: 21,
    });
    expect(thermostatOf(core, display.key)).toMatchObject({ heatTarget: 21 });
  });

  it("is repaired once its password changes", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);

    display.password = "new one";
    display.restart();
    await core.until(
      () => core.problems.get(display.key)?.id === "password",
      "its password problem",
    );
    expect(await core.repair(display.key, { password: "old one" })).toEqual({
      refused: { question: "password", refusal: "wrongPassword" },
    });
    expect(await core.repair(display.key, { password: "new one" })).toBe(
      undefined,
    );
    await core.until(
      () => !core.problems.has(display.key),
      "its problem cleared",
    );
  });

  it.each(["command", "refresh", "configuration"])(
    "reports a password rejection during %s without a disconnect",
    async (operation) => {
      const relay = await shelly("plus-1");
      const { core } = await homeWithTimings(
        { refreshMs: operation === "refresh" ? 20 : 60_000 },
        relay,
      );
      await added(core, relay);
      await core.until(
        () => core.latest(relay.key, "switch") !== undefined,
        "its relay",
      );
      relay.password = "new one";

      if (operation === "command") {
        await expect(
          core.command(relay.key, "switch", "switch", { on: true }),
        ).rejects.toThrow("password");
      } else if (operation === "configuration") {
        relay.notify("NotifyEvent", { events: [{ event: "config_changed" }] });
      }
      await core.until(
        () => core.problems.get(relay.key)?.id === "password",
        "its password problem",
      );
      expect(
        await core.repair(relay.key, { password: "new one" }),
      ).toBeUndefined();
      await core.until(
        () => !core.problems.has(relay.key),
        "its problem cleared",
      );
      await core.command(relay.key, "switch", "switch", { on: true });
      expect(core.latest(relay.key, "switch")).toEqual({ on: true });
    },
  );

  it("clears a persisted password problem after restarting with authentication disabled", async () => {
    const relay = await shelly("plus-1");
    const { core } = await home(relay);
    await added(core, relay);
    relay.password = "new one";
    relay.restart();
    await core.until(
      () => core.problems.has(relay.key),
      "its password problem",
    );
    await core.stop();
    relay.password = null;
    await core.start();
    await core.discovered({ found: [relay.sighting()], lost: [] });
    await core.until(
      () => !core.problems.has(relay.key),
      "its persisted problem cleared",
    );
    await core.command(relay.key, "switch", "switch", { on: true });
    expect(core.latest(relay.key, "switch")).toEqual({ on: true });
  });
});

describe("where a device is", () => {
  it("follows the address the network announces for it", async () => {
    const display = await shelly("wall-display");
    const { core } = await home(display);
    await added(core, display);

    // The same device answers on a new address, as after DHCP gave it one.
    await display.stop();
    const moved = await new FakeShelly(recording("wall-display"), {
      id: String(display.info.id),
    }).start();
    try {
      moved.status["thermostat:0"]!.target_C = 19;
      await core.discovered({ found: [moved.sighting()], lost: [] });
      await core.until(
        () => thermostatOf(core, display.key)?.heatTarget === 19,
        "its target at its new address",
      );
      await core.command(display.key, "thermostat", "thermostat", {
        heatTarget: 18,
      });
      expect(thermostatOf(core, display.key)).toMatchObject({ heatTarget: 18 });
    } finally {
      await moved.stop();
    }
  });

  it("refuses another device that answers at its address", async () => {
    const display = await shelly("wall-display");
    const other = await shelly("wall-display");
    const { core } = await home(display);
    await core.discovered({
      found: [{ ...display.sighting(), port: other.port }],
      lost: [],
    });
    const attempt = await core.startAdd(display.key);
    expect(attempt.state).toEqual({ kind: "refused", refusal: "changed" });
    expect(core.registered.has(display.key)).toBe(false);
    await other.stop();
  });

  it("refuses a replacement at an owned device's address on reconnect and repair", async () => {
    const relay = await shelly("plus-1");
    const other = await shelly("plus-1");
    const { core } = await home(relay, other);
    await added(core, relay);
    relay.password = "new one";
    relay.restart();
    await core.until(
      () => core.problems.has(relay.key),
      "its password problem",
    );
    relay.unplug();
    await core.discovered({
      found: [{ ...relay.sighting(), port: other.port }],
      lost: [],
    });
    await core.until(
      () =>
        other.calls.some((call) => call.method === "Shelly.GetStatus") &&
        other.sockets.size === 0,
      "replacement connection closed",
    );
    await core.until(
      () => core.availability.get(relay.key) === "offline",
      "replacement rejected",
    );

    await expect(
      core.command(relay.key, "switch", "switch", { on: true }),
    ).rejects.toThrow("It isn't reachable");
    await expect(
      core.repair(relay.key, { password: "replacement" }),
    ).rejects.toThrow("It didn't answer");
    expect(other.calls.some((call) => call.method === "Switch.Set")).toBe(
      false,
    );
    expect([...core.secrets.values()]).not.toContain("replacement");
  });
});

describe("a device the home has", () => {
  it("is connected again as the app starts, and listed again once removed", async () => {
    const display = await shelly("wall-display");
    display.password = "kept";
    const first = await home(display);
    const attempt = await first.core.startAdd(display.key);
    await attempt.answer({ password: "kept" });
    await first.core.stop();
    await first.core.until(() => display.sockets.size === 0, "disconnected");

    display.status["thermostat:0"]!.target_C = 19;
    await first.core.start();
    await first.core.discovered({ found: [display.sighting()], lost: [] });
    expect(first.core.presented.at(-1)).toEqual([display.key]);
    await first.core.until(
      () => thermostatOf(first.core, display.key)?.heatTarget === 19,
      "its target after starting",
    );

    await first.core.remove(display.key);
    await first.core.until(() => display.sockets.size === 0, "disconnected");
    expect([...first.core.secrets.values()]).not.toContain("kept");
    await first.core.until(
      () => first.core.found.some((each) => each.key === display.key),
      "listed again",
    );
  });
});

// The box program lets an app have 128 connections to devices at once.
describe.runIf(process.env.SANCTUM_BOX)("more Shellys than connections", () => {
  it("keeps those it has, and connects the others once there is room", async () => {
    const devices = await Promise.all(
      Array.from({ length: 130 }, () => shelly("plus-1")),
    );
    const { core } = await homeWithTimings(
      { firstPauseMs: 1_000, longestPauseMs: 1_000 },
      ...devices,
    );
    const isOpen = (device: FakeShelly) => device.sockets.size === 1;
    for (const device of devices.slice(0, 128)) await added(core, device);
    // Two make room for the last two, and are back before they are tried again.
    const waiting = devices.slice(0, 2);
    await Promise.all(waiting.map((device) => device.stop()));
    for (const device of devices.slice(128)) await added(core, device);
    await Promise.all(waiting.map((device) => device.start()));
    await core.until(
      () => waiting.every((device) => offlineReports(core, device.key) > 0),
      "both offline",
    );
    await new Promise((done) => setTimeout(done, 2_500));
    expect(waiting.filter(isOpen)).toEqual([]);
    expect(devices.slice(2).every(isOpen)).toBe(true);

    await devices[2]!.stop();
    await core.until(() => waiting.filter(isOpen).length === 1, "one is back");
    await devices[3]!.stop();
    await core.until(() => waiting.every(isOpen), "both are back");
    expect(devices.slice(4).every(isOpen)).toBe(true);
  }, 20_000);
});
