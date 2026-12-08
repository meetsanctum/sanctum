import type { AiToolRefusal } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  answer,
  ask,
  askForSteps,
  json,
  lit,
  refused,
} from "./request-support.js";

const lights = { tool: "lights", input: { place: { kind: "home" }, to: "on" } };

describe("replies after the model calls tools", () => {
  it.each([
    ["en", "Done.", "Done."],
    ["de", "Erledigt.", "Done"],
    ["de", "Erledigt.", "fertig!"],
  ] as const)(
    "confirms in %s with %s when the model did just what was asked",
    async (language, text, said) => {
      const { replies } = await ask("make it cosy", {
        language,
        model: { answers: [answer(lights), answer(said)] },
      });
      expect(replies).toEqual([{ text, confirmation: true }]);
    },
  );

  it("says Done in the request's language, without the chime, when nothing changed", async () => {
    const { replies } = await ask("make it cosy", {
      model: { answers: [answer("Done.")] },
    });
    expect(replies).toEqual([{ text: "Done." }]);
    const german = await ask("mach es gemütlich", {
      language: "de",
      model: { answers: [answer("Done.")] },
    });
    expect(german.replies).toEqual([{ text: "Erledigt." }]);
  });

  it("makes a failed tool call a problem, but not the model's own mistake", async () => {
    const failed = await ask("make it cosy", {
      tools: { lights: () => refused({ code: "failed" }) },
      model: {
        answers: [answer(lights), answer("The lights didn't answer.")],
      },
    });
    expect(failed.replies).toEqual([
      { text: "The lights didn't answer.", problem: true },
    ]);
    const mistaken = await ask("make it cosy", {
      tools: {
        lights: (input) =>
          input.to === "on"
            ? json({ lights: [lit("Desk Lamp")] })
            : refused({ code: "invalid_input" }),
      },
      model: {
        answers: [
          answer({ tool: "lights", input: { to: 3 } }),
          answer(lights),
          answer("Done."),
        ],
      },
    });
    expect(mistaken.replies).toEqual([{ text: "Done.", confirmation: true }]);
  });

  it("asks for confirmation without a problem or a failed action", async () => {
    const question = "The fridge normally stays on. Should I turn it off?";
    const options = [{ label: "Turn off" }, { label: "Leave on" }];
    const { replies, steps } = await askForSteps("turn the fridge off", {
      from: "client",
      tools: {
        device_command: () =>
          refused({ code: "needs_confirmation", device: "fridge" }),
      },
      model: {
        answers: [
          answer({
            tool: "device_command",
            input: {
              device: "fridge",
              capability: "switch",
              command: { on: false },
            },
          }),
          answer({ tool: "ask", input: { question, options } }),
        ],
      },
    });
    expect(replies).toEqual([
      { text: question, ask: { question, options, several: false } },
    ]);
    expect(steps?.filter((step) => step.kind === "action")).toEqual([]);
  });

  it.each<{ tool: string; refusal: AiToolRefusal }>([
    {
      tool: "history",
      refusal: { code: "areas_off", areas: ["history.read"] },
    },
    {
      tool: "sanctum_example_status",
      refusal: {
        code: "offer_off",
        app: "sanctum.example",
        item: "example.status",
      },
    },
  ])(
    "confirms a successful change after $tool refused a read",
    async ({ tool, refusal }) => {
      const { replies } = await ask("make it cosy", {
        tools: { [tool]: () => refused(refusal) },
        model: {
          answers: [
            answer({ tool, input: {} }),
            answer(lights),
            answer("Done."),
          ],
        },
      });
      expect(replies).toEqual([{ text: "Done.", confirmation: true }]);
    },
  );

  it.each<{ refusal: AiToolRefusal; fallback: string }>([
    {
      refusal: { code: "areas_off", areas: ["devices.control:switch"] },
      fallback:
        "Das darf ich nicht. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
    },
    {
      refusal: { code: "device_not_for_agents", device: "device-lock" },
      fallback: "Dieses Gerät kann nur ein Mensch ändern.",
    },
  ])(
    "reports a blocked device command ($refusal.code) and any partial success",
    async ({ refusal, fallback }) => {
      const command = { tool: "device_command", input: {} };
      const tools = { device_command: () => refused(refusal) };
      const request = "mach es gemütlich und schalte die Steckdose an";
      const blocked = await ask(request, {
        language: "de",
        tools,
        model: { answers: [answer(command), answer("Done.")] },
      });
      expect(blocked.replies).toEqual([{ text: fallback }]);

      const partial = await ask(request, {
        language: "de",
        tools,
        model: { answers: [answer(lights, command), answer("Erledigt.")] },
      });
      expect(partial.replies).toEqual([
        { text: `Einiges habe ich geändert. ${fallback}`, problem: true },
      ]);

      const explanation = "Das Licht ist an. Die Steckdose ist gesperrt.";
      const explained = await ask(request, {
        language: "de",
        tools,
        model: { answers: [answer(lights, command), answer(explanation)] },
      });
      expect(explained.replies).toEqual([{ text: explanation }]);
    },
  );

  it("reports a blocked light change after a device command worked", async () => {
    const { replies } = await ask("make it cosy and switch the plug on", {
      tools: {
        lights: () =>
          refused({ code: "areas_off", areas: ["devices.control:light"] }),
        device_command: () => json({}),
      },
      model: {
        answers: [
          answer({ tool: "device_command", input: {} }, lights),
          answer("Done."),
        ],
      },
    });
    expect(replies).toEqual([
      {
        text: "I made some of the changes. I'm not allowed to do that. It can be switched on in Settings, What AI Agents Can Use.",
        problem: true,
      },
    ]);
  });

  it.each<{ tool: string; refusal: AiToolRefusal }>([
    {
      tool: "sanctum_example_tidy",
      refusal: {
        code: "offer_off",
        app: "sanctum.example",
        item: "example.tidy",
      },
    },
    {
      tool: "sanctum_example_sweep",
      refusal: {
        code: "offer_needs",
        app: "sanctum.example",
        item: "example.sweep",
        areas: ["people.read"],
        items: [],
      },
    },
  ])(
    "speaks the model's explanation for an app refusal ($refusal.code)",
    async ({ tool, refusal }) => {
      const explanation = "Das Licht ist an. Die andere Aktion ist gesperrt.";
      const { replies } = await ask("mach es gemütlich und erledige den Rest", {
        language: "de",
        tools: { [tool]: () => refused(refusal) },
        model: {
          answers: [answer(lights, { tool, input: {} }), answer(explanation)],
        },
      });
      expect(replies).toEqual([{ text: explanation }]);
    },
  );

  it("confirms only a change that went through", async () => {
    const offline = () =>
      json({ lights: [lit("Desk Lamp", "offline"), lit("Floor Lamp")] });
    // A light that didn't answer is a problem, even when the tool isn't.
    expect(
      (
        await ask("make it cosy", {
          tools: { lights: offline },
          model: { answers: [answer(lights), answer("Done.")] },
        })
      ).replies,
    ).toEqual([{ text: "Some of that didn't work.", problem: true }]);
    // Nothing changed: no chime in place of words.
    expect(
      (
        await ask("make it cosy", {
          tools: {
            lights: () => json({ lights: [lit("Desk Lamp", "offline")] }),
          },
          model: { answers: [answer(lights), answer("Done.")] },
        })
      ).replies,
    ).toEqual([{ text: "Some of that didn't work.", problem: true }]);
    // Lights already as asked are what was asked.
    expect(
      (
        await ask("make it cosy", {
          tools: {
            lights: () =>
              json({
                lights: [
                  lit("Desk Lamp"),
                  lit("Floor Lamp", "skipped", "already"),
                ],
              }),
          },
          model: { answers: [answer(lights), answer("Done.")] },
        })
      ).replies,
    ).toEqual([{ text: "Done.", confirmation: true }]);
    // A read changes nothing.
    expect(
      (
        await ask("is the lamp on", {
          model: {
            answers: [
              answer({ tool: "home_overview", input: {} }),
              answer("Done."),
            ],
          },
        })
      ).replies,
    ).toEqual([{ text: "Done." }]);
  });
});
