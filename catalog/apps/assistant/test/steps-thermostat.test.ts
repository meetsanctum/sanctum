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

it("says targets in Fahrenheit in a home that uses it", () => {
  const steps = createSteps({ language: "en", onChange: () => {} });
  const device = {
    ...overview.devices[0]!,
    name: "Office Heat Pump",
    capabilities: [{ id: "thermostat", kind: "thermostat" }],
  };
  steps.tool(
    "home_overview",
    {},
  )(
    json({
      ...overview,
      home: { temperatureUnit: "fahrenheit" },
      devices: [device],
    }),
  );
  steps.tool("device_command", {
    device: device.id,
    capability: "thermostat",
    command: { heatTarget: 20, coolTarget: 24 },
  })(
    json({
      device: device.id,
      kind: "thermostat",
      before: { mode: "auto", heatTarget: 19, coolTarget: 25 },
      state: { mode: "auto", heatTarget: 20, coolTarget: 24 },
    }),
  );
  expect(steps.finished()).toMatchObject([
    {
      text: "Set Office Heat Pump to 68–75.2 °F",
      devices: [{ before: "66.2–77 °F", after: "68–75.2 °F" }],
    },
  ]);
});

it.each([
  { language: "en", mode: "off", text: "Turned off Office Heat Pump" },
  { language: "en", mode: "cool", text: "Set Office Heat Pump to cool" },
  { language: "en", mode: "auto", text: "Set Office Heat Pump to auto" },
  {
    language: "de",
    mode: "cool",
    text: "Office Heat Pump auf Kühlen gestellt",
  },
] as const)(
  "names a change of mode alone ($language, $mode)",
  ({ language, mode, text }) => {
    const steps = createSteps({ language, onChange: () => {} });
    const device = {
      ...overview.devices[0]!,
      name: "Office Heat Pump",
      capabilities: [{ id: "thermostat", kind: "thermostat" }],
    };
    steps.tool("home_overview", {})(json({ ...overview, devices: [device] }));
    steps.tool("device_command", {
      device: device.id,
      capability: "thermostat",
      command: { mode },
    })(json({ device: device.id, kind: "thermostat" }));
    expect(steps.finished()).toMatchObject([{ text }]);
  },
);
