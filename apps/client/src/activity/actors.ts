import type {
  ActivityInfo,
  ActivityTrigger,
  ActivityWho,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";
import { pressPhrase } from "@meetsanctum/ui-sdk";

import { productName } from "../brand";
import { durationText } from "../device-history-data";
import { logWords } from "./log-words";

/**
 * What started a run: inside a line after the automation's name, or alone
 * starting one. A motion trigger's place, by its name, and how long it
 * waited, where the run's trigger says them.
 */
export function triggerWords(
  language: Language,
  clock: HomeClock,
  trigger: ActivityTrigger,
  at: string,
  alone = false,
) {
  const words = logWords[language].trigger;
  switch (trigger.piece) {
    case "time":
      return words.at(
        trigger.time
          ? clock.wallTimeText(trigger.time)
          : clock.timeText(Date.parse(at)),
        alone,
      );
    case "sun": {
      const event = words[trigger.event ?? "sunset"];
      const offset = trigger.offsetMinutes ?? 0;
      if (offset === 0) return event.at(alone);
      const duration = durationText(language, Math.abs(offset) * 60);
      return offset < 0 ? event.before(duration) : event.after(duration);
    }
    case "manual":
      return words.byHand(alone);
    case "press":
      return words.press(alone);
    case "motion":
      return trigger.place
        ? words.motionIn(trigger.place, alone)
        : words.motion(alone);
    case "noMotion": {
      const duration = trigger.forMinutes
        ? durationText(language, trigger.forMinutes * 60)
        : null;
      if (trigger.place) {
        return duration
          ? words.noMotionInFor(trigger.place, duration, alone)
          : words.noMotionIn(trigger.place, alone);
      }
      return duration
        ? words.noMotionFor(duration, alone)
        : words.noMotion(alone);
    }
    case "device":
      // A contact sensor's change, by the sensor's name then and which way
      // it went; any other device's is a change.
      if (trigger.opened === undefined) return words.change(alone);
      return trigger.opened
        ? words.opened(trigger.device ?? undefined, alone)
        : words.closed(trigger.device ?? undefined, alone);
    default:
      return words.change(alone);
  }
}

/** Who did it, on their own: a person, a device, an app, Sanctum. */
export function whoWords(language: Language, who: ActivityWho): string {
  const words = logWords[language].who;
  switch (who.kind) {
    case "person":
      return who.name ?? words.someoneWhoLeft;
    case "client":
      return who.name ?? words.sharedDevice;
    case "speaker":
      return who.name ?? words.smartSpeaker;
    case "workflow":
      return who.name ?? words.automation;
    case "app":
      return who.name ?? words.app;
    case "press":
      return words.press(
        who.name ?? words.remote,
        pressPhrase(who.action, language),
      );
    case "device":
      return words.outside;
    case "sanctum":
      return productName;
    case "agent":
      return who.name ?? words.agent;
    case "nobody":
      return "";
  }
}

/** Who did it, with the automation behind it and the app whose code it was. */
export function byWords(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
) {
  const words = logWords[language];
  const { who, run, app } = entry;
  // Each part of the line follows the one before after a comma.
  const parts: string[] = [];
  if (who.kind === "workflow" && run) {
    parts.push(
      run.name ?? whoWords(language, who),
      triggerWords(language, clock, run.trigger, entry.at),
    );
  } else {
    parts.push(whoWords(language, who));
    if (who.kind === "agent") {
      // An assistant acts for a person, or for a shared device or smart
      // speaker it was asked on.
      const attributedTo = who.askedBy ?? who.addedBy;
      if (attributedTo) {
        const how = who.askedBy ? words.askedBy : words.addedBy;
        parts.push(how[attributedTo.kind](attributedTo.name ?? undefined));
      }
    }
    // The automation in between, unless an app keeps it for a press.
    if (
      run &&
      !run.app &&
      who.kind !== "workflow" &&
      entry.action !== "workflow.run"
    ) {
      parts.push(words.through(run.name ?? undefined));
    }
  }
  const shownApp =
    app && !(who.kind === "app" && who.id === app.id) ? app.name : null;
  if (shownApp) parts.push(words.with(shownApp));
  return parts.filter(Boolean).join(", ");
}
