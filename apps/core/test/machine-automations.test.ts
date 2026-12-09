import type { DeviceRegistration, WorkflowNode } from "@meetsanctum/app-sdk";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { draws, washerHome } from "./cycles-support.js";
import { radio } from "./devices-support.js";
import { loadAppPackage } from "./runner-apps.js";
import { claimed, fixtureApps, get, post, testCore } from "./support.js";
import { call, heard, keeper } from "./workflows-kept-support.js";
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

async function home(permissions?: string[]) {
  const context = await washerHome();
  const { core } = context;
  if (permissions) {
    heard.length = 0;
    await core.startApps([keeper(permissions)]);
    for (const permission of permissions) {
      const response = await post(
        core,
        "/api/apps/test.keeper/permissions/update",
        { permission, granted: true },
        context.maya,
      );
      expect(response.statusCode).toBe(200);
    }
  }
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
  return { ...context, runs, workflow };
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

  it("doesn't start again for a running programme restored after a restart", async () => {
    const { core, token, id, workflow, advance, runs } = await when("starts");
    await draws(2000);
    await advance(minute);
    const original = await runs();
    expect(original).toHaveLength(1);
    const cycle = core.devices.get(id)!.cycle;
    expect(cycle?.state).toBe("running");
    vi.useRealTimers();
    await core.stop();

    const restarted = await testCore({
      dataDir: core.dataDir,
      startsAt: core.now().toISOString(),
      apps: await Promise.all(
        ["lamps", "panel"].map((app) =>
          loadAppPackage(join(fixtureApps, app), "system"),
        ),
      ),
    });
    radio.clock = restarted.now;
    await restarted.workflows.settled();
    expect(restarted.devices.get(id)!.cycle).toEqual(cycle);
    expect(await runsOf(restarted, token, workflow.id)).toEqual(original);

    restarted.advance(minute);
    await draws(1800);
    await restarted.workflows.settled();
    expect(await runsOf(restarted, token, workflow.id)).toEqual(original);

    await draws(0, false);
    await draws(2000);
    restarted.advance(minute);
    await draws(1800);
    await restarted.workflows.settled();
    expect(await runsOf(restarted, token, workflow.id)).toHaveLength(2);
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

  it.each([
    {
      name: "an unmetered machine",
      capabilities: [{ id: "switch", kind: "switch", features: {} }],
    },
    {
      name: "a machine with two switches",
      capabilities: [
        { id: "first", kind: "switch" },
        { id: "second", kind: "switch" },
        { id: "meter", kind: "power", features: { energy: true } },
      ],
    },
  ] satisfies {
    name: string;
    capabilities: DeviceRegistration["capabilities"];
  }[])("can't save a cycle trigger for $name", async ({ capabilities }) => {
    const core = await testCore();
    const { token } = await claimed(core);
    const { id } = core.devices.register("sanctum.example", {
      key: "washer",
      name: "Washer",
      type: "washing-machine",
      capabilities,
    });
    expect(core.devices.get(id)!.type).toBe("washing-machine");
    const response = await post(
      core,
      "/api/workflows/add",
      {
        name: "Test",
        graph: steps(
          trigger("cycle", "cycle", { device: id, event: "starts" }),
          lightsOn,
        ),
      },
      { token },
    );
    expect(response.statusCode).toBe(400);
    expect(response.json().problems).toEqual([
      { node: "cycle", field: "device", code: "device_cannot", device: id },
    ]);
  });
});

describe("a cycle trigger an app keeps", () => {
  it.each([false, true])(
    "needs power read without requiring switch read (switch read: %s)",
    async (switchRead) => {
      const { core, maya, id } = await home([
        "workflows.manage",
        "devices.read:power",
        ...(switchRead ? ["devices.read:switch"] : []),
      ]);
      const keep = () =>
        call(core, maya, "keeper.keep", {
          key: "cycle",
          name: "Machine starts",
          graph: steps(
            trigger("cycle", "cycle", { device: id, event: "starts" }),
            {
              id: "listen",
              kind: "step",
              app: "test.keeper",
              piece: "keeper.listen",
              config: { text: "starts" },
            },
          ),
        });
      expect((await keep()).statusCode).toBe(200);
      await draws(2000);
      core.advance(minute);
      await draws(1800);
      await core.workflows.settled();
      expect(heard).toEqual(["starts"]);
    },
  );

  it.each(["starts", "finishes"] as const)(
    "suspends %s when power read is revoked and resumes when restored",
    async (event) => {
      const { core, maya, id, advance } = await home([
        "workflows.manage",
        "devices.read:power",
        "devices.read:switch",
      ]);
      const kept = await call(core, maya, "keeper.keep", {
        key: "cycle",
        name: "Machine cycle",
        graph: steps(trigger("cycle", "cycle", { device: id, event }), {
          id: "listen",
          kind: "step",
          app: "test.keeper",
          piece: "keeper.listen",
          config: { text: event },
        }),
      });
      expect(kept.statusCode).toBe(200);
      const workflow = kept.json() as { id: string };
      const permission = (granted: boolean) =>
        post(
          core,
          "/api/apps/test.keeper/permissions/update",
          { permission: "devices.read:power", granted },
          maya,
        );
      const programme = async () => {
        await draws(2000);
        await advance(minute);
        await draws(1);
        await advance(5 * minute);
        await core.workflows.settled();
      };
      await programme();
      expect(heard).toEqual([event]);
      expect((await permission(false)).statusCode).toBe(200);
      expect(core.workflows.get(workflow.id).suspended).toEqual([
        {
          node: "cycle",
          field: null,
          code: "not_held",
          app: "test.keeper",
          permission: "devices.read:power",
        },
      ]);
      await programme();
      expect(heard).toEqual([event]);
      expect(await runsOf(core, maya.token, workflow.id)).toHaveLength(1);
      expect(
        (
          await call(core, maya, "keeper.keep", {
            key: "without-power",
            name: "Machine cycle",
            graph: core.workflows.get(workflow.id).graph,
          })
        ).statusCode,
      ).toBe(500);
      expect(core.logs.join("\n")).toContain(
        '"permission":"devices.read:power"',
      );

      expect((await permission(true)).statusCode).toBe(200);
      await programme();
      expect(heard).toEqual([event, event]);
      expect(await runsOf(core, maya.token, workflow.id)).toHaveLength(2);
    },
  );
});
