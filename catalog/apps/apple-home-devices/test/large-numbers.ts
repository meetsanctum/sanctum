import { defineApp } from "@meetsanctum/app-sdk";

import { MRPMessage } from "../node_modules/@meetsanctum/apple-home-connect/dist/mrp/messages.js";

// An app that logs what the library reads in a box for numbers of 64 bits,
// more than JavaScript's own hold, for comparing with Node's.

// Each says what plays by its `uniqueIdentifier` alone.
const messages = [
  // 2 ** 53 + 1, the first that a number of JavaScript's can't hold.
  "08044a0b0a09508180808080808010",
  "08044a0c0a0a50ef9bafcd98b8d2fa5e",
  // The largest.
  "08044a0d0a0b50ffffffffffffffffff01",
];

export const largeNumbers = (): object[] =>
  messages.map((hex) => MRPMessage.decode(Buffer.from(hex, "hex")));

export default defineApp({
  id: "sanctum.apple-home-devices",
  name: "Large Numbers",
  version: "1.0.0",
  core: "^2.0.0",
  permissions: [],
  actions: [],
  events: [],
  start: async () => console.log(JSON.stringify(largeNumbers())),
});
