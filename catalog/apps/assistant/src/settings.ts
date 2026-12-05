import { settingWords } from "@meetsanctum/app-sdk";
import { z } from "zod";

import { periods } from "./keeping.js";
import { inEachLanguage } from "./words.js";

// How long the Assistant keeps conversations, which Settings → Apps →
// Assistant shows: a thread moves to Archived 30, 60 or 90 days after it
// was last asked in, or never, and is deleted from Archived 30, 60 or 90
// days after it moved there, or never.

const periodWords = {
  "30": inEachLanguage((words) => words.keeping.after(30)),
  "60": inEachLanguage((words) => words.keeping.after(60)),
  "90": inEachLanguage((words) => words.keeping.after(90)),
  never: inEachLanguage((words) => words.keeping.never),
};

export const assistantSettings = z.object({
  archiveAfter: z
    .enum(periods)
    .default("30")
    .meta(
      settingWords({
        title: inEachLanguage((words) => words.keeping.archiveAfter),
        description: inEachLanguage((words) => words.keeping.archiveAbout),
        options: periodWords,
      }),
    ),
  deleteAfter: z
    .enum(periods)
    .default("30")
    .meta(
      settingWords({
        title: inEachLanguage((words) => words.keeping.deleteAfter),
        description: inEachLanguage((words) => words.keeping.deleteAbout),
        options: periodWords,
      }),
    ),
});
