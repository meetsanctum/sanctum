import type {
  AddResult,
  DeviceInfo,
  DeviceQuestion,
  FoundDevice,
  AttemptEnd,
  Language,
} from "@meetsanctum/app-sdk";
import { useLanguage, type LiveFeed } from "@meetsanctum/ui-sdk";
import { useCallback, useEffect, useRef, useState } from "react";

import { addDevicesWords } from "./add-devices-words";
import { CoreError, coreJson } from "./core-fetch";
import {
  answersFor,
  askingOf,
  cancelQuietly,
  endedWords,
  isAsking,
  isComplete,
  isEnded,
  isLastsUp,
  lastingOf,
  newAttemptId,
  useNow,
  type Asking,
} from "./device-asking";
import { problemReason } from "./device-parts";
import { refusalWords, type Refused } from "./device-questions";

// Adding a device a driver found, as Add devices' cards and Settings →
// Devices' dialog both do: the answers to what its driver asks first, the
// attempt it names from the first press, each step it asks once started,
// Cancel, and why it didn't add the device. Whatever is still open when the
// one adding goes away is cancelled, as when its card or dialog closes.

/** What pressing Add again would do after adding stopped, if anything can. */
export type Retry = "try" | "add" | null;

export type AddFailure = {
  reason: string;
  // Stopping it is what failed, not adding it.
  stopping?: true;
  retry: Retry;
  // Its app isn't running, so that app's page is where to go next.
  notRunning?: true;
  // The run that opened the attempt ended. Its app may be running again.
  driverStopped?: true;
  // The core said it ended between requests, so what asked has gone from
  // under the person: focus goes to where the problem shows.
  outside?: true;
};

function addProblem(
  language: Language,
  error: unknown,
  appName: string | null,
) {
  const words = addDevicesWords[language];
  if (error instanceof CoreError) {
    switch (error.code) {
      case "unavailable":
        return words.cantAddNow(appName);
      case "timeout":
        return words.noTimelyAnswer(appName);
      case "not_found":
        return words.goneFromNetwork;
      case "app_failed":
        return words.appFailed(appName);
    }
  }
  return problemReason(language, error);
}

// Trying again can't help a device that's gone or an app that isn't running.
const retryAfter = (error: unknown): Retry =>
  error instanceof CoreError &&
  (error.code === "not_found" || error.code === "unavailable")
    ? null
    : "try";

export type Doing = "adding" | "checking" | "asking" | "stopping";

export function useFoundAdding(
  found: FoundDevice,
  appName: string | null,
  onAdded: (device: DeviceInfo) => void,
  // Where the core says an attempt ended outside a request, as its app
  // stopped or restarted, so it shows at once rather than at the next press.
  live?: LiveFeed,
) {
  const language = useLanguage();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState<Refused>();
  const [failure, setFailure] = useState<AddFailure>();
  // What the press under way does: start, answer, ask again or stop.
  const [doing, setDoing] = useState<Doing | null>(null);
  const request = useRef<{ what: Doing } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  // The attempt open from the first press until it ends.
  const attempt = useRef<{ id: string; ended?: AttemptEnd } | null>(null);
  const subscription = useRef<(() => void) | undefined>(undefined);
  const stopListening = useCallback(() => {
    subscription.current?.();
    subscription.current = undefined;
  }, []);
  const clearAttempt = useCallback(() => {
    attempt.current = null;
    stopListening();
  }, [stopListening]);
  // An answer that arrives once the one adding is gone goes nowhere, and an
  // attempt still open ends with it.
  const isShown = useRef(true);
  const device = { driver: found.driver, key: found.key };
  const deviceRef = useRef(device);
  deviceRef.current = device;
  const added = useRef(onAdded);
  added.current = onAdded;
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
      if (attempt.current) {
        cancelQuietly("/api/devices/add/cancel", {
          ...deviceRef.current,
          attempt: attempt.current.id,
        });
      }
      clearAttempt();
    };
  }, [clearAttempt]);

  const now = useNow(asking !== null);
  // The attempt's time ran out: the core ended it.
  useEffect(() => {
    if (asking && doing === null && !failure?.stopping && now >= asking.until) {
      clearAttempt();
      setAsking(null);
      setAnswers({});
      const reason = endedWords(language, "adding", "time", appName);
      setFailure(reason ? { reason, retry: "add" } : undefined);
    }
  }, [asking, doing, failure?.stopping, now, appName, clearAttempt, language]);

  const answerTo = (id: string) =>
    Object.hasOwn(answers, id) ? answers[id]! : "";
  const lastsUp = asking !== null && isLastsUp(asking, now);

  // Takes where adding got to.
  const took = (
    result: AddResult,
    answered: readonly DeviceQuestion[],
    outside = false,
  ) => {
    if (isAsking(result)) {
      setAsking(askingOf(result, answered));
      setAnswers({});
      return;
    }
    clearAttempt();
    setAsking(null);
    // Only the first fields stay for someone to correct.
    if (asking || !("refused" in result)) setAnswers({});
    if ("added" in result) {
      added.current(result.added);
    } else if ("refused" in result) {
      // A refusal of adding it at all is said in its driver's words.
      const refusal = result.refused;
      if ("question" in refusal && !asking) {
        setRefused(refusal);
      } else {
        const reason =
          "question" in refusal
            ? refusalWords(answered, refusal)
            : found.refusals[refusal.refusal];
        setFailure(reason ? { reason, retry: "add" } : undefined);
      }
    } else if (isEnded(result)) {
      const reason = endedWords(language, "adding", result.ended, appName);
      setFailure(
        reason
          ? {
              reason,
              retry:
                result.ended === "replaced" || result.ended === "removed"
                  ? null
                  : "add",
              ...(result.ended === "stopped" ? { driverStopped: true } : {}),
              ...(outside ? { outside: true } : {}),
            }
          : undefined,
      );
    }
  };

  // Subscribe before sending the first request. Its reply may arrive after
  // the end notice, in which case only a terminal reply takes precedence.
  const takeOutside = useRef(took);
  takeOutside.current = took;
  const listen = useCallback(
    (feed: LiveFeed | undefined) => {
      stopListening();
      subscription.current = feed?.subscribe({
        message(message) {
          const current = attempt.current;
          if (
            message.type !== "attempt.ended" ||
            current?.id !== message.attempt ||
            !isShown.current
          )
            return;
          if (request.current) {
            current.ended = message.ended;
          } else {
            takeOutside.current({ ended: message.ended }, [], true);
          }
        },
      });
    },
    [stopListening],
  );
  useEffect(() => {
    if (attempt.current) listen(live);
    return stopListening;
  }, [live, listen, stopListening]);

  const send = async (
    what: Doing,
    path: "/api/devices/add" | "/api/devices/add/cancel",
    json: Record<string, unknown>,
    answered: readonly DeviceQuestion[],
  ) => {
    if (
      request.current &&
      (what !== "stopping" || request.current.what === "stopping")
    )
      return;
    // Cancel can overtake a step's reply. Only the latest request changes what shows.
    const current = { what };
    request.current = current;
    const stillCurrent = () => isShown.current && request.current === current;
    setDoing(what);
    setRefused(undefined);
    setFailure(undefined);
    try {
      const result = await coreJson<AddResult>(path, {
        method: "POST",
        json: { ...device, ...json },
      });
      if (!stillCurrent()) return;
      const ended = attempt.current?.ended;
      if (ended && isAsking(result)) {
        const ending = { ended };
        took(ending, [], true);
        return ending;
      }
      took(result, answered);
      return result;
    } catch (error) {
      if (!stillCurrent()) return;
      const ended = attempt.current?.ended;
      if (ended) {
        const ending = { ended };
        took(ending, [], true);
        return ending;
      }
      if (what === "stopping") {
        // Keep the attempt so Cancel can check its outcome again.
        setFailure({
          reason: problemReason(language, error),
          stopping: true,
          retry: null,
        });
        return;
      }
      if (attempt.current) {
        cancelQuietly("/api/devices/add/cancel", {
          ...device,
          attempt: attempt.current.id,
        });
      }
      clearAttempt();
      setAsking(null);
      setFailure({
        reason: addProblem(language, error, appName),
        retry: retryAfter(error),
        ...(error instanceof CoreError && error.code === "unavailable"
          ? { notRunning: true as const }
          : {}),
      });
    } finally {
      if (stillCurrent()) {
        request.current = null;
        setDoing(null);
      }
    }
  };

  /** Starts adding, with the answers to what its driver asks first. */
  const add = () => {
    if (request.current || failure?.stopping) return;
    const id = newAttemptId();
    attempt.current = { id };
    listen(live);
    void send(
      "adding",
      "/api/devices/add",
      {
        answers: Object.fromEntries(
          found.asks.map((question) => [question.id, answerTo(question.id)]),
        ),
        attempt: id,
      },
      found.asks,
    );
  };

  /** Answers the step asked, asks for a new code once its time is up, or starts. */
  const submit = () => {
    if (failure?.stopping) return;
    if (asking) {
      const lasting = lastingOf(asking);
      if (lastsUp && lasting) {
        void send(
          "asking",
          "/api/devices/add",
          { attempt: asking.attempt, step: asking.step, again: lasting.id },
          asking.asks,
        );
      } else if (isComplete(asking.asks, answers)) {
        void send(
          "checking",
          "/api/devices/add",
          {
            attempt: asking.attempt,
            step: asking.step,
            answers: answersFor(asking.asks, answers),
          },
          asking.asks,
        );
      }
      return;
    }
    if (isComplete(found.asks, answers)) add();
  };

  /**
   * Stops the attempt its driver is asking in, answering whether it
   * stopped. With nothing asked, there's nothing to wait for: what's under
   * way ends quietly as the one adding goes.
   */
  const cancel = async () => {
    if (request.current?.what === "stopping") return false;
    if (!asking) return true;
    const result = await send(
      "stopping",
      "/api/devices/add/cancel",
      { attempt: asking.attempt },
      asking.asks,
    );
    return (
      result !== undefined && isEnded(result) && result.ended === "cancelled"
    );
  };

  return {
    answers,
    answerTo,
    setAnswer: (question: string, value: string) =>
      setAnswers((before) => ({ ...before, [question]: value })),
    refused,
    failure,
    doing,
    asking,
    now,
    lastsUp,
    lasting: asking ? lastingOf(asking) : null,
    // Whether what its driver asks first is all answered.
    complete: isComplete(found.asks, answers),
    isWorking: doing !== null || asking !== null,
    add,
    submit,
    cancel,
  };
}
