import { expect, it } from "vitest";

import { createSteps } from "../src/steps.js";
import { json, overview } from "./request-support.js";

it.each([
  {
    mode: "heat",
    command: { heatTarget: 21 },
    before: { heatTarget: 20 },
    after: { heatTarget: 21 },
    from: "20 °C",
    to: "21 °C",
  },
  {
    mode: "cool",
    command: { coolTarget: 24 },
    before: { coolTarget: 25 },
    after: { coolTarget: 24 },
    from: "25 °C",
    to: "24 °C",
  },
  {
    mode: "auto",
    command: { heatTarget: 20, coolTarget: 24 },
    before: { heatTarget: 19, coolTarget: 25 },
    after: { heatTarget: 20, coolTarget: 24 },
    from: "19–25 °C",
    to: "20–24 °C",
  },
])(
  "describes $mode targets in the command and before-and-after summary",
  ({ mode, command, before, after, from, to }) => {
    const steps = createSteps({ language: "en", onChange: () => {} });
    const device = {
      ...overview.devices[0]!,
      name: "Office Thermostat",
      capabilities: [
        { id: "thermostat", kind: "thermostat", state: { mode, ...before } },
      ],
    };
    steps.tool("home_overview", {})(json({ ...overview, devices: [device] }));
    steps.tool("device_command", {
      device: device.id,
      capability: "thermostat",
      command,
    })(
      json({
        device: device.id,
        kind: "thermostat",
        before: { mode, ...before },
        state: { mode, ...after },
      }),
    );
    expect(steps.finished()).toMatchObject([
      {
        text: `Set Office Thermostat to ${to}`,
        devices: [{ name: "Office Thermostat", before: from, after: to }],
      },
    ]);
  },
);
