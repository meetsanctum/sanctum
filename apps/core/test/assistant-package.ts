import type { AppDefinition } from "@meetsanctum/app-sdk";
import { createAssistantApp } from "@meetsanctum/assistant";
import { fileURLToPath } from "node:url";

import type { AppPackage } from "./runner-apps.js";

// Sanctum's Assistant as the core hosts it, with its own database: each
// test's core gets an Assistant of its own unless it brings one.

export const assistantMigrations = fileURLToPath(
  new URL("../../../catalog/apps/assistant/migrations", import.meta.url),
);

export function assistantPackage(
  app: AppDefinition = createAssistantApp(),
): AppPackage {
  return { app, origin: "official", migrationsFolder: assistantMigrations };
}
