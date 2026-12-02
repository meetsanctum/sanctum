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
// What a voice says to load.
const warmup = "OK";

function setup(
  beforeSaying?: (
    request: Parameters<typeof wyoming.synthesize>[0],
  ) => void | Promise<void>,
  options: Pick<Parameters<typeof setupSpeech>[0], "getServiceUrl" | "log"> & {
    language?: SpeechLanguage;
  } = {},
) {
  const { language: startingLanguage, ...rest } = options;
  const synthesize = vi
    .spyOn(wyoming, "synthesize")
    .mockImplementation(async function* (request) {
      await beforeSaying?.(request);
      yield { rate: 22_050, samples: new Int16Array(100) };
    });
  let phrases: readonly { language: SpeechLanguage; text: string }[] = [];
  let language: SpeechLanguage = startingLanguage ?? "en";
  const fixture = setupSpeech({
    devices: [speaker("a", true)],
    serviceUrl: "tcp://127.0.0.1:1",
    keptPhrases: () => phrases,
    language: () => language,
    ...rest,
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
    voices: () => synthesize.mock.calls.map(([{ voice }]) => voice),
    setPhrases(next: typeof phrases) {
      phrases = next;
      fixture.speech.keptPhrasesChanged();
    },
    setLanguage(next: SpeechLanguage) {
      language = next;
      fixture.speech.languageChanged();
    },
  };
}

it("loads only the home's voice, with a word, and keeps its phrases", async () => {
  const { speech, setPhrases, texts, voices } = setup();
  setPhrases([english, german]);
  speech.start();
  await vi.waitFor(() => expect(texts()).toEqual([warmup, english.text]));
  expect(voices()).toEqual([languages.en.voice, languages.en.voice]);

  // A German phrase added later waits for German to be the home's.
  setPhrases([english, german, { language: "de", text: "Einen Moment." }]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(texts()).toEqual([warmup, english.text]);
});

it("reloads a previously used voice without repeating its cached phrases", async () => {
  const { speech, setPhrases, setLanguage, texts, voices } = setup();
  setPhrases([english, german]);
  speech.start();
  await vi.waitFor(() => expect(texts()).toEqual([warmup, english.text]));

  setLanguage("de");
  await vi.waitFor(() =>
    expect(texts()).toEqual([warmup, english.text, warmup, german.text]),
  );
  expect(voices().slice(2)).toEqual([languages.de.voice, languages.de.voice]);

  setLanguage("en");
  await vi.waitFor(() =>
    expect(texts()).toEqual([
      warmup,
      english.text,
      warmup,
      german.text,
      warmup,
    ]),
  );
  expect(voices().at(-1)).toBe(languages.en.voice);
  await speech.reply({ device: "a", ...english });
  expect(texts()).toHaveLength(5);
});

it("loads the new voice once the voice it was loading has loaded", async () => {
  const loaded = deferredDelivery();
  const { speech, setPhrases, setLanguage, texts, voices } = setup(
    ({ text, voice }) => {
      if (text === warmup && voice === languages.en.voice)
        return loaded.promise;
    },
  );
  try {
    setPhrases([english, german]);
    speech.start();
    await vi.waitFor(() => expect(texts()).toEqual([warmup]));
    setLanguage("de");
    loaded.resolve();
    await vi.waitFor(() =>
      expect(texts()).toEqual([warmup, warmup, german.text]),
    );
    expect(voices()).toEqual([
      languages.en.voice,
      languages.de.voice,
      languages.de.voice,
    ]);
  } finally {
    loaded.resolve();
  }
});

it("finishes an in-flight startup phrase once and picks up newly kept phrases", async () => {
  const loaded = deferredDelivery();
  const spoken = deferredDelivery();
  const { speech, setPhrases, texts } = setup(({ text }) => {
    if (text === warmup) return loaded.promise;
    if (text === english.text) return spoken.promise;
  });
  const added = { language: "en", text: "Try asking again." } as const;
  try {
    speech.start();
    await vi.waitFor(() => expect(texts()).toEqual([warmup]));
    setPhrases([english]);
    loaded.resolve();
    await vi.waitFor(() => expect(texts()).toContain(english.text));
    setPhrases([english, added]);

    spoken.resolve();
    await vi.waitFor(() =>
      expect(texts()).toEqual([warmup, english.text, added.text]),
    );
  } finally {
    loaded.resolve();
    spoken.resolve();
  }
});

it("keeps the next phrase ready when a late phrase fails", async () => {
  const added = { language: "en", text: "Try asking again." } as const;
  const { speech, setPhrases, texts } = setup(({ text }) => {
    if (text === english.text) throw new Error("The voice failed");
  });
  speech.start();
  await vi.waitFor(() => expect(texts()).toEqual([warmup]));
  setPhrases([english, added]);
  await vi.waitFor(() =>
    expect(texts()).toEqual([warmup, english.text, added.text]),
  );
  await speech.reply({ device: "a", ...added });
  expect(texts()).toHaveLength(3);
});

it("keeps a voice's phrases after a reply succeeds once warmup has ended", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const log = vi.fn();
  const { speech, setPhrases, synthesize, texts } = setup(
    ({ text }) => {
      if (text === warmup) throw new Error("The voice is still loading");
    },
    { log, language: "de" },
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
  await vi.waitFor(() => expect(texts()).toEqual([warmup]));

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
      await vi.waitFor(() => expect(texts()).toEqual([warmup]));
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

it("gives a voice up with Piper's reason once Piper has refused it three times", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const log = vi.fn();
  const { speech, texts } = setup(
    () => {
      throw new wyoming.SpeechServiceError("Can't say that");
    },
    { log },
  );
  speech.start();
  await vi.advanceTimersByTimeAsync(0);
  expect(log).toHaveBeenLastCalledWith(
    "Speech couldn't load its en voice: Can't say that",
  );
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(texts()).toEqual([warmup, warmup, warmup]);
  expect(log).toHaveBeenCalledTimes(3);
});

it("warms the new voice when the previous voice's final attempt is refused", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const finalRefusal = deferredDelivery();
  let englishAttempts = 0;
  const { speech, setLanguage, voices } = setup(async ({ voice }) => {
    if (voice !== languages.en.voice) return;
    if (++englishAttempts === 3) await finalRefusal.promise;
    throw new wyoming.SpeechServiceError("Can't say that");
  });
  try {
    speech.start();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(voices()).toEqual(Array(3).fill(languages.en.voice));
    setLanguage("de");
    finalRefusal.resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(voices().at(3)).toBe(languages.de.voice);
  } finally {
    finalRefusal.resolve();
  }
});

it("gives a new voice its own retries when the language changes during backoff", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { speech, setLanguage, voices } = setup(() => {
    throw new wyoming.SpeechServiceError("Can't say that");
  });
  speech.start();
  await vi.advanceTimersByTimeAsync(5_000);
  expect(voices()).toEqual(Array(2).fill(languages.en.voice));

  setLanguage("de");
  await vi.advanceTimersByTimeAsync(0);
  expect(voices().slice(2)).toEqual([languages.de.voice]);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(voices().slice(2)).toEqual(Array(2).fill(languages.de.voice));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(voices().slice(2)).toEqual(Array(3).fill(languages.de.voice));
});

it("tries a service that isn't listening yet less often each time", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const log = vi.fn();
  const { speech, texts } = setup(
    () => {
      throw new Error("connect ECONNREFUSED");
    },
    { log },
  );
  speech.start();
  const tries: number[] = [];
  for (const seconds of [0, 5, 10, 20, 40, 80, 120, 120]) {
    await vi.advanceTimersByTimeAsync(seconds * 1_000);
    tries.push(texts().length);
  }
  expect(tries).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(log).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(15 * 60_000);
  expect(log).toHaveBeenCalledExactlyOnceWith(
    "Speech couldn't load its en voice: connect ECONNREFUSED",
  );
});

it("loads the voice Sanctum speaks in again after words in another language", async () => {
  const { speech, texts, voices } = setup();
  speech.start();
  await vi.waitFor(() => expect(texts()).toEqual([warmup]));
  const text = "Das Licht ist an.";
  await speech.reply({ device: "a", language: "de", text });
  await vi.waitFor(() => expect(texts()).toEqual([warmup, text, warmup]));
  expect(voices()).toEqual([
    languages.en.voice,
    languages.de.voice,
    languages.en.voice,
  ]);
});
