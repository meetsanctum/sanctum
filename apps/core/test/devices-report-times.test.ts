import { expect, it } from "vitest";

import { testCore } from "./support.js";

it("timestamps each probe's reports separately, including unchanged readings", async () => {
  const core = await testCore();
  const registration = {
    key: "pipes",
    name: "Heating",
    type: "sensor",
    capabilities: ["flow", "back"].map((id) => ({
      id,
      kind: "sensor" as const,
      features: { measures: "temperature" as const },
    })),
  };
  const { id } = core.devices.register("sanctum.example", registration);
  const parts = () => core.devices.get(id)!.capabilities;
  expect(parts().map((part) => part.reportedAt)).toEqual([null, null]);
  const before = core.now().toISOString();
  core.devices.report("sanctum.example", {
    key: "pipes",
    availability: "online",
    states: { flow: { value: 31 }, back: { value: 28 } },
  });
  core.advance(20 * 60000);
  const after = core.now().toISOString();
  core.devices.report("sanctum.example", {
    key: "pipes",
    states: { flow: { value: 31 } },
  });
  expect(core.devices.get(id)).toMatchObject({
    lastSeenAt: after,
    capabilities: [
      { id: "flow", reportedAt: after, changedAt: before },
      { id: "back", reportedAt: before },
    ],
  });
  core.advance(60000);
  core.devices.report("sanctum.example", { key: "pipes", battery: 86 });
  core.devices.register("sanctum.example", registration);
  expect(parts().map((part) => part.reportedAt)).toEqual([after, before]);
});
