import type {
  RequestEnd,
  RequestEvent,
  RequestReply,
} from "@meetsanctum/app-sdk";

import { ActionCallError } from "../app-host/errors.js";

// How a request ended for the speaker: its reply, or none, or the reason it
// failed, as Activity keeps it.
type Answer = { reply: RequestReply | null } | { error: string };

// A request as its speaker follows it, by its events.
export function followedRequest() {
  let actingNow!: () => void;
  const acting = new Promise<"acting">((resolve) => {
    actingNow = () => resolve("acting");
  });
  let workingNow!: () => void;
  const working = new Promise<void>((resolve) => (workingNow = resolve));
  let answer!: (answer: Answer) => void;
  const answered = new Promise<Answer>((resolve) => (answer = resolve));
  let end!: () => void;
  const ended = new Promise<void>((resolve) => (end = resolve));
  return {
    acting,
    working,
    answered,
    // Its turn is over, which may be after its reply.
    ended,
    watch(event: RequestEvent) {
      if (event.kind === "acting") actingNow();
      else if (event.kind === "working") workingNow();
      else if (event.kind === "reply") answer({ reply: event.reply });
      else if (event.kind === "ended") {
        answer(unanswered(event.why));
        end();
      }
    },
    // The core didn't take it.
    refused(error: unknown) {
      answer({
        error: error instanceof ActionCallError ? error.code : "failed",
      });
      end();
    },
  };
}

// A request that ended without a reply: quiet when it was done, taken over
// or stopped, else a failure the speaker says. Activity keeps a request
// whose time ran out as failed, as any other.
function unanswered(why: RequestEnd): Answer {
  if (why === "done" || why === "taken_over" || why === "stopped") {
    return { reply: null };
  }
  return { error: why === "timed_out" ? "failed" : why };
}
