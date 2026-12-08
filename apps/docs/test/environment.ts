import { builtinEnvironments } from "vitest/runtime";

// Astro components render on the server; the assertions inspect their HTML.
export default {
  ...builtinEnvironments.jsdom,
  name: "astro",
  viteEnvironment: "ssr",
};
