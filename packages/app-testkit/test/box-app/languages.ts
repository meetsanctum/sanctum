import { defineApp } from "@meetsanctum/app-sdk";

import { answers } from "../../../app-sdk/test/intl-cases.js";

// An app that logs what its box's `Intl` answers, some cases to a line, for
// comparing with Node's.

// A box cuts a line at 8 KB and ends after 1,000 of them in ten seconds.
const lineLength = 4_000;

export default defineApp({
  id: "sanctum.example",
  name: "Example",
  version: "1.0.0",
  core: "^2.0.0",
  permissions: [],
  actions: [],
  events: [],
  async start() {
    let line: string[] = [];
    const log = async () => {
      console.log(JSON.stringify(line));
      line = [];
      // The box may work for two seconds without a pause.
      await new Promise((done) => setTimeout(done, 0));
    };
    for (const answer of answers(Intl)) {
      line.push(answer);
      if (line.join().length > lineLength) await log();
    }
    await log();
    console.log("done");
  },
});
