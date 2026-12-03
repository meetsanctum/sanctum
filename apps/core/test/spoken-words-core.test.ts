import {
  aiAssistantPermission,
  assistantAppId,
  defineAction,
  defineApp,
  modelsUsePermission,
  moodRunSchema,
  moodType,
  registerPermission,
  type AppContext,
  type ListenStep,
  type VoiceRun,
} from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";
import { z } from "zod";

import { base, running, useCleanUps } from "./app-apart-support.js";
import { openLive } from "./devices-support.js";
import { fakeManager } from "./manager-support.js";
import { fakeSources, officeMac } from "./models-support.js";
import { fakePiper, fakeSpeechToPhrase } from "./speech-support.js";
import { claimed, deferredDelivery, get, post, testCore } from "./support.js";

// Speech recognition in a running core: once the Assistant, with its
// sentences, runs and a smart speaker listens, the core wants
// Speech-to-Phrase and Piper, teaches Speech-to-Phrase the Assistant's
// sentences with the home's names, and hears a speaker's run with it.
// Once it has learned them, the core wants Parakeet too, for speech
// Speech-to-Phrase knows no sentence of.

useCleanUps();

it("teaches the Assistant's sentences and hears a speaker's words with them", async () => {
  const asked: string[] = [];
  const openQuestion = "what's the weather tomorrow";
  const modelReply = "Would you like the forecast for your home?";
  const sources = fakeSources();
  sources.ollama.answer = { text: [modelReply] };
  const assistant = defineApp({
    ...base,
    id: assistantAppId,
    name: "Assistant",
    permissions: [
      {
        id: aiAssistantPermission,
        reason: "To do what you ask.",
        needed: true,
      },
      {
        id: modelsUsePermission,
        reason: "To answer questions.",
        needed: true,
      },
    ],
    actions: [],
    sentences: {
      en: [
        "turn (on|off) the {room} lights",
        "turn (on|off) [the] {light}",
        "set the mood to {mood}",
      ],
    },
    async requests(ctx, request) {
      asked.push(request.text);
      if (request.text === openQuestion) {
        const text = await ctx.models
          .answer({ messages: [{ role: "user", content: request.text }] })
          .text();
        await request.reply({ text });
        return;
      }
      await request.reply({ text: "Done", confirmation: true });
    },
  });
  let driverCtx: AppContext | undefined;
  // It keeps moods of the standard type too, which speech recognition
  // learns by name whatever app keeps them.
  const setMood = defineAction({
    id: "example.setMood",
    title: "Set a mood",
    tier: "write",
    input: z.object({}),
    output: moodRunSchema,
    runs: moodType.id,
    async run() {
      return { switched: 0, failed: [] };
    },
  });
  const mood = (name: string) =>
    driverCtx!.entities.publish({
      type: moodType.id,
      key: "evening",
      name,
      state: {
        placeId: "office",
        icon: "moon",
        name,
        order: 0,
        active: false,
        input: {},
      },
    });
  const driver = defineApp({
    ...base,
    id: "sanctum.example",
    permissions: [
      { id: registerPermission, reason: "To register devices.", needed: true },
    ],
    actions: [setMood],
    provides: { entities: [moodType] },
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
            features: { listens: true, announces: true, mutes: true },
          },
        ],
      } as never);
      await ctx.devices.register({
        key: "lamp",
        name: "Office Lamp",
        type: "light",
        capabilities: [{ id: "light", kind: "light", features: {} }],
      } as never);
    },
    driver: { command: async () => undefined },
  });

  let known = "turn off the office lamp";
  const firstLesson = deferredDelivery();
  const acknowledgeLesson = deferredDelivery();
  const stp = await fakeSpeechToPhrase({
    transcript: () => known,
    beforeTrain() {
      firstLesson.resolve();
      return acknowledgeLesson.promise;
    },
  });
  let openWords = openQuestion;
  const parakeet = await fakeSpeechToPhrase({
    transcript: () => openWords,
    voiceAfter: null,
    endAfter: null,
  });
  const piper = await fakePiper([]);
  let live: Awaited<ReturnType<typeof openLive>> | undefined;
  try {
    const { manager } = fakeManager();
    const hostStatus = await manager.hostStatus();
    const wanted = new Set<string>();
    let parakeetFailed = false;
    manager.serviceUrl = async (name) =>
      name === "piper" && wanted.has("piper") ? piper.url : null;
    manager.serviceConnection = async (name) =>
      name === "speech-to-phrase" && wanted.has(name)
        ? { state: "running", url: stp.url, token: "secret" }
        : name === "parakeet" && wanted.has(name)
          ? parakeetFailed
            ? { state: "failed", url: null, token: null }
            : { state: "running", url: parakeet.url, token: null }
          : { state: "starting", url: null, token: null };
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
    const wantServiceForCore = vi.fn(async (name: string) => {
      wanted.add(name);
    });
    manager.wantServiceForCore = wantServiceForCore;
    manager.releaseServiceForCore = vi.fn(async (name: string) => {
      wanted.delete(name);
    });
    const core = await testCore({
      manager,
      modelFetchers: sources.fetchers,
      allowed: false,
      speakerPort: 0,
      speechRetrainAfterMs: 100,
      apps: [
        { app: assistant, origin: "official" },
        { app: driver, origin: "official" },
      ],
    });
    const home = await claimed(core);
    live = await openLive(core, home.token);
    const { messages } = live;
    await running(core, assistantAppId);
    await running(core, "sanctum.example");

    const added = await post(
      core,
      "/api/models/sources",
      {
        kind: "computer",
        address: officeMac,
        computer: "Office Mac",
        model: "qwen3:8b",
      },
      home,
    );
    expect(added.statusCode).toBe(200);
    await vi.waitFor(() =>
      expect(core.models.info().sources[0]?.check).toBeDefined(),
    );

    await firstLesson.promise;
    expect(wantServiceForCore.mock.calls.map(([name]) => name)).not.toContain(
      "parakeet",
    );
    acknowledgeLesson.resolve();

    // The names come as they register; a change retrains a minute later.
    await vi.waitFor(
      () =>
        expect(stp.lessons[0]).toEqual({
          language: "en",
          backend: "nemo",
          model: "stt_en_parakeet_tdt_ctc_110m",
          templates: ["turn (on|off) [the] {light}"],
          // The name the core gave the lamp as it registered.
          lists: {
            light: core.devices
              .list()
              .filter((device) => device.type === "light")
              .map((device) => device.name),
          },
        }),
      { timeout: 5_000 },
    );
    await vi.waitFor(() =>
      expect(wanted).toEqual(
        new Set(["speech-to-phrase", "piper", "parakeet"]),
      ),
    );
    // The Assistant's Setup offers what only the model answers from here.
    const hearing = async () =>
      (await get(core, "/api/speech/hearing", home)).json();
    const ready = {
      state: "ready",
      language: "en",
      speechLanguage: "en",
      activeLanguage: "en",
    };
    const hearsAll = { ...ready, openSpeech: true };
    await vi.waitFor(async () => expect(await hearing()).toEqual(hearsAll));
    // Pages hear of it live, also when only open speech changed.
    const told = () =>
      messages.flatMap((message) =>
        message.type === "hearing" ? [message.hearing] : [],
      );
    expect(told().slice(-2)).toEqual([ready, hearsAll]);

    const wake = () =>
      driverCtx!.audio.listen("speaker", { wakeWord: "Okay Nabu" });
    const run = (await vi.waitFor(async () => {
      const opened = await wake();
      expect(opened.accepted).toBe(true);
      return opened;
    })) as VoiceRun;
    expect(run.accepted).toBe(true);
    for (let i = 0; i < 3; i += 1) run.send(new Uint8Array(3_200));
    const steps: ListenStep[] = [];
    for await (const step of run.steps()) {
      steps.push(step);
      if (step.step === "reply") break;
    }
    expect(steps.slice(0, 2)).toEqual([
      { step: "stopped" },
      { step: "heard", text: "turn off the office lamp" },
    ]);
    expect(asked).toEqual(["turn off the office lamp"]);
    expect(steps.at(-1)).toMatchObject({ step: "reply", text: "Done" });
    await run.close("played");

    // Speech it knows no sentence of: Parakeet hears the same sound.
    known = "";
    const open = await wake();
    if (!open.accepted) throw new Error("Speaker run refused");
    const recording = [1, 2, 3].map((value) => Buffer.alloc(3_200, value));
    for (const chunk of recording) open.send(chunk);
    const openSteps: ListenStep[] = [];
    for await (const step of open.steps()) {
      openSteps.push(step);
      if (step.step === "reply") break;
    }
    expect(openSteps.slice(0, 2)).toEqual([
      { step: "stopped" },
      { step: "heard", text: openQuestion },
    ]);
    expect(asked.at(-1)).toBe(openQuestion);
    expect(openSteps.at(-1)).toMatchObject({ step: "reply", text: modelReply });
    expect(
      Buffer.concat(
        parakeet.heard
          .filter((event) => event.type === "audio-chunk")
          .map((event) => event.payload),
      ),
    ).toEqual(Buffer.concat(recording));
    await open.close("played");

    // A spoken follow-up keeps its words even when a known sentence matches.
    known = "turn off the office lamp";
    openWords = "yes please";
    const followUp = await wake();
    if (!followUp.accepted) throw new Error("Speaker run refused");
    for (const chunk of recording) followUp.send(chunk);
    for await (const step of followUp.steps()) {
      if (step.step === "reply") break;
    }
    expect(asked.at(-1)).toBe(openWords);
    await followUp.close("played");

    // A run that finds Parakeet failed takes the mark away.
    known = "";
    parakeetFailed = true;
    const failedRun = await wake();
    if (!failedRun.accepted) throw new Error("Speaker run refused");
    for (const chunk of recording) failedRun.send(chunk);
    const failedSteps: ListenStep[] = [];
    for await (const step of failedRun.steps()) failedSteps.push(step);
    await failedRun.close("done");
    expect(failedSteps).toContainEqual({
      step: "error",
      error: "not-understood",
    });
    await vi.waitFor(() => expect(told().at(-1)).toEqual(ready));
    parakeetFailed = false;
    known = "turn off the office lamp";

    const room = await post(
      core,
      "/api/places/rooms/add",
      { name: "Office" },
      home,
    );
    expect(room.statusCode).toBe(200);
    const { id } = room.json() as { id: string };
    await vi.waitFor(() =>
      expect(stp.lessons.at(-1)).toMatchObject({ lists: { room: ["Office"] } }),
    );
    const renamed = await post(
      core,
      "/api/places/rooms/update",
      { id, name: "Study" },
      home,
    );
    expect(renamed.statusCode).toBe(200);
    // Wait for the rename on its own so another change can't hide a missed event.
    await vi.waitFor(() =>
      expect(stp.lessons.at(-1)).toMatchObject({ lists: { room: ["Study"] } }),
    );

    // A mood brings its sentence, and a new name retrains.
    await mood("Evening");
    await vi.waitFor(() =>
      expect(stp.lessons.at(-1)).toMatchObject({
        templates: expect.arrayContaining(["set the mood to {mood}"]),
        lists: { mood: ["Evening"] },
      }),
    );
    await mood("Movie Night");
    await vi.waitFor(() =>
      expect(stp.lessons.at(-1)).toMatchObject({
        lists: { mood: ["Movie Night"] },
      }),
    );
    await driverCtx!.entities.remove("evening");
    await vi.waitFor(() => {
      const lesson = stp.lessons.at(-1);
      expect(lesson?.templates).toEqual([
        "turn (on|off) the {room} lights",
        "turn (on|off) [the] {light}",
      ]);
      expect(lesson?.lists).not.toHaveProperty("mood");
    });

    const reportMute = (muted: boolean) =>
      driverCtx!.devices.report({
        key: "speaker",
        availability: "online",
        states: { audio: { muted } },
      });
    async function streaming() {
      const starts = stp.heard.filter(
        (event) => event.type === "audio-start",
      ).length;
      const opened = await wake();
      if (!opened.accepted) throw new Error("Speaker run refused");
      await vi.waitFor(() =>
        expect(
          stp.heard.filter((event) => event.type === "audio-start"),
        ).toHaveLength(starts + 1),
      );
      return opened;
    }
    async function expectCancelled(active: VoiceRun) {
      const collected: ListenStep[] = [];
      for await (const step of active.steps()) collected.push(step);
      expect(collected).toEqual([
        { step: "stopped" },
        { step: "error", error: "failed" },
        { step: "done" },
      ]);
    }

    const mutedRun = await streaming();
    await reportMute(true);
    await expectCancelled(mutedRun);
    await expect(wake()).resolves.toEqual({
      accepted: false,
      refusal: "unavailable",
    });
    await reportMute(false);

    const offRun = await streaming();
    const off = await post(
      core,
      `/api/apps/${assistantAppId}/off`,
      { off: true },
      home,
    );
    expect(off.statusCode).toBe(200);
    await expectCancelled(offRun);
    await vi.waitFor(() => expect(wanted.has("parakeet")).toBe(false));
    expect(await hearing()).not.toHaveProperty("openSpeech");
  } finally {
    acknowledgeLesson.resolve();
    live?.socket.close();
    stp.server.close();
    parakeet.server.close();
    piper.server.close();
  }
});
