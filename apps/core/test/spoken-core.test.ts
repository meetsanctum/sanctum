import {
  aiAssistantPermission,
  announcePermission,
  assistantAppId,
  controlPermission,
  defineApp,
  registerPermission,
  type AppContext,
  type AssistantRequestCall,
  type ListenStep,
  type RequestContext,
  type VoiceRun,
} from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";

import { readChime, type Chime } from "../src/speech/chimes.js";
import { createFlacEncoder } from "../src/speech/flac.js";
import { base, running, useCleanUps } from "./app-apart-support.js";
import { fakeManager } from "./manager-support.js";
import { fakePiper } from "./speech-support.js";
import { claimed, deferredResult, post, testCore } from "./support.js";

// A smart speaker someone asks, end to end in a running core: its driver
// opens a run, the core hears the words, Sanctum's Assistant answers for the
// speaker with the speaker's room, and the reply is the run's to play.

useCleanUps();

it("answers a smart speaker's request through the Assistant, for the speaker, in its room", async () => {
  const asked: Omit<AssistantRequestCall, "reply" | "signal">[] = [];
  const afterPlayback = deferredResult<void>();
  const commandResult = deferredResult<unknown>();
  const finishCommand = deferredResult<void>();
  const commandStarted = vi.fn();
  let nextRequest:
    | ((ctx: RequestContext, request: AssistantRequestCall) => Promise<void>)
    | undefined;
  const assistant = defineApp({
    ...base,
    id: assistantAppId,
    name: "Assistant",
    permissions: [{ id: aiAssistantPermission, reason: "To do what you ask." }],
    actions: [],
    async requests(ctx, request) {
      const handle = nextRequest;
      nextRequest = undefined;
      if (handle) return handle(ctx, request);
      if (asked.length > 0) throw new Error("Could not answer");
      const { reply: _reply, signal: _signal, ...words } = request;
      asked.push(words);
      // Its tools act for the speaker while its request lasts.
      const overview = await ctx.ai.call("home_overview");
      const rooms = (JSON.parse(overview.text) as { rooms: unknown[] }).rooms;
      await request.reply({
        text: `${rooms.length} room, from ${request.from.name}`,
      });
      await afterPlayback.promise;
      try {
        commandResult.resolve(
          await ctx.ai.call("device_command", {
            device: lampId,
            capability: "light",
            command: { on: false },
          }),
        );
      } catch (error) {
        commandResult.resolve(error);
      }
    },
  });
  const errorChimeUrl = deferredResult<string>();
  let driverCtx: AppContext | undefined;
  let lampId = "";
  const driver = defineApp({
    ...base,
    id: "sanctum.example",
    permissions: [
      { id: registerPermission, reason: "To register the test devices." },
    ],
    actions: [],
    start: async (ctx) => {
      driverCtx = ctx;
      await ctx.devices.register({
        key: "speaker",
        name: "Office Speaker",
        type: "smart-speaker",
        capabilities: [
          {
            id: "audio",
            kind: "audio",
            features: { listens: true, announces: true },
          },
        ],
      } as never);
      await ctx.devices.register({
        key: "lamp",
        name: "Office Lamp",
        type: "light",
        capabilities: [{ id: "light", kind: "light", features: {} }],
      } as never);
      await ctx.devices.report({
        key: "lamp",
        availability: "online",
        states: { light: { on: true } },
      } as never);
    },
    driver: {
      command: async (ctx, command) => {
        if (command.kind === "audio" && "announce" in command.command) {
          errorChimeUrl.resolve(command.command.announce.url);
          return;
        }
        const on = command.kind === "light" && command.command.on === true;
        if (on) {
          commandStarted();
          await finishCommand.promise;
        }
        await ctx.devices.report({
          key: command.key,
          availability: "online",
          states: { light: { on } },
        } as never);
      },
    },
  });

  const { server, url: serviceUrl } = await fakePiper([]);
  try {
    const { manager } = fakeManager();
    const hostStatus = await manager.hostStatus();
    let piperRunning = false;
    manager.serviceUrl = async () => (piperRunning ? serviceUrl : null);
    manager.hostStatus = async () => ({
      ...hostStatus,
      network: {
        interface: "lo",
        kind: "other",
        address: "127.0.0.1",
        cidr: "127.0.0.1/32",
        signalDbm: null,
        speedMbps: null,
      },
    });
    manager.wantServiceForCore = vi.fn(async () => {
      piperRunning = true;
    });
    manager.releaseServiceForCore = vi.fn(async () => {
      piperRunning = false;
    });
    const core = await testCore({
      manager,
      speakerPort: 0,
      apps: [
        { app: assistant, origin: "official" },
        { app: driver, origin: "official" },
      ],
      // Hears what was said once the first sound comes.
      transcriber: () => async (run) => {
        for await (const _sound of run.sound) run.stopListening();
        return "turn off the lights";
      },
    });
    const maya = await claimed(core);
    await running(core, assistantAppId);
    await running(core, "sanctum.example");
    const announcements = await post(
      core,
      "/api/agents/can-use/area",
      { id: announcePermission, on: false },
      maya,
    );
    expect(announcements.statusCode).toBe(200);
    await vi.waitFor(() => expect(piperRunning).toBe(true));
    const speaker = core.devices
      .list()
      .find((device) => device.type === "smart-speaker")!;
    lampId = core.devices.list().find((device) => device.type === "light")!.id;
    const room = (
      await post(core, "/api/places/rooms/add", { name: "Office" }, maya)
    ).json() as { id: string };
    await post(
      core,
      "/api/devices/update",
      { id: speaker.id, roomId: room.id },
      maya,
    );

    const wake = () =>
      driverCtx!.audio.listen("speaker", {
        wakeWord: "Okay Nabu",
      });
    const run = (await wake()) as VoiceRun;
    expect(run.accepted).toBe(true);
    run.send(new Uint8Array(3_200));
    const steps: ListenStep[] = [];
    for await (const step of run.steps()) {
      steps.push(step);
      if (step.step === "reply") break;
    }

    expect(asked).toEqual([
      {
        text: "turn off the lights",
        language: "en",
        how: "spoken",
        thread: expect.stringMatching(/^[0-9a-f-]{36}$/),
        room: { id: room.id, name: "Office" },
        from: { kind: "speaker", name: "Office Speaker" },
        earlier: [],
      },
    ]);
    const reply = steps.at(-1);
    if (reply?.step !== "reply") throw new Error("No reply");
    expect(reply.text).toBe("1 room, from Office Speaker");
    const audio = await fetch(reply.url);
    expect(audio.headers.get("content-type")).toBe("audio/flac");
    await audio.arrayBuffer();
    // The driver reports when the speaker finishes playing the reply.
    await run.close("played");
    const finished: ListenStep[] = [];
    for await (const step of run.steps()) finished.push(step);
    expect(finished.at(-1)).toEqual({ step: "done" });
    expect(finished.some((step) => step.step === "error")).toBe(false);

    await vi.waitFor(() =>
      expect(
        core.activity
          .recent()
          .find((entry) => entry.action === "device.request"),
      ).toMatchObject({
        outcome: "ok",
        subjectId: speaker.id,
        clientName: "Office Speaker",
        detail: {
          capability: "audio",
          capabilityKind: "audio",
          finishedPlayingMs: expect.any(Number),
        },
      }),
    );
    afterPlayback.resolve();
    const command = await commandResult.promise;
    expect(command).toHaveProperty("text");
    expect(command).not.toHaveProperty("isError", true);
    // Its tool's call is the Assistant's, asked from the speaker.
    const tools = core.activity
      .recent()
      .filter((entry) => entry.actor?.startsWith("assistant-run:"));
    expect(tools.length).toBeGreaterThan(0);
    for (const entry of tools) {
      expect(core.activityViews.info(entry).who).toMatchObject({
        kind: "agent",
        askedBy: { kind: "speaker", id: speaker.id, name: "Office Speaker" },
      });
    }

    const askSpeaker = async (handle: NonNullable<typeof nextRequest>) => {
      nextRequest = handle;
      const voice = await wake();
      if (!voice.accepted) throw new Error(voice.refusal);
      voice.send(new Uint8Array(3_200));
      for await (const step of voice.steps()) {
        if (step.step === "reply") return { voice, step };
      }
      throw new Error("No reply");
    };
    const turnOn = (ctx: RequestContext) =>
      ctx.ai.call("lights", { place: { kind: "home" }, to: "on" });
    const allowLights = async (on: boolean) => {
      const response = await post(
        core,
        "/api/agents/can-use/area",
        { id: controlPermission("light"), on },
        maya,
      );
      expect(response.statusCode).toBe(200);
    };
    await allowLights(false);
    const denied = await askSpeaker(async (ctx, request) => {
      const result = await turnOn(ctx);
      expect(result.refusal).toEqual({
        code: "areas_off",
        areas: [controlPermission("light")],
      });
      await request.reply({ text: "Light control is off.", problem: true });
    });
    expect(denied.step.text).toBe("Light control is off.");
    await (await fetch(denied.step.url)).arrayBuffer();
    await denied.voice.close("played");
    await allowLights(true);

    const missing = await askSpeaker(async (ctx, request) => {
      const result = await ctx.ai.call("restore", { change: "missing" });
      expect(result.refusal).toEqual({ code: "change_gone", asked: true });
      await request.reply({
        text: "There's nothing to put back.",
        problem: true,
      });
    });
    expect(missing.step.text).toBe("There's nothing to put back.");
    await (await fetch(missing.step.url)).arrayBuffer();
    await missing.voice.close("played");

    const acted = deferredResult<Awaited<ReturnType<typeof turnOn>>>();
    const acting = await askSpeaker(async (ctx, request) => {
      const result = await turnOn(ctx);
      await request.reply({ text: "Turned on the lights", confirmation: true });
      acted.resolve(result);
    });
    expect(acting.step.text).toBe("");
    expect(commandStarted).toHaveBeenCalledOnce();
    const success = await fetch(acting.step.url);
    expect(success.headers.get("content-type")).toBe("audio/flac");
    expect(Buffer.from(await success.arrayBuffer())).toEqual(
      encodedChime("success"),
    );
    await acting.voice.close("played");
    finishCommand.resolve();
    expect(await acted.promise).not.toHaveProperty("isError", true);

    const failed = await wake();
    if (!failed.accepted) throw new Error(failed.refusal);
    failed.send(new Uint8Array(3_200));
    const failedSteps: ListenStep[] = [];
    for await (const step of failed.steps()) failedSteps.push(step);
    expect(failedSteps).toContainEqual({ step: "error", error: "failed" });
    expect(failedSteps.at(-1)).toEqual({ step: "done" });
    await failed.close("done");
    const cue = await fetch(await errorChimeUrl.promise);
    expect(cue.status).toBe(200);
    expect(cue.headers.get("content-type")).toBe("audio/flac");
    expect(Buffer.from(await cue.arrayBuffer())).toEqual(encodedChime("error"));
    expect(core.activity.recent()).toContainEqual(
      expect.objectContaining({
        action: "device.request",
        outcome: "failed",
        reason: "failed",
      }),
    );
  } finally {
    afterPlayback.resolve();
    finishCommand.resolve();
    server.close();
  }
}, 12_000);

function encodedChime(chime: Chime) {
  const { rate, samples } = readChime(chime);
  const encoder = createFlacEncoder(rate);
  return Buffer.concat([encoder.push(samples), encoder.end()]);
}
