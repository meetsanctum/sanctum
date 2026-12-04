import {
  aiAssistantPermission,
  assistantAppId,
  defineApp,
  languages,
  registerPermission,
  type AppContext,
  type AssistantRequest,
  type ListenStep,
  type VoiceRun,
} from "@meetsanctum/app-sdk";
import { expect, it, vi } from "vitest";

import { base, running, useCleanUps } from "./app-apart-support.js";
import { openLive } from "./devices-support.js";
import { fakeManager } from "./manager-support.js";
import { fakePiper, fakeSpeechToPhrase } from "./speech-support.js";
import {
  claimed,
  deferredDelivery,
  deferredResult,
  get,
  post,
  sharedClient,
  testCore,
} from "./support.js";

// Household sets the home's language. Speech recognition learns it at once
// and hears in the old one until then. The Assistant can read and follow
// speech status, and requests and replies follow the language in use.

useCleanUps();

async function setup(
  speech: Parameters<typeof fakeSpeechToPhrase>[0],
  { confirm = true } = {},
) {
  const asked: AssistantRequest[] = [];
  const assistantStopped = deferredDelivery();
  const permission = {
    id: aiAssistantPermission,
    reason: "To do what you ask.",
    needed: true,
  };
  const assistant = defineApp({
    ...base,
    id: assistantAppId,
    name: "Assistant",
    permissions: [permission],
    actions: [],
    sentences: {
      en: ["turn (on|off) the {room} lights"],
      de: [
        "schalte das licht im {room} (ein|aus)",
        "schalte {light} (ein|aus)",
      ],
    },
    notUnderstood: {
      en: "I can only help with lights and moods",
      de: "Ich helfe nur mit Licht und Stimmungen",
    },
    async stop() {
      assistantStopped.resolve();
    },
    async requests(_ctx, request) {
      asked.push({ text: request.text, language: request.language } as never);
      await request.reply(
        request.language === "de"
          ? { text: "Das Licht ist an." }
          : { text: "Done", confirmation: confirm },
      );
    },
  });
  let driverCtx: AppContext | undefined;
  const driver = defineApp({
    ...base,
    id: "sanctum.example",
    permissions: [
      { id: registerPermission, reason: "To register devices.", needed: true },
      permission,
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
            features: { listens: true, announces: true, mutes: true },
          },
        ],
      } as never);
    },
    driver: { command: async () => undefined },
  });

  const stp = await fakeSpeechToPhrase(speech);
  const said: unknown[] = [];
  const piper = await fakePiper(said);
  const { manager } = fakeManager();
  const hostStatus = await manager.hostStatus();
  const wanted = new Set<string>();
  manager.serviceUrl = async (name) =>
    name === "piper" && wanted.has("piper") ? piper.url : null;
  manager.serviceConnection = async (name) =>
    name === "speech-to-phrase" && wanted.has(name)
      ? { state: "running", url: stp.url, token: "secret" }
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
  manager.wantServiceForCore = vi.fn(async (name: string) => {
    wanted.add(name);
  });
  manager.releaseServiceForCore = vi.fn(async (name: string) => {
    wanted.delete(name);
  });
  const core = await testCore({
    manager,
    allowed: false,
    speakerPort: 0,
    speechRetrainAfterMs: 100,
    apps: [
      { app: assistant, origin: "official" },
      { app: driver, origin: "official" },
    ],
  });
  const home = await claimed(core);
  await running(core, assistantAppId);
  await running(core, "sanctum.example");
  const room = await post(
    core,
    "/api/places/rooms/add",
    { name: "Office" },
    home,
  );
  expect(room.statusCode).toBe(200);
  await post(
    core,
    "/api/devices/update",
    {
      id: core.devices.list().find((device) => device.type === "smart-speaker")!
        .id,
      roomId: (room.json() as { id: string }).id,
    },
    home,
  );

  // A speaker's run, up to its reply or its end.
  async function ask() {
    const run = (await vi.waitFor(async () => {
      const opened = await driverCtx!.audio.listen("speaker", {
        wakeWord: "Okay Nabu",
      });
      expect(opened.accepted).toBe(true);
      return opened;
    })) as VoiceRun;
    for (let i = 0; i < 3; i += 1) run.send(new Uint8Array(3_200));
    const steps: ListenStep[] = [];
    for await (const step of run.steps()) {
      steps.push(step);
      if (step.step === "reply" || step.step === "done") break;
    }
    await run.close("played");
    return steps;
  }
  const hearing = async () =>
    (await get(core, "/api/speech/hearing", home)).json();

  return {
    core,
    home,
    stp,
    piper,
    said,
    asked,
    ask,
    hearing,
    assistantStopped: assistantStopped.promise,
    close() {
      stp.server.close();
      piper.server.close();
    },
  };
}

it("learns the language Household sets at once, and asks and replies in it", async () => {
  let words = "turn on the office lights";
  const training = deferredResult<void>();
  const started = deferredResult<unknown>();
  const home = await setup({
    transcript: () => words,
    beforeTrain(lesson) {
      if (lesson.language === "de") {
        started.resolve(lesson.lists);
        return training.promise;
      }
    },
  });
  const { socket, messages } = await openLive(home.core, home.home.token);
  try {
    await vi.waitFor(
      async () =>
        expect(await home.hearing()).toEqual({
          state: "ready",
          language: "en",
          speechLanguage: "en",
          activeLanguage: "en",
          openSpeech: true,
        }),
      { timeout: 5_000 },
    );
    expect(home.stp.lessons).toEqual([
      expect.objectContaining({ language: "en" }),
    ]);
    home.core.devices.register("sanctum.example", {
      key: "lamp",
      name: "Desk lamp",
      type: "light",
      capabilities: [{ id: "light", kind: "light", features: {} }],
    });

    const set = await post(
      home.core,
      "/api/places/home/update",
      { language: "de" },
      home.home,
    );
    expect(set.statusCode).toBe(200);
    expect(set.json()).toMatchObject({ language: "de" });
    expect(await started.promise).toEqual({
      room: ["Office"],
      light: ["Licht"],
    });
    expect(await home.hearing()).toEqual({
      state: "downloading",
      language: "de",
      speechLanguage: "de",
      activeLanguage: "en",
    });
    // Speech keeps the voice hearing still hears in, which replies use.
    const germanFallback = {
      type: "synthesize",
      data: {
        text: "Ich helfe nur mit Licht und Stimmungen",
        voice: { name: languages.de.voice },
      },
    };
    const voicesSaid = () =>
      home.said.map(
        (event) =>
          (event as { data: { voice: { name: string } } }).data.voice.name,
      );
    expect(voicesSaid()).not.toContain(languages.de.voice);
    expect(await home.ask()).toContainEqual({ step: "heard", text: words });
    expect(home.asked.at(-1)).toEqual({ text: words, language: "en" });

    training.resolve();
    await vi.waitFor(() =>
      expect(home.stp.lessons.at(-1)).toMatchObject({
        language: "de",
        // The model Sanctum's catalog names for German.
        backend: "nemo",
        model: "stt_de_citrinet_1024",
        templates: [
          "schalte das licht im {room} (ein|aus)",
          "schalte {light} (ein|aus)",
        ],
        lists: { room: ["Office"], light: ["Licht"] },
      }),
    );
    await vi.waitFor(async () =>
      expect(await home.hearing()).toEqual({
        state: "ready",
        language: "de",
        speechLanguage: "de",
        activeLanguage: "de",
        openSpeech: true,
      }),
    );
    await vi.waitFor(() => expect(home.said).toContainEqual(germanFallback));
    await vi.waitFor(() =>
      expect(messages).toContainEqual({
        type: "hearing",
        hearing: {
          state: "ready",
          language: "de",
          speechLanguage: "de",
          activeLanguage: "de",
          openSpeech: true,
        },
      }),
    );

    words = "schalte das licht im office ein";
    const steps = await home.ask();
    expect(steps).toContainEqual({ step: "heard", text: words });
    expect(steps).toContainEqual({
      step: "reply",
      url: expect.any(String),
      text: "Das Licht ist an.",
    });
    expect(home.said).toContainEqual({
      type: "synthesize",
      data: { text: "Das Licht ist an.", voice: { name: languages.de.voice } },
    });
    expect(home.asked.at(-1)).toEqual({ text: words, language: "de" });
    expect(
      home.stp.heard.filter((event) => event.type === "transcribe").at(-1)
        ?.data,
    ).toEqual({ language: "de" });

    // A typed request is in the home's language too.
    const typed = await post(
      home.core,
      "/api/assistant/ask",
      { text: "schalte das licht ein" },
      home.home,
    );
    expect(typed.statusCode).toBe(200);
    // The Assistant hears it once it runs, after the core took it.
    await vi.waitFor(() =>
      expect(home.asked.at(-1)).toEqual({
        text: "schalte das licht ein",
        language: "de",
      }),
    );
  } finally {
    training.resolve();
    socket.close();
    home.close();
  }
});

it("types a person's request in their own language, and a shared device's in the home's", async () => {
  const home = await setup({ transcript: "" });
  try {
    await post(
      home.core,
      "/api/people/update",
      { id: home.home.person.id, language: "de" },
      home.home,
    );

    const theirs = await post(
      home.core,
      "/api/assistant/ask",
      { text: "schalte das licht ein" },
      home.home,
    );
    expect(theirs.statusCode).toBe(200);
    // The Assistant hears it once it runs, after the core took it.
    await vi.waitFor(() =>
      expect(home.asked.at(-1)).toEqual({
        text: "schalte das licht ein",
        language: "de",
      }),
    );

    const kitchen = sharedClient(home.core);
    const shared = await post(
      home.core,
      "/api/assistant/ask",
      { text: "turn on the office lights" },
      { token: kitchen.token },
    );
    expect(shared.statusCode).toBe(200);
    // The Assistant hears it once it runs, after the core took it.
    await vi.waitFor(() =>
      expect(home.asked.at(-1)).toEqual({
        text: "turn on the office lights",
        language: "en",
      }),
    );

    // The core picks the language: a client never asks for one.
    const asking = await post(
      home.core,
      "/api/assistant/ask",
      { text: "turn on the office lights", language: "en" },
      home.home,
    );
    expect(asking.statusCode).toBe(400);
  } finally {
    home.close();
  }
});

it("keeps the saved speech language when the core restarts", async () => {
  const core = await testCore();
  const home = await claimed(core);
  core.places.setLanguage({ actor: "sanctum" }, "de");
  await core.stop();

  const restarted = await testCore({ dataDir: core.dataDir });
  const response = await get(restarted, "/api/speech/hearing", home);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ language: "de" });
});

it("keeps the home language and uses English when its speech model is missing", async () => {
  const recognition = languages.de.recognition;
  Object.assign(languages.de, { recognition: null });
  const words = "turn on the office lights";
  let home: Awaited<ReturnType<typeof setup>> | undefined;
  try {
    home = await setup({ transcript: () => words }, { confirm: false });
    const { core, home: caller, hearing, stp, ask, asked, said } = home;
    const saved = await post(
      core,
      "/api/places/home/update",
      { language: "de" },
      caller,
    );
    expect(saved.statusCode).toBe(200);
    expect((await get(core, "/api/places/home", caller)).json()).toMatchObject({
      language: "de",
    });
    await vi.waitFor(
      async () =>
        expect(await hearing()).toEqual({
          state: "ready",
          language: "de",
          speechLanguage: "en",
          activeLanguage: "en",
          openSpeech: true,
        }),
      { timeout: 5_000 },
    );
    expect(stp.lessons.at(-1)).toMatchObject({
      language: "en",
      templates: ["turn (on|off) the {room} lights"],
    });
    expect(await ask()).toContainEqual({ step: "heard", text: words });
    expect(asked.at(-1)).toEqual({ text: words, language: "en" });
    expect(said).toContainEqual({
      type: "synthesize",
      data: { text: "Done", voice: { name: languages.en.voice } },
    });
  } finally {
    home?.close();
    Object.assign(languages.de, { recognition });
  }
});

it("keeps the Assistant's fallback ready in the home's voice when it restarts while Piper runs", async () => {
  const home = await setup({ transcript: "" });
  const fallback = (text: string, voice: string) => ({
    type: "synthesize",
    data: { text, voice: { name: voice } },
  });
  const english = fallback(
    "I can only help with lights and moods",
    languages.en.voice,
  );
  const german = fallback(
    "Ich helfe nur mit Licht und Stimmungen",
    languages.de.voice,
  );
  const appSwitch = `/api/apps/${assistantAppId}/off`;
  try {
    await vi.waitFor(() => expect(home.said).toContainEqual(english));
    // Only the home's voice: Piper holds one, so German would unload it.
    expect(home.said).not.toContainEqual(german);
    const off = await post(home.core, appSwitch, { off: true }, home.home);
    expect(off.statusCode).toBe(200);
    await home.assistantStopped;
    // The speaker still needs Piper for announcements with the Assistant off.
    home.said.length = 0;
    const on = await post(home.core, appSwitch, { off: false }, home.home);
    expect(on.statusCode).toBe(200);
    await running(home.core, assistantAppId);
    await vi.waitFor(() => expect(home.said).toEqual([english]));
    await vi.waitFor(
      async () => expect((await home.hearing()).state).toBe("ready"),
      { timeout: 5_000 },
    );
    const steps = await home.ask();
    expect(steps).toEqual([
      { step: "stopped" },
      {
        step: "reply",
        url: expect.any(String),
        text: "I can only help with lights and moods",
      },
    ]);
    expect(home.said).toEqual([english]);
    expect(home.asked).toEqual([]);

    // A new language for the home loads its voice and keeps its fallback.
    const toGerman = await post(
      home.core,
      "/api/places/home/update",
      { language: "de" },
      home.home,
    );
    expect(toGerman.statusCode).toBe(200);
    await vi.waitFor(() => expect(home.said).toContainEqual(german));
  } finally {
    home.close();
  }
});

it("sets the language in Household, and refuses one Sanctum doesn't know", async () => {
  const home = await setup({ transcript: "" });
  try {
    const odd = await post(
      home.core,
      "/api/places/home/update",
      { language: "fr" },
      home.home,
    );
    expect(odd.statusCode).toBe(400);
    expect((await home.hearing()).language).toBe("en");

    // Only the Assistant's page reads how speech is doing.
    const otherPage = await get(home.core, "/api/speech/hearing", {
      ...home.home,
      headers: { "x-sanctum-app": "sanctum.example" },
    });
    expect(otherPage.statusCode).toBe(403);
    const assistantPage = await get(home.core, "/api/speech/hearing", {
      ...home.home,
      headers: { "x-sanctum-app": assistantAppId },
    });
    expect(assistantPage.statusCode).toBe(200);
  } finally {
    home.close();
  }
});
