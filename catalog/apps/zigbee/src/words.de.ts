import type { Words } from "@meetsanctum/app-sdk/words";

import type { en } from "./words.en.js";

// What Zigbee shows in German.

export const de: Words<typeof en> = {
  name: "Zigbee",
  summary:
    "Bindet deine Zigbee-Lichter, -Steckdosen, -Fernbedienungen und -Sensoren ein.",
  serviceReason: "Um mit deinen Zigbee-Geräten zu sprechen.",
  devicesReason:
    "Um deine Zigbee-Geräte hinzuzufügen und zu zeigen, was sie gerade tun.",
  statusAction: "Status der Bridge",
  waitingForBridge: "Wartet auf Zigbee2MQTT",
};
