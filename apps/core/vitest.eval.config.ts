import { defineConfig } from "vitest/config";

// The Assistant's behaviour eval (eval/assistant.eval.ts), apart from the
// tests: it asks a real model, so it runs only on demand, one case at a
// time.
export default defineConfig({
  test: {
    include: ["eval/**/*.eval.ts"],
    fileParallelism: false,
    sequence: { concurrent: false },
  },
});
