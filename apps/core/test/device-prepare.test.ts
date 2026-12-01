import { describe, expect, it } from "vitest";

import {
  observe,
  prepare,
  reconcile,
  type CapabilitySync,
} from "../src/devices/sync.js";
import { offLight, onLight } from "./device-sync-support.js";

describe("a command", () => {
  it("asks for state and goes to the driver", () => {
    expect(prepare(onLight, { brightness: 40 })).toEqual({
      desired: { on: true, brightness: 40 },
      sync: "pending",
      send: { on: true, brightness: 40 },
    });
  });

  it("turns a light off when it dims it to nothing", () => {
    expect(prepare(onLight, { brightness: 0 })).toMatchObject({
      desired: { on: false },
      send: { on: false },
    });
  });

  it("turns a light on when it dims it up", () => {
    expect(prepare(offLight, { brightness: 30 })).toMatchObject({
      desired: { on: true, brightness: 30 },
    });
  });

  it("leaves a light's brightness as it was when it turns it off", () => {
    expect(prepare(onLight, { on: false })).toEqual({
      desired: { on: false },
      sync: "pending",
      send: { on: false },
    });
  });

  it("sends only the off of one that says what the light comes back at", () => {
    expect(
      prepare(onLight, {
        on: false,
        brightness: 30,
        hue: 120,
        saturation: 80,
        transitionSeconds: 1,
      }),
    ).toEqual({
      desired: {
        on: false,
        brightness: 30,
        colorMode: "color",
        hue: 120,
        saturation: 80,
      },
      sync: "pending",
      send: { on: false, transitionSeconds: 1 },
    });
  });

  it("holds nothing once the off report confirms the requested look", () => {
    const prepared = prepare(onLight, {
      on: false,
      brightness: 80,
      colorTemperature: 370,
    });
    expect(prepared.send).toEqual({ on: false });
    expect(reconcile({ ...onLight, ...prepared }, offLight.observed!)).toEqual({
      desired: null,
      sync: "synced",
    });
    // What was held is not what it reports, so it is asked for again.
    const held: CapabilitySync = {
      ...offLight,
      desired: { brightness: 40 },
      sync: "held",
    };
    expect(prepare(held, { on: false, brightness: 40 }).desired).toEqual({
      on: false,
      brightness: 40,
    });
  });

  it("holds a colour for a light that is off until it turns on", () => {
    const held = prepare(offLight, { hue: 120, saturation: 80 });
    expect(held).toEqual({
      desired: { colorMode: "color", hue: 120, saturation: 80 },
      sync: "held",
      send: null,
    });

    const on = prepare(
      { ...offLight, ...held },
      { on: true, transitionSeconds: 1 },
    );
    expect(on).toEqual({
      desired: {
        on: true,
        brightness: 80,
        colorMode: "color",
        hue: 120,
        saturation: 80,
      },
      sync: "pending",
      send: {
        on: true,
        brightness: 80,
        hue: 120,
        saturation: 80,
        transitionSeconds: 1,
      },
    });
  });

  it("restores the original colour when a preview reports after cancellation", () => {
    const previewing = {
      ...offLight,
      ...prepare(offLight, {
        on: true,
        brightness: 40,
        hue: 240,
        saturation: 100,
      }),
    };
    const cancelling = {
      ...previewing,
      ...prepare(previewing, {
        on: false,
        brightness: 80,
        colorTemperature: 370,
      }),
    };
    const previewReport = observe(cancelling, {
      on: true,
      brightness: 40,
      colorMode: "color",
      hue: 240,
      saturation: 100,
    });
    const waiting = {
      ...cancelling,
      observed: previewReport,
      ...reconcile(cancelling, previewReport),
    };
    const off = observe(waiting, { ...previewReport, on: false });
    const restored = { ...waiting, observed: off, ...reconcile(waiting, off) };
    expect(prepare(restored, { on: true }).send).toEqual({
      on: true,
      brightness: 80,
      colorTemperature: 370,
    });
  });

  it("uses the restored look when turned on before the off report arrives", () => {
    const cancelling = {
      ...onLight,
      ...prepare(onLight, {
        on: false,
        brightness: 30,
        hue: 120,
        saturation: 80,
      }),
    };
    expect(prepare(cancelling, { on: true }).send).toEqual({
      on: true,
      brightness: 30,
      hue: 120,
      saturation: 80,
    });
    expect(
      prepare(cancelling, { brightness: 50, colorTemperature: 250 }).send,
    ).toEqual({
      on: true,
      brightness: 50,
      colorTemperature: 250,
    });
  });

  it("keeps the restored brightness and waits for off when its colour changes", () => {
    const cancelling = {
      ...onLight,
      ...prepare(onLight, {
        on: false,
        brightness: 30,
        hue: 120,
        saturation: 80,
      }),
    };
    const changed = prepare(cancelling, { colorTemperature: 250 });
    expect(changed).toEqual({
      desired: {
        on: false,
        brightness: 30,
        colorMode: "temperature",
        colorTemperature: 250,
      },
      sync: "pending",
      send: null,
    });
    expect(reconcile({ ...cancelling, ...changed }, onLight.observed!)).toEqual(
      {
        desired: changed.desired,
        sync: "pending",
      },
    );
    expect(prepare(cancelling, { on: false }).desired).toEqual({ on: false });
  });

  it("replaces a held colour with a held colour temperature", () => {
    const held: CapabilitySync = {
      ...offLight,
      desired: { colorMode: "color", hue: 120, saturation: 80 },
      sync: "held",
    };
    expect(prepare(held, { colorTemperature: 250 }).desired).toEqual({
      colorMode: "temperature",
      colorTemperature: 250,
    });
  });

  it("drops what was held when the light is turned off again", () => {
    const held: CapabilitySync = {
      ...offLight,
      desired: { colorMode: "color", hue: 120, saturation: 80 },
      sync: "held",
    };
    expect(prepare(held, { on: false }).desired).toEqual({ on: false });
  });

  it("holds the look of an off that holds only while the light is off, and sends nothing", () => {
    expect(
      prepare(
        offLight,
        { on: false, brightness: 30, colorTemperature: 250 },
        false,
      ),
    ).toEqual({
      desired: {
        brightness: 30,
        colorMode: "temperature",
        colorTemperature: 250,
      },
      sync: "held",
      send: null,
      nextOnLook: "saved",
    });
    // One the light already shows needs no holding.
    expect(
      prepare(
        offLight,
        { on: false, brightness: 80, colorTemperature: 370 },
        false,
      ),
    ).toEqual({
      desired: null,
      sync: "synced",
      send: null,
      nextOnLook: "cleared",
    });
    // One that says nothing more drops what was held.
    const held: CapabilitySync = {
      ...offLight,
      desired: { colorMode: "color", hue: 120, saturation: 80 },
      sync: "held",
    };
    expect(prepare(held, { on: false }, false)).toEqual({
      desired: null,
      sync: "synced",
      send: null,
      nextOnLook: "cleared",
    });
  });

  it("holds a colour temperature missing from an off report with matching brightness", () => {
    const off = { ...offLight, observed: { on: false, brightness: 80 } };
    expect(
      prepare(off, { on: false, brightness: 80, colorTemperature: 370 }, false),
    ).toEqual({
      desired: {
        brightness: 80,
        colorMode: "temperature",
        colorTemperature: 370,
      },
      sync: "held",
      send: null,
      nextOnLook: "saved",
    });
  });

  it("has such an off wait for an off still on its way", () => {
    const turningOff: CapabilitySync = {
      ...onLight,
      ...prepare(onLight, { on: false }),
    };
    const prepared = prepare(
      turningOff,
      { on: false, colorTemperature: 250 },
      false,
    );
    expect(prepared).toEqual({
      desired: { on: false, colorMode: "temperature", colorTemperature: 250 },
      sync: "pending",
      send: null,
      nextOnLook: "saved",
    });
    expect(
      reconcile({ ...turningOff, ...prepared }, offLight.observed!),
    ).toEqual({
      desired: { colorMode: "temperature", colorTemperature: 250 },
      sync: "held",
    });
  });

  it("goes out to a light whose state is not known yet", () => {
    const unknown: CapabilitySync = { ...offLight, observed: null };
    expect(prepare(unknown, { colorTemperature: 250 }).sync).toBe("pending");
  });

  it("goes to a switch as it is", () => {
    const plug: CapabilitySync = {
      kind: "switch",
      features: {},
      observed: { on: false },
      desired: null,
      sync: "synced",
    };
    expect(prepare(plug, { on: true })).toEqual({
      desired: { on: true },
      sync: "pending",
      send: { on: true },
    });
  });
});
