import type { Language } from "@meetsanctum/app-sdk";
import type { ClientTransport, Platform } from "@meetsanctum/auth-protocol";

import { linkedDevicesWords } from "./linked-devices-words";

/** How a platform a client runs on is named to people, in a language. */
export const platformName = (language: Language, platform: Platform) =>
  linkedDevicesWords[language].platforms[platform];

/**
 * What kind of device a client is, named to people: a wall display, which
 * the core knows by the port it connects on, or else its platform, as the
 * device said when it signed in.
 */
export const deviceKindName = (
  language: Language,
  device: { platform: Platform; transport: ClientTransport },
) =>
  device.transport === "display"
    ? linkedDevicesWords[language].wallDisplays.wallDisplay
    : platformName(language, device.platform);
