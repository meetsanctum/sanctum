import { once } from "node:events";
import { createServer, type AddressInfo, type Socket } from "node:net";

import { maxListenChunkBytes } from "@meetsanctum/app-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ManagerRefusal } from "../src/manager.js";
import {
  createOpenSpeech,
  openSpeechService,
  transcribeRecorded,
  withOpenSpeech,
  type OpenSpeech,
} from "../src/speech/open-speech.js";
import type { TranscriptTranscriber } from "../src/speech/spoken.js";
import { createReader } from "../src/speech/wyoming.js";
import { fakeSpeechToPhrase, speechSound } from "./speech-support.js";
import { deferredDelivery } from "./support.js";

// Open speech: Parakeet hears the sound of a run Speech-to-Phrase heard
// speech in but knew no sentence of, so nobody says it again.

const servers: { close(): void }[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const server of servers.splice(0)) server.close();
});

// A fake Parakeet: it answers once the sound has stopped, as the Wyoming
// server for Whisper does.
async function fakeParakeet(transcript: string) {
  const fake = await fakeSpeechToPhrase({
    transcript,
    voiceAfter: null,
    endAfter: null,
  });
  servers.push(fake.server);
  return fake;
}

const chunk = (byte: number) => Buffer.alloc(3_200, byte);
const endpoint = "tcp://127.0.0.1:10300";

describe("transcribeRecorded", () => {
  it("sends all the kept sound, then stops, and returns the words", async () => {
    const fake = await fakeParakeet(" What's the weather tomorrow? ");
    const sound = [chunk(1), chunk(2), chunk(3)];
    const words = await transcribeRecorded({
      host: "127.0.0.1",
      port: fake.port,
      language: "de",
      sound,
      signal: new AbortController().signal,
    });
    expect(words).toBe("What's the weather tomorrow?");
    expect(fake.heard.map((event) => event.type)).toEqual([
      "transcribe",
      "audio-start",
      "audio-chunk",
      "audio-chunk",
      "audio-chunk",
      "audio-stop",
    ]);
    expect(fake.heard[0]!.data).toEqual({ language: "de" });
    expect(
      fake.heard
        .filter((event) => event.type === "audio-chunk")
        .map((event) => event.payload),
    ).toEqual(sound);
  });

  it("gives up when no words come in time", async () => {
    const fake = await fakeSpeechToPhrase({
      voiceAfter: null,
      endAfter: null,
      answerAfterStopMs: 60_000,
    });
    servers.push(fake.server);
    vi.useFakeTimers({ toFake: ["setTimeout", "performance"] });
    const words = transcribeRecorded({
      host: "127.0.0.1",
      port: fake.port,
      language: "en",
      sound: [chunk(1)],
      signal: new AbortController().signal,
    });
    const failed = expect(words).rejects.toThrow("didn't answer in time");
    await vi.waitFor(() => expect(fake.heard.at(-1)?.type).toBe("audio-stop"));
    await vi.advanceTimersByTimeAsync(15_000);
    await failed;
  });
});

describe("withOpenSpeech", () => {
  const run = () => ({
    ...speechSound(3, 1),
    language: "en" as const,
    signal: new AbortController().signal,
  });

  // Speech-to-Phrase as a transcriber that reads all of a run's sound.
  const known =
    (
      heard: Awaited<ReturnType<TranscriptTranscriber>>,
    ): TranscriptTranscriber =>
    async ({ sound }) => {
      for await (const _ of sound);
      return heard;
    };

  it("hands Parakeet the sound Speech-to-Phrase heard but didn't know", async () => {
    const hear = vi.fn<OpenSpeech["hear"]>(
      async () => "what's the weather tomorrow",
    );
    const transcribe = withOpenSpeech(
      known({ text: "", language: "de" }),
      { hear },
      () => {},
    );
    const chunks = Array.from({ length: maxListenChunkBytes / 2 + 3 }, (_, i) =>
      Buffer.from([i % 256, 255 - (i % 256)]),
    );
    async function* sound() {
      yield* chunks;
    }
    await expect(transcribe({ ...run(), sound: sound() })).resolves.toEqual({
      text: "what's the weather tomorrow",
      language: "de",
    });
    expect(hear).toHaveBeenCalledOnce();
    const [replay] = hear.mock.calls[0]!;
    expect(replay.sound.map((block) => block.length)).toEqual([
      maxListenChunkBytes,
      6,
    ]);
    expect(Buffer.concat(replay.sound)).toEqual(Buffer.concat(chunks));
    expect(replay.language).toBe("de");
  });

  it("leaves known words, silence and unknown noise as they were", async () => {
    const hear = vi.fn(async () => "");
    await expect(
      withOpenSpeech(
        known({ text: "turn off the lights" }),
        { hear },
        () => {},
      )(run()),
    ).resolves.toEqual({ text: "turn off the lights" });
    await expect(
      withOpenSpeech(known(null), { hear }, () => {})(run()),
    ).resolves.toBeNull();
    expect(hear).not.toHaveBeenCalled();
    // Parakeet made nothing out either: Speech-to-Phrase's empty words.
    await expect(
      withOpenSpeech(known({ text: "" }), { hear }, () => {})(run()),
    ).resolves.toEqual({ text: "" });
    expect(hear).toHaveBeenCalledOnce();
  });

  it("keeps the empty words when Parakeet isn't running or fails", async () => {
    const logs: string[] = [];
    await expect(
      withOpenSpeech(known({ text: "" }), { hear: async () => null }, (line) =>
        logs.push(line),
      )(run()),
    ).resolves.toEqual({ text: "" });
    await expect(
      withOpenSpeech(
        known({ text: "" }),
        {
          hear: async () => {
            throw new Error("closed the connection");
          },
        },
        (line) => logs.push(line),
      )(run()),
    ).resolves.toEqual({ text: "" });
    expect(logs).toEqual([
      "speech: open speech recognition failed (closed the connection)",
    ]);
  });
});

describe("createOpenSpeech", () => {
  function setup(url: string | null = null) {
    const calls: string[] = [];
    const manager = {
      serviceConnection: vi.fn(
        async (_name: string, _signal?: AbortSignal) => ({
          state: url ? "running" : "starting",
          url,
          token: null,
        }),
      ),
      wantServiceForCore: vi.fn(
        async (name: string, _options: { signal?: AbortSignal }) => {
          calls.push(`want ${name}`);
        },
      ),
      releaseServiceForCore: vi.fn(async (name: string) => {
        calls.push(`release ${name}`);
      }),
    };
    const logs: string[] = [];
    const onChange = vi.fn();
    const openSpeech = createOpenSpeech({
      manager,
      log: (line) => logs.push(line),
      onChange,
    });
    openSpeech.start();
    return { openSpeech, manager, calls, logs, onChange };
  }

  it("hears from when its endpoint is ready until it's released", async () => {
    const { openSpeech, manager, onChange } = setup(endpoint);
    manager.serviceConnection.mockResolvedValueOnce({
      state: "starting",
      url: null,
      token: null,
    });
    try {
      openSpeech.follow({ wanted: true, hears: true });
      await vi.waitFor(() =>
        expect(manager.serviceConnection).toHaveBeenCalledOnce(),
      );
      expect(openSpeech.hears()).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(openSpeech.hears()).toBe(true), {
        timeout: 3_000,
      });
      expect(onChange).toHaveBeenCalledOnce();

      openSpeech.follow({ wanted: false, hears: false });
      expect(openSpeech.hears()).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(2);
    } finally {
      await openSpeech.stop();
    }
  });

  it("doesn't hear while the host has no room for it", async () => {
    const { openSpeech, manager, onChange } = setup();
    manager.wantServiceForCore.mockRejectedValueOnce(
      new ManagerRefusal("no room", 409),
    );
    openSpeech.follow({ wanted: true, hears: true });
    await vi.waitFor(() =>
      expect(manager.wantServiceForCore).toHaveBeenCalledOnce(),
    );
    await Promise.resolve();
    expect(openSpeech.hears()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    await openSpeech.stop();
  });

  it("stops hearing when a run finds it failed and hears again on recovery", async () => {
    const fake = await fakeParakeet("what's the weather tomorrow");
    const { openSpeech, manager, onChange } = setup(fake.url);
    const hear = () =>
      openSpeech.hear({
        sound: [chunk(1)],
        language: "en",
        signal: new AbortController().signal,
      });
    try {
      openSpeech.follow({ wanted: true, hears: true });
      await vi.waitFor(() => expect(openSpeech.hears()).toBe(true));
      manager.serviceConnection.mockResolvedValueOnce({
        state: "failed",
        url: null,
        token: null,
      });
      await expect(hear()).resolves.toBeNull();
      expect(openSpeech.hears()).toBe(false);
      expect(onChange).toHaveBeenCalledTimes(2);

      await expect(hear()).resolves.toBe("what's the weather tomorrow");
      expect(openSpeech.hears()).toBe(true);
      expect(onChange).toHaveBeenCalledTimes(3);
    } finally {
      await openSpeech.stop();
    }
  });

  it("is wanted once speech recognition hears, and released with it", async () => {
    const { openSpeech, calls } = setup();
    openSpeech.follow({ wanted: true, hears: false });
    await Promise.resolve();
    expect(calls).toEqual([]);
    openSpeech.follow({ wanted: true, hears: true });
    await vi.waitFor(() =>
      expect(calls).toEqual([`want ${openSpeechService}`]),
    );
    // Speech-to-Phrase restarting keeps it.
    openSpeech.follow({ wanted: true, hears: false });
    openSpeech.follow({ wanted: true, hears: true });
    openSpeech.follow({ wanted: false, hears: false });
    await vi.waitFor(() =>
      expect(calls).toEqual(["want parakeet", "release parakeet"]),
    );
    await openSpeech.stop();
  });

  it("waits for a pending start before releasing the service", async () => {
    const { openSpeech, manager, onChange } = setup(endpoint);
    const start = deferredDelivery();
    manager.wantServiceForCore.mockReturnValueOnce(start.promise);

    openSpeech.follow({ wanted: true, hears: true });
    const signal = manager.wantServiceForCore.mock.calls[0]?.[1].signal;
    expect(signal?.aborted).toBe(false);
    openSpeech.follow({ wanted: false, hears: false });
    expect(signal?.aborted).toBe(true);
    await Promise.resolve();
    expect(manager.releaseServiceForCore).not.toHaveBeenCalled();

    start.resolve();
    await vi.waitFor(() =>
      expect(manager.releaseServiceForCore).toHaveBeenCalledOnce(),
    );
    expect(manager.serviceConnection).not.toHaveBeenCalled();
    expect(openSpeech.hears()).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    await openSpeech.stop();
  });

  it.each(["release", "shutdown"])(
    "cancels a pending endpoint check on %s",
    async (when) => {
      const { openSpeech, manager, onChange } = setup(endpoint);
      const checked = deferredDelivery();
      const ready = deferredDelivery();
      manager.serviceConnection.mockImplementationOnce(async () => {
        checked.resolve();
        await ready.promise;
        return { state: "running", url: endpoint, token: null };
      });
      openSpeech.follow({ wanted: true, hears: true });
      await checked.promise;
      const signal = manager.serviceConnection.mock.calls[0]?.[1];
      const stopping = when === "shutdown" ? openSpeech.stop() : undefined;
      if (!stopping) openSpeech.follow({ wanted: false, hears: false });
      expect(signal?.aborted).toBe(true);

      ready.resolve();
      if (stopping) await stopping;
      else {
        await vi.waitFor(() =>
          expect(manager.releaseServiceForCore).toHaveBeenCalledOnce(),
        );
      }
      expect(openSpeech.hears()).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
      await openSpeech.stop();
    },
  );

  it("waits for a pending manager write at shutdown", async () => {
    const { openSpeech, manager } = setup();
    const start = deferredDelivery();
    manager.wantServiceForCore.mockReturnValueOnce(start.promise);
    openSpeech.follow({ wanted: true, hears: true });

    const settled = vi.fn();
    const stopping = openSpeech.stop().then(settled);
    expect(manager.wantServiceForCore.mock.calls[0]?.[1].signal?.aborted).toBe(
      true,
    );
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();

    start.resolve();
    await stopping;
    expect(settled).toHaveBeenCalledOnce();
    expect(manager.releaseServiceForCore).not.toHaveBeenCalled();
  });

  it("hears through the service once it runs", async () => {
    const fake = await fakeParakeet("wie wird das Wetter morgen");
    const { openSpeech } = setup(fake.url);
    const kept = { sound: [chunk(1)], language: "de" as const };
    const signal = new AbortController().signal;
    await expect(openSpeech.hear({ ...kept, signal })).resolves.toBeNull();
    openSpeech.follow({ wanted: true, hears: true });
    await expect(openSpeech.hear({ ...kept, signal })).resolves.toBe(
      "wie wird das Wetter morgen",
    );
    await openSpeech.stop();
  });

  it("closes the Parakeet connection when cancelled while waiting for words", async () => {
    const stopped = deferredDelivery();
    const closed = deferredDelivery();
    let client: Socket | undefined;
    const server = createServer((socket) => {
      client = socket;
      socket.once("close", closed.resolve);
      const reader = createReader();
      socket.on("data", (bytes: Buffer) => {
        reader.push(bytes);
        for (let event = reader.next(); event; event = reader.next()) {
          if (event.type === "audio-stop") stopped.resolve();
        }
      });
    });
    await once(server.listen(0, "127.0.0.1"), "listening");
    const { port } = server.address() as AddressInfo;
    const abort = new AbortController();
    const { openSpeech } = setup(`tcp://127.0.0.1:${port}`);
    try {
      openSpeech.follow({ wanted: true, hears: true });
      const words = openSpeech.hear({
        language: "en",
        sound: [chunk(1)],
        signal: abort.signal,
      });
      await Promise.race([stopped.promise, words]);
      abort.abort();
      await expect(words).rejects.toThrow("was cancelled");
      await closed.promise;
    } finally {
      abort.abort();
      client?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await openSpeech.stop();
    }
  });

  it("logs failed service lookups and stays quiet while there is no address", async () => {
    const { openSpeech, manager, logs } = setup();
    openSpeech.follow({ wanted: true, hears: true });
    const transcribe = withOpenSpeech(
      async () => ({ text: "" }),
      openSpeech,
      (line) => logs.push(line),
    );
    const run = {
      ...speechSound(1, 1),
      language: "en" as const,
      signal: new AbortController().signal,
    };
    await expect(transcribe(run)).resolves.toEqual({ text: "" });
    expect(logs).toEqual([]);

    manager.serviceConnection.mockRejectedValueOnce(
      new Error("Manager timed out"),
    );
    await expect(transcribe(run)).resolves.toEqual({ text: "" });
    expect(logs).toEqual([
      "speech: open speech recognition failed (Manager timed out)",
    ]);
    await openSpeech.stop();
  });

  it("releases quietly when the manager does not know Parakeet", async () => {
    const { openSpeech, manager, logs } = setup();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    manager.releaseServiceForCore.mockRejectedValueOnce(
      new ManagerRefusal("No service parakeet for the core", 404),
    );

    openSpeech.follow({ wanted: false, hears: false });
    await vi.advanceTimersByTimeAsync(60_000);

    expect(manager.releaseServiceForCore).toHaveBeenCalledExactlyOnceWith(
      openSpeechService,
      { signal: expect.any(AbortSignal) },
    );
    expect(logs).toEqual([]);
    await openSpeech.stop();
  });

  it("retries if the manager has yet to upgrade and cancels when released", async () => {
    const { openSpeech, manager } = setup();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const listening = { wanted: true, hears: true };
    manager.wantServiceForCore.mockRejectedValueOnce(
      new ManagerRefusal("No service", 404),
    );
    openSpeech.follow(listening);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.wantServiceForCore).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.wantServiceForCore).toHaveBeenCalledTimes(2);

    openSpeech.follow({ wanted: false, hears: false });
    await vi.advanceTimersByTimeAsync(1);
    manager.wantServiceForCore.mockRejectedValueOnce(
      new ManagerRefusal("No service", 404),
    );
    openSpeech.follow(listening);
    await vi.advanceTimersByTimeAsync(1);
    openSpeech.follow({ wanted: false, hears: false });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.wantServiceForCore).toHaveBeenCalledTimes(3);
    expect(manager.releaseServiceForCore).toHaveBeenCalledTimes(2);
    await openSpeech.stop();
  });

  it("asks again each minute while the host has no room, saying so once", async () => {
    const { openSpeech, manager, logs } = setup();
    manager.wantServiceForCore.mockRejectedValue(
      new ManagerRefusal("Not enough memory", 409),
    );
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    openSpeech.follow({ wanted: true, hears: true });
    await vi.advanceTimersByTimeAsync(1);
    expect(manager.wantServiceForCore).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.wantServiceForCore).toHaveBeenCalledTimes(2);
    expect(logs).toEqual([
      "speech: open speech recognition couldn't start (Not enough memory)",
    ]);
    // An app stopped: it starts, saying so once.
    manager.wantServiceForCore.mockResolvedValue(undefined);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(manager.wantServiceForCore).toHaveBeenCalledTimes(3);
    expect(logs).toEqual([
      "speech: open speech recognition couldn't start (Not enough memory)",
      "speech: open speech recognition starts, with room for it now",
    ]);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(manager.wantServiceForCore).toHaveBeenCalledTimes(3);
    openSpeech.follow({ wanted: false, hears: false });
    await vi.advanceTimersByTimeAsync(1);
    expect(manager.releaseServiceForCore).toHaveBeenCalledOnce();
    await openSpeech.stop();
  });
});
