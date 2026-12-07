import { describe, expect, it, vi } from "vitest";

import { claimed, testCore } from "./support.js";
import { addWorkflow, runsOf, steps, trigger } from "./workflows-support.js";

async function home(kind: "sensor" | "thermostat") {
  const core = await testCore();
  const { token } = await claimed(core);
  const capability = kind === "sensor" ? "temperature" : "thermostat";
  const field = kind === "sensor" ? "value" : "temperature";
  const { id: device } = core.devices.register("sanctum.example", {
    key: "reading-1",
    name: "Office device",
    type: kind,
    capabilities: [
      {
        id: capability,
        kind,
        features:
          kind === "sensor"
            ? { measures: "temperature" }
            : {
                modes: ["off", "heat"],
                heat: { min: 5, max: 30, step: 0.5 },
              },
      },
    ],
  });
  const report = async (value: number) => {
    core.devices.report("sanctum.example", {
      key: "reading-1",
      states: {
        [capability]:
          kind === "sensor"
            ? { value }
            : {
                mode: "heat",
                temperature: value,
                heatTarget: 20,
                coolTarget: null,
                action: "heating",
              },
      },
    });
    await core.workflows.settled();
  };
  const watch = async (operator: "below" | "above", forSeconds?: number) => {
    const { id } = await addWorkflow(core, token, {
      graph: steps(
        trigger("reading", "device", {
          device,
          capability,
          field,
          operator,
          value: 18,
          ...(forSeconds !== undefined && { forSeconds }),
        }),
        {
          id: "on",
          kind: "step",
          piece: "lights",
          config: { place: { kind: "home" }, to: "on" },
        },
      ),
    });
    return async () => {
      await core.workflows.settled();
      return runsOf(core, token, id);
    };
  };
  return { report, watch, field };
}

describe.each(["sensor", "thermostat"] as const)(
  "%s readings in device triggers",
  (kind) => {
    it.each(["below", "above"] as const)(
      "fires %s only when recovery crosses from the last good reading",
      async (operator) => {
        const { report, watch, field } = await home(kind);
        const outside = operator === "below" ? 19 : 17;
        const inside = operator === "below" ? 17 : 19;
        await report(outside);
        const runs = await watch(operator);
        await report(inside);
        expect(await runs()).toHaveLength(1);

        await report(-300);
        await report(-301);
        expect(await runs()).toHaveLength(1);
        await report(inside);
        expect(await runs()).toHaveLength(1);

        await report(outside);
        await report(-300);
        await report(inside);
        const recovered = await runs();
        expect(recovered).toHaveLength(2);
        expect(recovered[0]!.trigger.data).toMatchObject({
          before: { [field]: outside },
          after: { [field]: inside },
        });
      },
    );

    it.each(["error", "inside", "outside"] as const)(
      "keeps a held trigger through a reading error until a good reading undoes it: %s",
      async (recovery) => {
        const { report, watch } = await home(kind);
        await report(19);
        const runs = await watch("below", 10);
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
          await report(17);
          await vi.advanceTimersByTimeAsync(4_000);
          await report(-300);
          await vi.advanceTimersByTimeAsync(1_000);
          if (recovery !== "error") {
            await report(recovery === "inside" ? 17 : 19);
          }
          expect(await runs()).toHaveLength(0);
          await vi.advanceTimersByTimeAsync(5_000);
          expect(await runs()).toHaveLength(recovery === "outside" ? 0 : 1);
        } finally {
          vi.useRealTimers();
        }
      },
    );
  },
);

describe("a thermostat in a reading error", () => {
  it("still fires a trigger on its mode, keeping the temperature it last read", async () => {
    const core = await testCore();
    const { token } = await claimed(core);
    const { id: device } = core.devices.register("sanctum.example", {
      key: "stat-1",
      name: "Office thermostat",
      type: "thermostat",
      capabilities: [
        {
          id: "thermostat",
          kind: "thermostat",
          features: {
            modes: ["off", "heat"],
            heat: { min: 5, max: 30, step: 0.5 },
          },
        },
      ],
    });
    const report = async (mode: "off" | "heat", temperature: number) => {
      core.devices.report("sanctum.example", {
        key: "stat-1",
        states: {
          thermostat: {
            mode,
            temperature,
            heatTarget: 20,
            coolTarget: null,
            action: "idle",
          },
        },
      });
      await core.workflows.settled();
    };
    await report("heat", 19);
    const { id } = await addWorkflow(core, token, {
      graph: steps(
        trigger("off", "device", {
          device,
          capability: "thermostat",
          field: "mode",
          operator: "equals",
          value: "off",
        }),
        {
          id: "on",
          kind: "step",
          piece: "lights",
          config: { place: { kind: "home" }, to: "on" },
        },
      ),
    });

    await report("heat", -300);
    await report("off", -300);
    await core.workflows.settled();

    const runs = await runsOf(core, token, id);
    expect(runs).toHaveLength(1);
    expect(runs[0]!.trigger.data).toMatchObject({
      before: { mode: "heat", temperature: 19 },
      after: { mode: "off", temperature: 19 },
    });
  });
});
