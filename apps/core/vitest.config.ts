import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // On CI the core's tests run alongside every other package's, and a test
    // that takes 0.15 s on a Mac took over 5 s there, past Vitest's default.
    // A test that hangs still fails.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
