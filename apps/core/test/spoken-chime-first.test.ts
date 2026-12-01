import type { RequestReply } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { ActionCallError } from "../src/app-host/errors.js";
import {
  driver,
  kinds,
  requestLines,
  setup,
} from "./spoken-requests-support.js";

// A smart speaker's request plays the success chime as soon as the Assistant
// starts doing what was asked, and the chime ends the run: words that only
// confirm aren't said, and what follows comes after it, with the error chime
// first where it reports a problem.

async function actingRequest(options: Parameters<typeof setup>[0] = {}) {
  const fixture = setup(options);
  const opened = await fixture.wake();
  if (!opened.accepted) throw new Error(opened.refusal);
  await fixture.until(() => fixture.asked.length === 1);
  const asking = fixture.asked[0]!;
  asking.request.onActing?.();
  const answer = (reply: RequestReply | Error) => {
    if (reply instanceof Error) asking.fail(reply);
    else asking.answer.resolve(reply);
  };
  return { ...fixture, run: opened.run, answer };
}

describe("the success chime as the Assistant acts", () => {
  it("ends the run with the success chime, and says nothing more for words that only confirm", async () => {
    const { run, answer, chimes, steps, until, listening, recorded, ...rest } =
      await actingRequest();
    await until(() => steps(run).some((step) => step.step === "reply"));
    expect(chimes).toEqual(["device:speaker"]);
    expect(steps(run).at(-1)).toEqual({
      step: "reply",
      url: "http://192.168.1.2:4180/a/success.flac",
      text: "",
    });
    answer({ text: "Turned off the Office lights", confirmation: true });
    listening.close(driver, { run, end: "played" });
    await until(() => requestLines(recorded).length === 1);
    expect(rest.spokenLate).toEqual([]);
    expect(rest.replied).toEqual([]);
    expect(rest.playError).not.toHaveBeenCalled();
    const [line] = requestLines(recorded);
    expect(line).toMatchObject({ outcome: "ok" });
    // The chime is the reply: its timings are kept, and nothing came late.
    expect(line!.detail).toMatchObject({
      replyReadyMs: expect.any(Number),
      finishedPlayingMs: expect.any(Number),
    });
    expect(line!.detail).not.toHaveProperty("lateReplyMs");
  });

  it.each([
    [
      "words that report a problem, after the error chime",
      { text: "The Desk Lamp didn't answer.", problem: true },
      { problem: true },
    ],
    [
      "a confirmation that reports a problem, as the error chime alone",
      { text: "Done", confirmation: true, problem: true },
      { confirmation: true, problem: true },
    ],
    [
      "an older reply's words without the field, as they are",
      { text: "The Office lights are already off." },
      {},
    ],
  ] as const)("says %s", async (_, reply, flags) => {
    const { run, answer, spokenLate, until, listening, playError } =
      await actingRequest();
    answer(reply);
    await until(() => spokenLate.length === 1);
    expect(spokenLate[0]).toMatchObject({
      device: "device:speaker",
      text: reply.text,
      finishing: true,
      ...flags,
    });
    if (!("problem" in flags)) {
      expect(spokenLate[0]).not.toHaveProperty("problem");
    }
    listening.close(driver, { run, end: "played" });
    // The error chime plays only within that reply, once.
    expect(playError).not.toHaveBeenCalled();
  });

  it("says the Assistant failed, after the error chime, when its turn fails", async () => {
    const { run, answer, spokenLate, until, listening, recorded } =
      await actingRequest();
    answer(new ActionCallError("app_failed"));
    await until(() => spokenLate.length === 1);
    expect(spokenLate[0]).toMatchObject({ problem: true });
    listening.close(driver, { run, end: "played" });
    await until(() => requestLines(recorded).length === 1);
    expect(requestLines(recorded)[0]).toMatchObject({
      outcome: "failed",
      reason: "app_failed",
    });
  });

  it("waits for the reply as before where the success chime can't play", async () => {
    const { run, answer, chimes, replied, steps, until } = await actingRequest({
      chime: false,
    });
    answer({ text: "Turned off the Office lights", confirmation: true });
    await until(() => steps(run).some((step) => step.step === "reply"));
    expect(chimes).toEqual([]);
    expect(replied).toEqual([
      { text: "Turned off the Office lights", confirmation: true },
    ]);
  });
});

describe("a reply before the Assistant acts", () => {
  it("plays no success chime, and the error chime only before words that report a problem", async () => {
    const { wake, asked, until, steps, chimes, replied, playError, listening } =
      setup();
    const opened = await wake();
    if (!opened.accepted) throw new Error(opened.refusal);
    await until(() => asked.length === 1);
    asked[0]!.answer.resolve({
      text: "I can't change lights: they're off in Settings.",
      problem: true,
    });
    await until(() => steps(opened.run).some((step) => step.step === "reply"));
    expect(chimes).toEqual([]);
    expect(replied).toEqual([
      {
        text: "I can't change lights: they're off in Settings.",
        problem: true,
      },
    ]);
    listening.close(driver, { run: opened.run, end: "played" });
    expect(kinds(steps(opened.run))).not.toContain("error");
    expect(playError).not.toHaveBeenCalled();
  });
});
