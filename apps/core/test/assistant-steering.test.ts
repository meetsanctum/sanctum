import {
  activityReadPermission,
  aiAssistantPermission,
  modelsUsePermission,
  type PermissionRequest,
  assistantAppId,
  defineApp,
  isActionError,
  type AssistantRequestCall,
  type RequestContext,
} from "@meetsanctum/app-sdk";
import { describe, expect, it, vi } from "vitest";

import { apart, base, running, useCleanUps } from "./app-apart-support.js";
import { askAssistant } from "./ask-support.js";
import { lampsCore } from "./devices-support.js";
import {
  claimed,
  deferredDelivery,
  deferredResult,
  post,
  type TestCore,
} from "./support.js";

// Each thread is a conversation with Sanctum's Assistant: a newer request in
// it takes over from one still running, whose later calls are refused, and
// a request ends when what it may use is taken away.

useCleanUps();

type Script = (
  ctx: RequestContext,
  request: AssistantRequestCall,
) => Promise<void>;

// A fake Assistant, whose handler each test sets.
const assistantGrant = {
  id: aiAssistantPermission,
  reason: "To do what you ask.",
  needed: true,
} satisfies PermissionRequest;

function fakeAssistant(
  script: { current: Script },
  permissions: PermissionRequest[],
) {
  return defineApp({
    ...base,
    id: assistantAppId,
    name: "Assistant",
    permissions,
    actions: [],
    requests: (ctx, request) => script.current(ctx, request),
  });
}

async function household(
  permissions = [assistantGrant] as PermissionRequest[],
) {
  const script: { current: Script } = { current: async () => {} };
  const { core, maya, lamp } = await lampsCore({
    apps: [{ app: fakeAssistant(script, permissions), origin: "official" }],
  });
  return { core, maya, lamp, script };
}

const grant = (
  core: TestCore,
  token: string,
  permission: string,
  granted: boolean,
) =>
  post(
    core,
    `/api/apps/${assistantAppId}/permissions/update`,
    { permission, granted },
    { token },
  );

// Each screen goes on in the conversation its first request started, as a
// chat does.
const threads = new Map<string, string>();

async function ask(
  core: TestCore,
  token: string,
  text: string,
  onStarted?: () => void,
) {
  const asked = await askAssistant(
    core,
    token,
    { text, thread: threads.get(token) },
    {
      onStarted({ thread }) {
        threads.set(token, thread);
        onStarted?.();
      },
    },
  );
  return { ...asked, statusCode: asked.response.statusCode };
}

describe("a thread's requests", () => {
  it.each([
    { required: true, permission: modelsUsePermission },
    { required: false, permission: aiAssistantPermission },
  ])(
    "ends an in-flight request when the $permission grant is revoked",
    async ({ required, permission }) => {
      const permissions = required
        ? [
            assistantGrant,
            {
              id: modelsUsePermission,
              reason: "To answer requests.",
              needed: true,
            },
          ]
        : [{ ...assistantGrant, needed: false, startsOn: true }];
      const { core, maya, script } = await household(permissions);
      const entered = deferredDelivery();
      const aborted = deferredDelivery();
      const release = deferredDelivery();
      script.current = async (_ctx, request) => {
        if (request.text === "Wait") {
          request.signal.addEventListener("abort", aborted.resolve, {
            once: true,
          });
          entered.resolve();
          await release.promise;
        } else {
          await request.reply({ text: "Here." });
        }
      };
      try {
        await ask(core, maya.token, "First");
        const pending = ask(core, maya.token, "Wait");
        await entered.promise;
        expect(
          (await grant(core, maya.token, permission, false)).statusCode,
        ).toBe(200);
        expect((await pending).ended).toBe("unavailable");
        await aborted.promise;
        expect(core.apps.isRunning(assistantAppId)).toBe(!required);
        expect(
          (await grant(core, maya.token, permission, true)).statusCode,
        ).toBe(200);
        await running(core, assistantAppId);
        expect((await ask(core, maya.token, "After regrant")).reply).toEqual(
          "Here.",
        );
      } finally {
        release.resolve();
      }
    },
  );

  it("ends the Assistant's request when an AI area is switched off", async () => {
    const { core, maya, script } = await household([
      assistantGrant,
      { id: modelsUsePermission, reason: "To answer requests.", needed: true },
    ]);
    const setArea = (on: boolean) =>
      post(
        core,
        "/api/agents/can-use/area",
        { id: activityReadPermission, on },
        { token: maya.token },
      );
    expect((await setArea(true)).statusCode).toBe(200);
    const reading = deferredResult<AbortSignal>();
    const resume = deferredDelivery();
    const refusal = deferredResult<unknown>();
    script.current = async (ctx, request) => {
      const answer = await ctx.ai.call("activity", {});
      if (request.text === "What happened?") {
        expect(answer.isError).toBe(false);
        reading.resolve(request.signal);
        await resume.promise;
        try {
          await ctx.models
            .answer({
              messages: [{ role: "user", content: answer.text }],
            })
            .text();
          refusal.resolve(null);
        } catch (error) {
          refusal.resolve(isActionError(error) ? error.code : error);
        }
        return;
      }
      await request.reply({
        text: answer.isError
          ? "Activity unavailable."
          : "Here's what happened.",
      });
    };
    const pending = ask(core, maya.token, "What happened?");
    try {
      const signal = await reading.promise;
      expect((await setArea(false)).statusCode).toBe(200);
      await vi.waitFor(() => expect(signal.aborted).toBe(true));
      resume.resolve();
      expect((await pending).reply).toEqual(null);
      expect(await refusal.promise).toBe("turn_ended");
      expect((await ask(core, maya.token, "And before that?")).reply).toEqual(
        "Activity unavailable.",
      );
    } finally {
      resume.resolve();
    }
  });
});

describe("a newer request in the same thread", () => {
  it("takes over: the first's calls are refused", async () => {
    const { core, maya, lamp, script } = await household();
    const called = deferredDelivery();
    const started = deferredDelivery();
    const refusal = deferredResult<unknown>();
    script.current = async (ctx, request) => {
      if (request.text === "Turn on the kitchen lamp") {
        await ctx.ai.call("device_command", {
          device: lamp,
          capability: "light",
          command: { on: true },
        });
        called.resolve();
        await new Promise((aborted) =>
          request.signal.addEventListener("abort", aborted, { once: true }),
        );
        try {
          await ctx.ai.list();
          refusal.resolve(null);
        } catch (error) {
          refusal.resolve(isActionError(error) ? error.code : error);
        }
        return;
      }
      await request.reply({ text: "Okay, the dining room." });
    };

    const first = ask(
      core,
      maya.token,
      "Turn on the kitchen lamp",
      started.resolve,
    );
    await Promise.all([called.promise, started.promise]);
    const second = await ask(core, maya.token, "No, the dining room");

    expect(second.reply).toEqual("Okay, the dining room.");
    expect((await first).reply).toEqual(null);
    expect(await refusal.promise).toBe("turn_ended");
  });
});

describe("a request in the Assistant's own container", () => {
  it("hears its call end as a newer request takes over", async () => {
    const entered = deferredDelivery();
    const refusal = deferredResult<unknown>();
    const app = defineApp({
      ...base,
      id: assistantAppId,
      name: "Assistant",
      permissions: [
        {
          id: aiAssistantPermission,
          reason: "To do what you ask.",
          needed: true,
        },
      ],
      actions: [],
      async requests(ctx, request) {
        if (request.text === "First") {
          await ctx.ai.call("x".repeat(64), {});
          await expect(ctx.ai.call("x".repeat(65), {})).rejects.toThrow(
            "A tool's call is its name and an input object",
          );
          entered.resolve();
          await new Promise((aborted) =>
            request.signal.addEventListener("abort", aborted, { once: true }),
          );
          try {
            await ctx.ai.list();
            refusal.resolve(null);
          } catch (error) {
            refusal.resolve(isActionError(error) ? error.code : error);
          }
          return;
        }
        await request.reply({ text: request.text });
      },
    });
    const { core } = await apart(app);
    const maya = await claimed(core);
    await running(core, assistantAppId);

    const first = ask(core, maya.token, "First");
    await entered.promise;
    const second = await ask(core, maya.token, "Second");

    expect(second.reply).toEqual("Second");
    expect((await first).reply).toEqual(null);
    expect(await refusal.promise).toBe("turn_ended");
  });
});
