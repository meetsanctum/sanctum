import { describe, expect, it } from "vitest";

import { previewOf } from "../src/preview.js";
import { curveOf } from "../src/settings.js";
import { sunToday } from "../src/sun.js";
import { lamp, on, running } from "./running.js";

const reykjavik = {
  latitude: 64.1466,
  longitude: -21.9426,
  elevation: null,
  timeZone: "Atlantic/Reykjavik",
};
const features = {
  brightness: true,
  colorTemperature: { min: 153, max: 500 },
  color: false,
};
const evening = { colorTemperature: 465, brightness: 81 };

describe("following an evening across midnight", () => {
  it("keeps the previous day's curve in light commands and the preview until the late sunset", async () => {
    const { core, call, check, advance, now, sentFrom, target } = running();
    const before = new Date("2026-06-20T23:55:00Z");
    advance(before.getTime() - now().getTime());
    core.state.location = reykjavik;
    core.state.settings = { sunsetOffsetMinutes: 120 };
    core.addLight(
      "lamp",
      "Office Light",
      { ...on, colorTemperature: 153 },
      features,
    );
    await call("naturalLight.follow", { ...lamp, follow: true });
    const sent = core.state.sent.length;

    advance(Date.parse("2026-06-21T00:30:00Z") - now().getTime());
    await check();

    expect(sentFrom(sent)).toEqual([evening]);
    expect(target()).toMatchObject({ status: "following", ...evening });
    const curve = curveOf(core.state.settings);
    const expected = previewOf(curve, sunToday(reykjavik, before)!, now());
    expect(expected.date).toBe("2026-06-20");
    expect(expected.now.kelvin).toBeGreaterThan(curve.lowKelvin);
    expect(await call("naturalLight.preview", {})).toEqual(expected);

    advance(Date.parse("2026-06-21T02:30:00Z") - now().getTime());
    await check();
    expect(sentFrom(sent).at(-1)).toEqual({
      colorTemperature: 500,
      brightness: 80,
    });
    expect(await call("naturalLight.preview", {})).toMatchObject({
      date: "2026-06-21",
      now: { kelvin: 2000, brightness: 80 },
    });
  });

  it("selects each light's day with settings refreshed during a check", async () => {
    const { core, call, check, advance, now } = running();
    advance(Date.parse("2026-06-21T00:25:00Z") - now().getTime());
    core.state.location = reykjavik;
    for (const device of ["lamp", "desk"]) {
      core.addLight(device, device, { ...on, colorTemperature: 153 }, features);
      await call("naturalLight.follow", {
        device,
        capability: "light",
        follow: true,
      });
    }
    advance(5 * 60_000);
    const sent = core.state.sent.length;
    core.state.beforeDeviceRead = (device) => {
      if (device === "desk") core.state.settings = { sunsetOffsetMinutes: 120 };
    };

    await check();

    expect(core.state.sent.slice(sent)).toEqual([
      expect.objectContaining({ device: "desk", command: evening }),
    ]);
    expect(core.state.entities.get("desk/light")?.state).toMatchObject({
      status: "following",
      ...evening,
    });
  });
});
