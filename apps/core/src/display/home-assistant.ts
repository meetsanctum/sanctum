import type { FastifyInstance } from "fastify";

// Home Assistant compatibility: displays made for Home Assistant, such as
// Shelly's Wall Displays, ask the address they're given for Home
// Assistant's first sign-in form before they open it in their web view. The
// display port answers that one check, with the form Home Assistant sends,
// and nothing else of Home Assistant's: what the display then opens is
// Sanctum's own shell, where it shows a code. The core announces no Home
// Assistant service, so nothing finds it as Home Assistant by itself.

export const loginFlowPath = "/auth/login_flow";

const loginFlow = {
  type: "form",
  flow_id: "0".repeat(32),
  handler: ["homeassistant", null],
  step_id: "init",
  data_schema: [
    { type: "string", name: "username", required: true },
    { type: "string", name: "password", required: true },
  ],
  errors: {},
  description_placeholders: null,
  last_step: null,
  preview: null,
} as const;

/** Answers Home Assistant's check on the display port. */
export function registerHomeAssistantCheck(app: FastifyInstance) {
  app.register(async (scope) => {
    // Give an empty media type to the fallback parser as an untyped body.
    scope.addHook("onRequest", async (request) => {
      if (request.headers["content-type"]?.trim() === "") {
        request.headers["content-type"] = "application/octet-stream";
      }
    });
    // Buffer within the route's limit, then discard the body without parsing it.
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(
      "*",
      { parseAs: "buffer" },
      (_request, _body, done) => done(null),
    );
    scope.post(
      loginFlowPath,
      { config: { public: true }, bodyLimit: 4 * 1024 },
      async (_request, reply) =>
        reply.header("cache-control", "no-store").send(loginFlow),
    );
  });
}
