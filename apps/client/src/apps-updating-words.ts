import { number, type Words } from "@meetsanctum/app-sdk/words";

// What Home's Apps tile and System's Updates say while apps update together,
// as after the system's own update.

/** "Updating 2 of 7": the app under way, counting from 1. */
export const updatingCount = (at: number, total: number) =>
  `Updating ${at} of ${total}`;

export const finishingTitle = "Finishing the update";

export const finishingLine =
  "Apps restart one at a time, those that run your devices first.";

/** What the progress bar is a bar of, for a screen reader. */
export const progressLabel = "Apps";

const en = {
  homeStatusLabel: "Home status",
  progressLabel,
  updatingCount,
  appsStatusLabel: (at: number, total: number) =>
    `Apps, updating ${at} of ${total}`,
};

const updatingCountDe = (at: number, total: number) =>
  `Aktualisierung ${number("de", at)} von ${number("de", total)}`;

const de: Words<typeof en> = {
  homeStatusLabel: "Status des Zuhauses",
  progressLabel: "Apps",
  updatingCount: updatingCountDe,
  appsStatusLabel: (at, total) => `Apps, ${updatingCountDe(at, total)}`,
};

export const appsUpdatingWords = { en, de };
