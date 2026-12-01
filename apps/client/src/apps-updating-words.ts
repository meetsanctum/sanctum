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

export const homeStatusLabel = "Home status";
export const appsStatusLabel = (at: number, total: number) =>
  `Apps, updating ${at} of ${total}`;
