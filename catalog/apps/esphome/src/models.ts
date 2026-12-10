import { deviceTypeOf, type DeclaredType } from "@meetsanctum/app-sdk";

import type { Session } from "./connection.js";
import type { Mapping } from "./entities.js";

// What a device is, from what its connection says: who made it and what it
// is, what its voice assistant can do, and its type.

// Keep the core's length limit without cutting a Unicode character in half.
export const label = (text: string | undefined) =>
  text
    ?.trim()
    .slice(0, 120)
    .replace(/[\uD800-\uDBFF]$/u, "") || null;

/**
 * Who made a device and what it is. A project named as ESPHome asks, maker
 * and product ("M5Stack.Atom Lite"), says both. Otherwise use the firmware's
 * manufacturer and the whole project name or board.
 */
export function makerOf(
  info: Pick<Session["info"], "projectName" | "manufacturer" | "model">,
) {
  if (info.projectName) {
    const [maker, product, extra] = info.projectName.split(".", 3);
    const manufacturer = label(maker);
    const model = label(product);
    if (extra === undefined && manufacturer && model) {
      return { manufacturer, model };
    }
  }
  return {
    manufacturer: label(info.manufacturer),
    model: label(info.projectName) ?? label(info.model),
  };
}

// The words that say a switch is a plug, where its device's switches have
// no class to say so: "Smart plug", "Outlet", "Socket".
const plugWords = /\b(plugs?|outlets?|sockets?)\b/i;

// ESPHome's voice assistant feature flag: the device listens for requests.
const voiceAssistantFlag = 1 << 0;

// And that it streams its microphone over the API connection.
const apiAudioFlag = 1 << 2;

/** Whether a device says it has a voice assistant. */
export const hasVoiceAssistant = (
  info: Pick<Session["info"], "voiceAssistantFeatureFlags">,
) => ((info.voiceAssistantFeatureFlags ?? 0) & voiceAssistantFlag) !== 0;

// And that it can play an announcement and then listen without its wake
// word (`start_conversation`).
const startConversationFlag = 1 << 5;

/** Whether its voice assistant can listen again after an announcement. */
export const startsConversation = (
  info: Pick<Session["info"], "voiceAssistantFeatureFlags">,
) =>
  hasVoiceAssistant(info) &&
  ((info.voiceAssistantFeatureFlags ?? 0) & startConversationFlag) !== 0;

/** Whether its voice assistant can stream its microphone over the API. */
export const streamsOverApi = (
  info: Pick<Session["info"], "voiceAssistantFeatureFlags">,
) =>
  hasVoiceAssistant(info) &&
  ((info.voiceAssistantFeatureFlags ?? 0) & apiAudioFlag) !== 0;

/**
 * What a device is. A device with microphones, its `audio` part, is a smart
 * speaker. A plug switches like any switch, so its switches' class says so
 * first: a device whose
 * every switch is an outlet is a plug, and one with any other class is what
 * its kinds make it. Where none of its switches has a class, a whole word in
 * its name or model says so. A light among its capabilities makes it a light
 * whatever its switches are.
 */
export function typeOf(
  mapping: Mapping,
  name: string,
  model: string | null,
): DeclaredType {
  const kinds = mapping.mapped.map((each) => each.capability.kind);
  if (kinds.includes("audio")) return "smart-speaker";
  // Only a switch entity has a class to read.
  const classes = mapping.mapped.flatMap((each) =>
    each.entity.type === "switch" ? [each.entity.deviceClass ?? ""] : [],
  );
  const plug =
    classes.length > 0 &&
    !kinds.includes("light") &&
    (classes.every((each) => each === "outlet") ||
      (classes.every((each) => each === "") &&
        plugWords.test(`${name} ${model ?? ""}`)));
  return plug ? "plug" : deviceTypeOf(kinds);
}
