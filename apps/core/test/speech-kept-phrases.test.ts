import { languages, type SpeechLanguage } from "@meetsanctum/app-sdk";
import { expect, it, onTestFinished, vi } from "vitest";

import * as wyoming from "../src/speech/wyoming.js";
import { setupSpeech, speaker } from "./speech-service-support.js";
import { deferredDelivery, deferredResult } from "./support.js";

const english = { language: "en", text: "I didn't understand that." } as const;
const german = {
  language: "de",
  text: "Das habe ich nicht verstanden.",
} as const;

function setup(
  beforeSaying?: (
    request: Parameters<typeof wyoming.synthesize>[0],
  ) => void | Promise<void>,
  options: Pick<
    Parameters<typeof setupSpeech>[0],
    "getServiceUrl" | "log"
  > = {},
) {
  const synthesize = vi
    .spyOn(wyoming, "synthesize")
    .mockImplementation(async function* (request) {
      await beforeSaying?.(request);
      yield { rate: 22_050, samples: new Int16Array(100) };
    });
  let phrases: readonly { language: SpeechLanguage; text: string }[] = [];
  const fixture = setupSpeech({
    devices: [speaker("a", true)],
    serviceUrl: "tcp://127.0.0.1:1",
    keptPhrases: () => phrases,
    ...options,
  });
  fixture.announcements.port = () => 4180;
  onTestFinished(() => {
    fixture.speech.stop();
    synthesize.mockRestore();
  });
  return {
    ...fixture,
    synthesize,
    texts: () => synthesize.mock.calls.map(([{ text }]) => text),
    setPhrases(next: typeof phrases) {
      phrases = next;
      fixture.speech.keptPhrasesChanged();
    },
  };
}

it("keeps a late English phrase ready while the German voice loads", async () => {
  const loaded = deferredDelivery();
  const { speech, synthesize, setPhrases, texts } = setup(({ text, voice }) => {
    if (text === "." && voice === languages.de.voice) return loaded.promise;
  });
  try {
    speech.start();
    await vi.waitFor(() =>
      expect(synthesize).toHaveBeenLastCalledWith(
        expect.objectContaining({ text: ".", voice: languages.de.voice }),
      ),
    );
    setPhrases([english, german]);
    await vi.waitFor(() => expect(texts()).toEqual([".", ".", english.text]));
    await speech.reply({ device: "a", ...english });
    expect(texts()).toEqual([".", ".", english.text]);

    loaded.resolve();
    await vi.waitFor(() =>
      expect(texts()).toEqual([".", ".", english.text, german.text]),
    );
  } finally {
    loaded.resolve();
  }
});

it("finishes an in-flight startup phrase once and picks up newly kept phrases", async () => {
  const loaded = deferredDelivery();
  const spoken = deferredDelivery();
  const { speech, setPhrases, texts } = setup(({ text, voice }) => {
    if (text === "." && voice === languages.de.voice) return loaded.promise;
    if (text === english.text) return spoken.promise;
  });
  const added = { language: "en", text: "Try asking again." } as const;
  try {
    speech.start();
    await vi.waitFor(() => expect(texts()).toEqual([".", "."]));
    setPhrases([english]);
    loaded.resolve();
    await vi.waitFor(() => expect(texts()).toContain(english.text));
    setPhrases([english, added]);

    spoken.resolve();
    await vi.waitFor(() =>
      expect(texts()).toEqual([".", ".", english.text, added.text]),
    );
  } finally {
    loaded.resolve();
    spoken.resolve();
  }
});

it("keeps the next phrase ready when a late phrase fails", async () => {
  const { speech, setPhrases, texts } = setup(({ text }) => {
    if (text === english.text) throw new Error("The voice failed");
  });
  speech.start();
  await vi.waitFor(() => expect(texts()).toEqual([".", "."]));
  setPhrases([english, german]);
  await vi.waitFor(() =>
    expect(texts()).toEqual([".", ".", english.text, german.text]),
  );
  await speech.reply({ device: "a", ...german });
  expect(texts()).toHaveLength(4);
});

it("keeps a voice's phrases after a reply succeeds once warmup has ended", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const log = vi.fn();
  const { speech, setPhrases, synthesize, texts } = setup(
    ({ text, voice }) => {
      if (text === "." && voice === languages.de.voice) {
        throw new Error("The voice is still loading");
      }
    },
    { log },
  );
  setPhrases([german]);
  speech.start();
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining("couldn't load its de voice"),
  );
  expect(texts()).not.toContain(german.text);
  synthesize.mockClear();

  const text = "Das Licht ist an.";
  await speech.reply({ device: "a", language: "de", text });
  await vi.waitFor(() => expect(texts()).toEqual([text, german.text]));
});

it("uses Piper's current address for a phrase added after warmup", async () => {
  let port = 1;
  const { speech, setPhrases, synthesize, texts } = setup(undefined, {
    getServiceUrl: async () => `tcp://127.0.0.1:${port}`,
  });
  speech.start();
  await vi.waitFor(() => expect(texts()).toEqual([".", "."]));

  port = 2;
  setPhrases([english]);
  await vi.waitFor(() =>
    expect(synthesize).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: english.text, port: 2 }),
    ),
  );
});

it.each(["stops", "releases Piper"])(
  "cancels a late phrase when speech %s",
  async (action) => {
    const started = deferredResult<AbortSignal>();
    const spoken = deferredDelivery();
    const { speech, setArea, setPhrases, texts } = setup(({ text, signal }) => {
      if (text !== english.text) return;
      expect(signal).toBeDefined();
      started.resolve(signal!);
      return spoken.promise;
    });
    try {
      speech.start();
      await vi.waitFor(() => expect(texts()).toEqual([".", "."]));
      setPhrases([english]);
      const signal = await started.promise;
      expect(signal.aborted).toBe(false);

      if (action === "stops") speech.stop();
      else setArea(false);
      expect(signal.aborted).toBe(true);
    } finally {
      spoken.resolve();
    }
  },
);
