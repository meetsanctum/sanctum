import type { WorkflowNode } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { draws, washerHome } from "./cycles-support.js";
import { get, post } from "./support.js";
import { addWorkflow, runsOf, steps, trigger } from "./workflows-support.js";

// A machine in automations: a workflow starts as a washing machine, a
// dryer or a dishwasher starts a programme, or as it finishes one, as the
// core tells from its plug's power. A cycle cut short has not finished,
// and only a machine whose plug measures can be named.

const minute = 60_000;

const lightsOn: WorkflowNode = {
  id: "on",
  kind: "step",
  piece: "lights",
  config: { place: { kind: "home" }, to: "on" },
};

type Piece = {
  kind: string;
  app: string | null;
  id: string;
  title: string;
  sentence?: string;
  config: { properties: Record<string, Record<string, unknown>> };
  presets: { title: string; sentence?: string; config: object }[];
};

afterEach(() => {
  vi.useRealTimers();
});

async function home() {
  const context = await washerHome();
  const { core } = context;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const advance = async (ms: number) => {
    core.advance(ms);
    await vi.advanceTimersByTimeAsync(ms);
  };
  return { ...context, token: context.maya.token, advance };
}

async function when(event: "starts" | "finishes") {
  const context = await home();
  const { core, token, id } = context;
  const workflow = await addWorkflow(core, token, {
    graph: steps(trigger("cycle", "cycle", { device: id, event }), lightsOn),
  });
  const runs = async () => {
    await core.workflows.settled();
    return runsOf(core, token, workflow.id);
  };
  return { ...context, runs };
}

describe("the cycle trigger", () => {
  it("offers Starts and Finishes for a machine, in each language", async () => {
    const { core, token } = await home();
    const pieces = (
      await get(core, "/api/workflows/pieces", { token })
    ).json() as Piece[];
    const piece = pieces.find(
      (each) =>
        each.kind === "trigger" && each.app === null && each.id === "cycle",
    )!;

    expect(piece.title).toBe("A machine starts or finishes");
    expect(piece.config.properties.device).toMatchObject({
      names: "device",
      machine: true,
    });
    expect(
      piece.presets.map(({ title, sentence, config }) => [
        title,
        sentence,
        config,
      ]),
    ).toEqual([
      ["Starts", "{device} starts", { event: "starts" }],
      ["Finishes", "{device} finishes", { event: "finishes" }],
    ]);

    const german = core.workflows
      .pieces("de")
      .find((each) => each.app === null && each.id === "cycle")!;
    expect(german.presets.map(({ title }) => title)).toEqual([
      "Startet",
      "Ist fertig",
    ]);
  });

  it("starts a workflow once, as the machine starts", async () => {
    const { advance, runs, id } = await when("starts");

    await draws(2000);
    await advance(minute - 1);
    expect(await runs()).toEqual([]);
    await advance(1);
    const [run, ...more] = await runs();
    expect(more).toEqual([]);
    expect(run!.trigger.data).toMatchObject({ device: id, event: "starts" });

    // Running on, and finishing, start nothing more.
    await draws(1800);
    await draws(1);
    await advance(5 * minute);
    expect(await runs()).toHaveLength(1);
  });

  it("starts a workflow as the machine finishes, not as it starts", async () => {
    const { advance, runs, id } = await when("finishes");

    await draws(2000);
    await advance(minute);
    expect(await runs()).toEqual([]);
    await draws(1);
    await advance(5 * minute - 1);
    expect(await runs()).toEqual([]);
    await advance(1);
    const [run, ...more] = await runs();
    expect(more).toEqual([]);
    expect(run!.trigger.data).toMatchObject({ device: id, event: "finishes" });

    // Its Finished running out starts nothing.
    await advance(12 * 60 * minute);
    expect(await runs()).toHaveLength(1);
  });

  it("doesn't start as finished when the machine is cut short", async () => {
    const { advance, runs } = await when("finishes");

    await draws(2000);
    await advance(minute);
    await draws(0, false);
    await advance(10 * minute);
    expect(await runs()).toEqual([]);
  });

  it("can't name a device whose programme the core can't tell", async () => {
    const { core, token, id } = await home();
    const devices = (await get(core, "/api/devices", { token })).json() as {
      id: string;
    }[];
    const lamp = devices.find((each) => each.id !== id)!.id;

    const response = await post(
      core,
      "/api/workflows/add",
      {
        name: "Test",
        graph: steps(
          trigger("cycle", "cycle", { device: lamp, event: "finishes" }),
          lightsOn,
        ),
      },
      { token },
    );
    expect(response.statusCode).toBe(400);
    expect(response.json().problems).toEqual([
      expect.objectContaining({
        node: "cycle",
        field: "device",
        code: "device_cannot",
        device: lamp,
      }),
    ]);
  });
});
