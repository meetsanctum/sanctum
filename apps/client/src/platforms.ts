import type { Language } from "@meetsanctum/app-sdk";
import type { Platform } from "@meetsanctum/auth-protocol";

import { linkedDevicesWords } from "./linked-devices-words";

/** How a platform a client runs on is named to people, in a language. */
export const platformName = (language: Language, platform: Platform) =>
  linkedDevicesWords[language].platforms[platform];
