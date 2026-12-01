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
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function setup(
  beforeSaying?: (
    request: Parameters<typeof wyoming.synthesize>[0],
  ) => void | Promise<void>,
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
    await tick();
    expect(synthesize).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: ".", voice: languages.de.voice }),
    );
    setPhrases([english, german]);
    await tick();
    expect(texts()).toEqual([".", ".", english.text]);
    await speech.reply({ device: "a", ...english });
    expect(texts()).toEqual([".", ".", english.text]);

    loaded.resolve();
    await tick();
    expect(texts()).toEqual([".", ".", english.text, german.text]);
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
    await tick();
    setPhrases([english]);
    loaded.resolve();
    await tick();
    expect(texts()).toContain(english.text);
    setPhrases([english, added]);
    await tick();
    expect(texts().filter((text) => text === english.text)).toHaveLength(1);

    spoken.resolve();
    await tick();
    expect(texts()).toContain(added.text);
    expect(texts().filter((text) => text === english.text)).toHaveLength(1);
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
  await tick();
  setPhrases([english, german]);
  await tick();
  expect(texts()).toEqual([".", ".", english.text, german.text]);
  await speech.reply({ device: "a", ...german });
  expect(texts()).toHaveLength(4);
});

it.each(["stops", "releases Piper"])(
  "cancels a late phrase when speech %s",
  async (action) => {
    const started = deferredResult<AbortSignal>();
    const spoken = deferredDelivery();
    const { speech, setArea, setPhrases } = setup(({ text, signal }) => {
      if (text !== english.text) return;
      expect(signal).toBeDefined();
      started.resolve(signal!);
      return spoken.promise;
    });
    try {
      speech.start();
      await tick();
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
