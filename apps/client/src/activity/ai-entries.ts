import {
  modelProviders,
  permissionWords,
  type ActivityInfo,
} from "@meetsanctum/app-sdk";
import type { HomeClock } from "@meetsanctum/app-sdk/clock";
import type { Language } from "@meetsanctum/app-sdk/languages";
import { list } from "@meetsanctum/app-sdk/words";

import { providerNames } from "../models/sentences";
import { byWords } from "./actors";
import type { Words } from "./entries";
import { logWords } from "./log-words";
import { setupEntryWords } from "./setup-words";

// How the activity log's entries of AI read: adding an AI agent and what AI
// agents can use, what they were refused or held back from, the home's AI
// models as the household adds, chooses, changes and removes them, and apps'
// turns with the one in use.

// A source as the entry kept it, such as "Qwen3 8B on Office Mac".
function sourceWords(language: Language, detail: ActivityInfo["detail"]) {
  const words = setupEntryWords[language].models;
  const model = typeof detail?.model === "string" ? detail.model : words.aModel;
  if (typeof detail?.computer === "string") {
    return words.on(model, detail.computer);
  }
  if (detail?.kind === "sanctum") return words.onSanctum(model);
  const provider = modelProviders.find((each) => each === detail?.kind);
  return provider ? words.with(model, providerNames[provider]) : model;
}

export function aiEntry(
  language: Language,
  clock: HomeClock,
  entry: ActivityInfo,
): Words | null {
  const { agents, models } = setupEntryWords[language];
  const by = byWords(language, clock, entry);
  const name = entry.subject?.name ?? undefined;
  const said = (title: string) => ({
    title,
    detail: by,
    problem: entry.outcome !== "ok",
  });
  switch (entry.action) {
    // Adding an AI agent: its setup, and the agent's connector collecting
    // its token with the setup's code.
    case "agents.setup": {
      const added = entry.detail?.name;
      return said(
        agents.startedAdding(typeof added === "string" ? added : undefined),
      );
    }
    case "agents.setup-cancel":
      return said(agents.stoppedAdding);
    case "agents.add":
      if (entry.outcome === "ok") return said(agents.added(name));
      return {
        title:
          entry.reason === "too_many_attempts"
            ? agents.triedCodes
            : agents.wrongCode,
        detail: by,
        problem: true,
      };
    case "agents.can-use": {
      // An app's offer by the title it kept, one of the core's areas by its
      // permission's words.
      const item = String(entry.detail?.item ?? "");
      const title =
        typeof entry.detail?.title === "string"
          ? entry.detail.title
          : permissionWords(language, item).title;
      return said(
        entry.detail?.on === true
          ? agents.letUse(title)
          : agents.stoppedUsing(title),
      );
    }
    // One of the core's tools an AI agent called while what it needs is off.
    case "agents.refused": {
      const items = Array.isArray(entry.detail?.items)
        ? entry.detail.items.map((item) =>
            agents.quoted(permissionWords(language, String(item)).title),
          )
        : [];
      return said(
        items.length > 0
          ? agents.notAllowed(list(language, items))
          : agents.notAllowedApps,
      );
    }
    // An AI agent over one of the endpoint's limits, at most once a minute.
    case "agents.limited":
      return said(
        entry.reason === "at_once"
          ? agents.atOnce
          : entry.reason === "commands"
            ? agents.commands
            : agents.tooOften,
      );
    case "models.add":
      return said(models.added(sourceWords(language, entry.detail)));
    case "models.use":
      return said(models.chose(sourceWords(language, entry.detail)));
    case "models.change":
      return said(
        entry.detail?.key === true
          ? models.replacedKey(sourceWords(language, entry.detail))
          : models.changed(sourceWords(language, entry.detail)),
      );
    case "models.remove":
      return said(models.removed(sourceWords(language, entry.detail)));
    // One turn of an app's with the AI model: never what was said.
    case "models.turn": {
      const app =
        typeof entry.detail?.appName === "string"
          ? entry.detail.appName
          : logWords[language].who.app;
      const hasSeveralModels = Array.isArray(entry.detail?.models);
      const source = hasSeveralModels
        ? models.several
        : typeof entry.detail?.model === "string"
          ? sourceWords(language, entry.detail)
          : null;
      if (!source) return said(models.noneInUse(app));
      if (entry.outcome !== "ok") {
        return said(
          hasSeveralModels
            ? models.severalDidntAnswer(app)
            : models.didntAnswer(source, app),
        );
      }
      const tokens =
        typeof entry.detail?.tokens === "number" ? entry.detail.tokens : 0;
      const seconds =
        typeof entry.detail?.ms === "number" ? entry.detail.ms / 1000 : 0;
      return said(models.asked(app, source, tokens, seconds));
    }
  }
  return null;
}
