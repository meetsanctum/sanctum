import { describe, expect, it, onTestFinished, vi } from "vitest";

import { maxAnnouncements } from "../src/speech/announcements.js";
import { withChime } from "../src/speech/chimes.js";
import { SpeechUnavailable } from "../src/speech/speech.js";
import * as wyoming from "../src/speech/wyoming.js";
import { setupSpeech } from "./speech-service-support.js";

describe("speech chimes", () => {
  it("hands a request its reply's address, a confirmation's as the chime", async () => {
    const synthesize = vi
      .spyOn(wyoming, "synthesize")
      .mockImplementation(async function* () {
        yield { rate: 22_050, samples: new Int16Array(4096) };
      });
    const chime = [{ rate: 22_050, samples: new Int16Array(2048) }];
    // No Piper: only the chime plays.
    const { announcements, speech, told } = setupSpeech({
      devices: [],
      serviceUrl: null,
      chime,
    });
    announcements.port = () => 4180;
    speech.start();
    try {
      const url = await speech.reply({
        device: "a",
        text: "Turned off the Office lights",
        language: "en",
        confirmation: true,
      });
      expect(url).toMatch(/^http:\/\/192\.168\.1\.20:4180\/a\/.+\.flac$/);
      expect(synthesize).not.toHaveBeenCalled();
      // The run hands it on: the speaker isn't told as for an announcement.
      expect(told).toEqual([]);
      await expect(
        speech.reply({ device: "a", text: "Hi", language: "en" }),
      ).rejects.toThrow(SpeechUnavailable);
    } finally {
      speech.stop();
      synthesize.mockRestore();
    }
  });

  it("tells a speaker the error chime's address, without Piper and whatever the area says", async () => {
    const errorChime = [{ rate: 22_050, samples: new Int16Array(2048) }];
    const { announcements, speech, told } = setupSpeech({
      devices: [],
      serviceUrl: null,
      areaOn: false,
      errorChime,
    });
    announcements.port = () => 4180;
    speech.start();
    try {
      await speech.playError({
        device: "a",
        actor: { kind: "app", id: "sanctum.example" },
      });
      expect(told).toEqual([
        {
          device: "a",
          url: expect.stringMatching(
            /^http:\/\/192\.168\.1\.20:4180\/a\/.+\.flac$/,
          ),
        },
      ]);
    } finally {
      speech.stop();
    }
  });

  it("plays no error chime where there is none", async () => {
    const { announcements, speech, told } = setupSpeech({
      devices: [],
      serviceUrl: null,
    });
    announcements.port = () => 4180;
    speech.start();
    try {
      await expect(
        speech.playError({
          device: "a",
          actor: { kind: "app", id: "sanctum.example" },
        }),
      ).rejects.toThrow(SpeechUnavailable);
      expect(told).toEqual([]);
    } finally {
      speech.stop();
    }
  });

  it.each(["announcement", "reply"] as const)(
    "makes room for a regular %s while the home is full of unfetched error chimes",
    async (kind) => {
      const sound = [{ rate: 22_050, samples: new Int16Array(2048) }];
      const { announcements, speech } = setupSpeech({
        devices: [],
        chime: sound,
        errorChime: sound,
      });
      const actor = { kind: "app", id: "sanctum.example" } as const;
      announcements.port = () => 4180;
      speech.start();
      try {
        for (let i = 0; i < maxAnnouncements; i++) {
          await speech.playError({ device: `speaker-${i}`, actor });
        }
        const input = {
          device: "other-speaker",
          text: "Done",
          language: "en",
          confirmation: true,
        } as const;
        if (kind === "announcement") {
          expect(await (await speech.speak({ ...input, actor })).encoded).toBe(
            true,
          );
        } else {
          expect(await speech.reply(input)).toMatch(/\.flac$/);
        }
        expect(announcements.busy("other-speaker")).toBe(true);
        const stillWaiting = Array.from({ length: maxAnnouncements }, (_, i) =>
          announcements.busy(`speaker-${i}`),
        );
        expect(stillWaiting.filter(Boolean)).toHaveLength(maxAnnouncements - 1);
      } finally {
        speech.stop();
      }
    },
  );

  it("says a confirmation's words where there is no chime", async () => {
    const synthesize = vi
      .spyOn(wyoming, "synthesize")
      .mockImplementation(async function* () {
        yield { rate: 22_050, samples: new Int16Array(4096) };
      });
    const { announcements, speech } = setupSpeech({
      devices: [],
      serviceUrl: "tcp://127.0.0.1:1",
      areaOn: false,
    });
    announcements.port = () => 4180;
    speech.start();
    try {
      // Whether or not AI agents may speak: it finishes someone's request.
      await speech.reply({
        device: "a",
        text: "Turned off the Office lights",
        language: "en",
        confirmation: true,
      });
      expect(synthesize).toHaveBeenCalledWith(
        expect.objectContaining({ text: "Turned off the Office lights" }),
      );
    } finally {
      speech.stop();
      synthesize.mockRestore();
    }
  });

  describe("a reply that reports a problem", () => {
    // What each announcement plays, chunk by chunk: its sample counts.
    function played(
      announcements: ReturnType<typeof setupSpeech>["announcements"],
    ) {
      const sounds: Promise<number[]>[] = [];
      const create = announcements.create.bind(announcements);
      vi.spyOn(announcements, "create").mockImplementation(
        (device, network, port, audio, ...rest) => {
          let sound!: (lengths: number[]) => void;
          sounds.push(new Promise((done) => (sound = done)));
          return create(
            device,
            network,
            port,
            async function* (signal) {
              const lengths: number[] = [];
              for await (const chunk of audio(signal)) {
                lengths.push(chunk.samples.length);
                yield chunk;
              }
              sound(lengths);
            },
            ...rest,
          );
        },
      );
      return sounds;
    }

    function speechWith(
      voiceRate = 22_050,
      serviceUrl: string | null = "tcp://127.0.0.1:1",
    ) {
      const synthesize = vi
        .spyOn(wyoming, "synthesize")
        .mockImplementation(async function* () {
          yield { rate: voiceRate, samples: new Int16Array(4096) };
        });
      onTestFinished(() => synthesize.mockRestore());
      const fixture = setupSpeech({
        devices: [],
        serviceUrl,
        chime: [{ rate: 22_050, samples: new Int16Array(1024) }],
        errorChime: [{ rate: 22_050, samples: new Int16Array(2048) }],
      });
      fixture.announcements.port = () => 4180;
      fixture.speech.start();
      onTestFinished(() => fixture.speech.stop());
      return { ...fixture, synthesize, sounds: played(fixture.announcements) };
    }

    it("plays the error chime once, right before its words", async () => {
      const { speech, sounds } = speechWith();
      await speech.reply({
        device: "a",
        text: "The Desk Lamp didn't answer.",
        language: "en",
        problem: true,
      });
      expect(await sounds[0]).toEqual([2048, 4096]);
    });

    it("plays the error chime alone for a confirmation, and words without a problem as before", async () => {
      const { speech, sounds, synthesize } = speechWith();
      await speech.reply({
        device: "a",
        text: "Done",
        language: "en",
        confirmation: true,
        problem: true,
      });
      expect(await sounds[0]).toEqual([2048]);
      expect(synthesize).not.toHaveBeenCalled();
      await speech.reply({ device: "b", text: "Hi", language: "en" });
      expect(await sounds[1]).toEqual([4096]);
    });

    it("says only the words where the voice's sample rate isn't the chime's", async () => {
      const { speech, sounds } = speechWith(16_000);
      await speech.reply({
        device: "a",
        text: "The Desk Lamp didn't answer.",
        language: "en",
        problem: true,
      });
      expect(await sounds[0]).toEqual([4096]);
    });

    it("plays the error chime first in a later announcement too", async () => {
      const { speech, sounds } = speechWith();
      await speech.speak({
        device: "a",
        text: "The Desk Lamp didn't answer.",
        language: "en",
        actor: { kind: "app", id: "sanctum.example" },
        finishing: true,
        problem: true,
      });
      expect(await sounds[0]).toEqual([2048, 4096]);
    });

    it.each([null, "tcp://127.0.0.1:1"])(
      "plays the recorded error chime if the words are unavailable with Piper at %s",
      async (serviceUrl) => {
        const { speech, sounds, synthesize } = speechWith(22_050, serviceUrl);
        synthesize.mockImplementation(async function* () {
          throw new Error("Speech synthesis failed");
        });
        await speech.speak({
          device: "a",
          text: "The Desk Lamp didn't answer.",
          language: "en",
          actor: { kind: "app", id: "sanctum.example" },
          finishing: true,
          problem: true,
        });
        expect(await sounds.at(-1)).toEqual([2048]);
      },
    );

    it("closes synthesis if playback stops while yielding the chime", async () => {
      const closed = vi.fn();
      const chime = { rate: 22_050, samples: new Int16Array(1024) };
      async function* words() {
        try {
          yield { rate: 22_050, samples: new Int16Array(4096) };
        } finally {
          closed();
        }
      }
      const audio = withChime([chime], words());
      expect(await audio.next()).toEqual({ value: chime, done: false });
      await audio.return(undefined);
      expect(closed).toHaveBeenCalledOnce();
    });
  });

  it("makes the success chime a run's reply as the Assistant acts, without Piper", async () => {
    const synthesize = vi.spyOn(wyoming, "synthesize");
    const chime = [{ rate: 22_050, samples: new Int16Array(1024) }];
    const { announcements, speech, told } = setupSpeech({
      devices: [],
      serviceUrl: null,
      chime,
    });
    announcements.port = () => 4180;
    speech.start();
    try {
      expect(await speech.replyChime({ device: "a" })).toMatch(/\.flac$/);
      expect(synthesize).not.toHaveBeenCalled();
      expect(told).toEqual([]);
    } finally {
      speech.stop();
      synthesize.mockRestore();
    }
    const without = setupSpeech({ devices: [], serviceUrl: null });
    without.announcements.port = () => 4180;
    without.speech.start();
    try {
      await expect(without.speech.replyChime({ device: "a" })).rejects.toThrow(
        SpeechUnavailable,
      );
    } finally {
      without.speech.stop();
    }
  });
});
