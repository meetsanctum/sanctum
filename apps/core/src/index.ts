import { loadConfig } from "./config.js";
import { createCore } from "./core.js";

// The core as a host runs it (core.ts): a signal stops it, as does the end of
// its input where it is told to watch that, and the process ends with its exit
// code once it has stopped, however it came to stop.
const config = loadConfig();
const core = createCore(config, {
  log: (message) => console.log(message),
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void core.stop("signal"));
}
if (config.stopsWithInput) {
  // A broken pipe is its end too.
  for (const end of ["end", "error"] as const) {
    process.stdin.on(end, () => void core.stop("signal"));
  }
  process.stdin.resume();
}
void core.start();
process.exit((await core.stopped).code);
