import { defineApp } from "@meetsanctum/app-sdk";

import { answers } from "../../../app-sdk/test/node-cases.js";
import { logAll } from "./log-all.js";

// An app that logs what its box's stand-ins for Node's crypto and Buffer
// answer, for comparing with Node's.

export default defineApp({
  id: "sanctum.example",
  name: "Example",
  version: "1.0.0",
  core: "^2.0.0",
  permissions: [],
  actions: [],
  events: [],
  start: () => logAll(answers()),
});
