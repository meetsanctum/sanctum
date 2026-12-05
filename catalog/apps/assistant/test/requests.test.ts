import {
  ActionError,
  type AiToolAnswer,
  replyTextMaxLength,
  requestReplySchema,
  requestTextMaxLength,
  type RequestReply,
} from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import { ask, json, lit, overview, refused } from "./request-support.js";

describe("the Assistant's requests", () => {
  it("changes the speaker's room's lights when no named light matches", async () => {
    const { calls, replies } = await ask("turn off the lights");
    expect(calls).toEqual([
      { name: "home_overview", input: {} },
      {
        name: "lights",
        input: { place: { kind: "room", id: "room-office" }, to: "off" },
      },
    ]);
    expect(replies).toEqual([
      { text: "Office lights are off.", confirmation: true },
    ]);
  });

  it.each(["speaker", "client"] as const)(
    "chooses a named light over the room lights for a %s request",
    async (from) => {
      const named = {
        ...overview,
        devices: [
          ...overview.devices,
          { ...overview.devices[0], id: "device-lights", name: "Lights" },
        ],
      };
      const { calls, replies } = await ask("turn off the lights", {
        from,
        tools: { home_overview: () => json(named) },
      });
      expect(calls.at(-1)).toEqual({
        name: "lights",
        input: {
          place: {
            kind: "lights",
            lights: [{ device: "device-lights", capability: "light" }],
          },
          to: "off",
        },
      });
      expect(replies).toEqual([{ text: "Lights is off.", confirmation: true }]);
    },
  );

  it("asks which room when typed, and says when the speaker has none", async () => {
    expect(await ask("lights on", { from: "client" })).toEqual({
      calls: [{ name: "home_overview", input: {} }],
      replies: [{ text: "Which room's lights? Say the room too." }],
    });
    expect(await ask("lights on", { room: null })).toEqual({
      calls: [{ name: "home_overview", input: {} }],
      replies: [
        {
          text: "I'm not in a room yet. Choose my room in Settings, Devices.",
        },
      ],
    });
  });

  it("finds a room, a floor, the home and a light by name", async () => {
    const places = async (text: string) =>
      (await ask(text, { from: "client" })).calls.at(-1)?.input;
    expect(await places("turn on the kitchen lights")).toEqual({
      place: { kind: "room", id: "room-kitchen" },
      to: "on",
    });
    expect(
      await places("make the lights on the ground floor brighter"),
    ).toEqual({ place: { kind: "floor", id: "floor-ground" }, to: "brighter" });
    expect(await places("turn off all the lights")).toEqual({
      place: { kind: "home" },
      to: "off",
    });
    expect(await places("set the desk lamp to 30%")).toEqual({
      place: {
        kind: "lights",
        lights: [{ device: "device-desk", capability: "light" }],
      },
      set: { brightness: 30 },
    });
  });

  it("reads home_overview once for a sentence with a name", async () => {
    const { calls, replies } = await ask(
      "Set the kitchen lights to fifty percent",
    );
    expect(calls.map(({ name }) => name)).toEqual(["home_overview", "lights"]);
    expect(replies).toEqual([
      { text: "Kitchen lights are now at 50%.", confirmation: true },
    ]);
  });

  it.each([
    ["dim the lights", "room-office", "dimmer"],
    ["brighten the lights in the Kitchen", "room-kitchen", "brighter"],
  ])('sends the direction in "%s"', async (text, id, to) => {
    const { calls } = await ask(text);
    expect(calls.at(-1)).toEqual({
      name: "lights",
      input: { place: { kind: "room", id }, to },
    });
  });

  it.each([
    ["turn off the lights in Office", "room", "Office"],
    ["turn off the lights on Ground Floor", "floor", "Ground Floor"],
    ["turn off Desk Lamp", "light", "Desk Lamp"],
  ])(
    'asks which target for "%s" when two names match',
    async (text, kind, name) => {
      const duplicateNames = {
        ...overview,
        floors: [
          ...overview.floors,
          { id: "floor-other", name: "Ground Floor" },
        ],
        rooms: [...overview.rooms, { id: "room-other", name: "OFFICE" }],
        devices: [
          ...overview.devices,
          { ...overview.devices[0], id: "device-other", name: "Desk Lamp" },
        ],
      };
      expect(
        await ask(text, {
          tools: { home_overview: () => json(duplicateNames) },
        }),
      ).toEqual({
        calls: [{ name: "home_overview", input: {} }],
        replies: [{ text: `Which ${kind}? More than one is named ${name}.` }],
      });
    },
  );

  it("uses the speaker's room to choose between lights with the same name", async () => {
    const named = {
      ...overview,
      devices: [
        {
          ...overview.devices[0],
          id: "device-other",
          name: "DESK LAMP",
          roomId: "room-kitchen",
        },
        ...overview.devices,
      ],
    };
    const tools = { home_overview: () => json(named) };
    const { calls, replies } = await ask("turn off the desk lamp", { tools });
    expect(calls.at(-1)).toEqual({
      name: "lights",
      input: {
        place: {
          kind: "lights",
          lights: [{ device: "device-desk", capability: "light" }],
        },
        to: "off",
      },
    });
    expect(replies).toEqual([
      { text: "Desk Lamp is off.", confirmation: true },
    ]);

    const ambiguous = {
      calls: [{ name: "home_overview", input: {} }],
      replies: [{ text: "Which light? More than one is named DESK LAMP." }],
    };
    expect(
      await ask("turn off the desk lamp", { from: "client", tools }),
    ).toEqual(ambiguous);
    expect(
      await ask("turn off the desk lamp", {
        room: { id: "room-hall", name: "Hall" },
        tools,
      }),
    ).toEqual(ambiguous);
  });

  it("says which lights didn't answer, and when nothing changed", async () => {
    const answering = (lights: object[]) => ({
      lights: () => json({ change: null, lights }),
    });
    expect(
      (
        await ask("lights on", {
          tools: answering([lit("Desk Lamp"), lit("Shelf", "offline")]),
        })
      ).replies,
    ).toEqual([
      { text: "Office lights are on. Shelf didn't answer.", problem: true },
    ]);
    expect(
      (
        await ask("lights on", {
          tools: answering([lit("Desk Lamp", "skipped", "already")]),
        })
      ).replies,
    ).toEqual([{ text: "Office lights are already on." }]);
    expect(
      (
        await ask("lights on", {
          tools: answering([
            lit("Desk Lamp", "skipped", "already"),
            lit("Shelf", "offline"),
          ]),
        })
      ).replies,
    ).toEqual([
      { text: "Nothing changed. Shelf didn't answer.", problem: true },
    ]);
    expect(
      (
        await ask("lights down", {
          tools: answering([lit("Desk Lamp", "skipped", "off")]),
        })
      ).replies,
    ).toEqual([{ text: "Office lights are off." }]);
    expect(
      (
        await ask("lights down", {
          tools: answering([
            lit("Desk Lamp", "skipped", "off"),
            lit("Shelf", "skipped", "already"),
          ]),
        })
      ).replies,
    ).toEqual([{ text: "Nothing changed." }]);
    expect(
      (
        await ask("lights on", {
          tools: answering([lit("Desk Lamp", "offline")]),
        })
      ).replies,
    ).toEqual([{ text: "Office lights didn't answer.", problem: true }]);
    expect((await ask("lights on", { tools: answering([]) })).replies).toEqual([
      { text: "Office has no lights." },
    ]);
  });

  it("chimes when a room comes on by its rule, which keeps some lights off", async () => {
    const answering = (lights: object[]) => ({
      lights: () => json({ change: "c1", lights }),
    });
    const tools = answering([
      lit("Desk Lamp"),
      lit("Strip"),
      lit("Ceiling Light", "skipped", "kept_off"),
      lit("Test Light", "skipped", "kept_off"),
    ]);
    expect((await ask("turn on the office lights", { tools })).replies).toEqual(
      [{ text: "Office lights are on.", confirmation: true }],
    );
    expect(
      (
        await ask("turn on the office lights", {
          tools: answering([
            lit("Desk Lamp", "skipped", "already"),
            lit("Ceiling Light", "skipped", "kept_off"),
          ]),
        })
      ).replies,
    ).toEqual([{ text: "Office lights are already on." }]);
    expect(
      (
        await ask("turn on the office lights", {
          tools: answering([lit("Ceiling Light", "skipped", "kept_off")]),
        })
      ).replies,
    ).toEqual([{ text: "Nothing changed." }]);
    expect(
      (
        await ask("turn on the office lights", {
          tools: answering([
            lit("Desk Lamp"),
            lit("Ceiling Light", "skipped", "kept_off"),
            lit("Shelf", "offline"),
          ]),
        })
      ).replies,
    ).toEqual([
      { text: "Office lights are on. Shelf didn't answer.", problem: true },
    ]);
  });

  it("chimes when setting a room's brightness and its rule keeps a light off", async () => {
    const { replies } = await ask("set the office lights to 40%", {
      tools: {
        lights: () =>
          json({
            change: "c1",
            lights: [
              lit("Desk Lamp"),
              lit("Ceiling Light", "skipped", "kept_off"),
            ],
          }),
      },
    });
    expect(replies).toEqual([
      { text: "Office lights are now at 40%.", confirmation: true },
    ]);
  });

  it.each([
    [
      "turn on all lights",
      [lit("Desk Lamp"), lit("Ceiling Light", "skipped", "kept_off")],
      {
        text: "The lights are on wherever room rules allow.",
        confirmation: true,
      },
    ],
    [
      "turn on all lights",
      [
        lit("Desk Lamp", "skipped", "already"),
        lit("Ceiling Light", "skipped", "kept_off"),
      ],
      { text: "The lights are already on wherever room rules allow." },
    ],
    [
      "set all lights to 40%",
      [lit("Desk Lamp"), lit("Ceiling Light", "skipped", "kept_off")],
      {
        text: "The lights are now at 40% wherever room rules allow.",
        confirmation: true,
      },
    ],
    [
      "turn on all lights",
      [
        lit("Desk Lamp"),
        lit("Ceiling Light", "skipped", "kept_off"),
        lit("Shelf", "offline"),
      ],
      {
        text: "The lights are on wherever room rules allow. Shelf didn't answer.",
        problem: true,
      },
    ],
  ])(
    "accounts for lights kept off by room rules when asked to %s",
    async (text, lights, reply) => {
      const { replies } = await ask(text, {
        tools: { lights: () => json({ change: "c1", lights }) },
      });
      expect(replies).toEqual([reply]);
    },
  );

  it("explains in German when room rules kept lights off", async () => {
    const { replies } = await ask("schalte alle Lichter an", {
      language: "de",
      from: "client",
      tools: {
        lights: () =>
          json({
            change: "c1",
            lights: [
              lit("Desk Lamp", "skipped", "already"),
              lit("Ceiling Light", "skipped", "kept_off"),
            ],
          }),
      },
    });
    expect(replies).toEqual([
      {
        text: "Das Licht ist schon überall an, wo es die Raumregeln erlauben.",
      },
    ]);
  });

  it.each([
    {
      name: "reports a light that cannot change brightness",
      lights: [lit("Shelf", "skipped", "unsupported")],
      reply: {
        text: "Office lights are now at 100%. Shelf couldn't be changed.",
        problem: true,
      },
    },
    {
      name: "confirms a brightness change that leaves an off light alone",
      lights: [lit("Shelf", "skipped", "off")],
      reply: { text: "Office lights are now at 100%.", confirmation: true },
    },
  ])("$name", async ({ lights, reply }) => {
    const { replies } = await ask("set the office lights to 100 percent", {
      tools: {
        lights: () =>
          json({ change: "c1", lights: [lit("Desk Lamp"), ...lights] }),
      },
    });
    expect(replies).toEqual([reply]);
  });

  it("counts the remaining lights when their names can't all fit in a reply", async () => {
    const offline = Array.from({ length: 34 }, (_, index) =>
      lit(`Light ${index + 1}`.padEnd(120, "*"), "offline"),
    );
    const { replies } = await ask("turn on all lights", {
      tools: {
        lights: () =>
          json({ change: "c1", lights: [lit("Desk Lamp"), ...offline] }),
      },
    });
    const reply = requestReplySchema.parse(replies[0]);
    expect(reply.text).toContain(offline[0]!.name);
    expect(reply.text).toMatch(/\band 2 more didn't answer\.$/);
    expect(reply.confirmation).toBeUndefined();
  });

  it.each([
    ["lights", "lights off", "Licht aus"],
    ["restore", "undo", "rückgängig"],
  ])(
    "words a %s refusal by its code in English and German",
    async (tool, english, german) => {
      const tools = {
        [tool]: () =>
          refused({ code: "areas_off", areas: ["devices.control:light"] }),
      };
      expect((await ask(english, { tools })).replies).toEqual([
        {
          text: "I'm not allowed to do that. It can be switched on in Settings, What AI Agents Can Use.",
          problem: true,
        },
      ]);
      expect((await ask(german, { language: "de", tools })).replies).toEqual([
        {
          text: "Das darf ich nicht. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
          problem: true,
        },
      ]);
    },
  );

  it("gives the generic failure reply when a tool omits its refusal", async () => {
    const { replies } = await ask("undo", {
      tools: {
        restore: () =>
          ({ text: "The tool failed.", isError: true }) as AiToolAnswer,
      },
    });
    expect(replies).toEqual([{ text: "That didn't work.", problem: true }]);
  });

  it.each([
    ["changed", undefined, "Someone else has changed a light since."],
    ["failed", "limited", "The device command limit blocked a restore."],
  ])(
    "reports a partial restore when an outcome is %s",
    async (result, why, reason) => {
      const response = json({
        change: "c1",
        changed: [lit("Desk Lamp"), lit("Shelf", result, why)],
      });
      const { replies } = await ask("undo", {
        tools: {
          restore: () =>
            why === "limited"
              ? {
                  ...refused({ code: "limited", what: "device_commands" }),
                  text: response.text,
                }
              : response,
        },
      });
      expect(replies).toEqual([
        { text: `Some lights were put back. ${reason}`, problem: true },
      ]);
    },
  );

  it.each([
    ["offline", "A light is offline."],
    ["uncertain", "A light still has a command pending."],
  ])(
    "explains a failed restore when the light is %s",
    async (result, reason) => {
      const { replies } = await ask("undo", {
        tools: {
          restore: () =>
            json({ change: "c1", changed: [lit("Desk Lamp", result)] }),
        },
      });
      expect(replies).toEqual([
        { text: `Nothing was put back. ${reason}`, problem: true },
      ]);
    },
  );

  it("explains both reasons when one light changed and another is offline", async () => {
    const { replies } = await ask("undo", {
      tools: {
        restore: () =>
          json({
            change: "c1",
            changed: [
              { ...lit("Desk Lamp", "changed"), by: "Natural Light" },
              lit("Shelf", "offline"),
            ],
          }),
      },
    });
    expect(replies).toEqual([
      {
        text: "Nothing was put back. Someone else has changed a light since. A light is offline.",
        problem: true,
      },
    ]);
  });

  it("puts back its last change", async () => {
    const { calls, replies } = await ask("put it back");
    expect(calls).toEqual([{ name: "restore", input: {} }]);
    expect(replies).toEqual([
      {
        text: "I've set the lights back to how they were.",
        confirmation: true,
      },
    ]);
    expect(
      (
        await ask("undo", {
          tools: {
            restore: () => refused({ code: "change_gone", asked: false }),
          },
        })
      ).replies,
    ).toEqual([{ text: "There's nothing I can put back.", problem: true }]);
    expect(
      (
        await ask("undo", {
          tools: { restore: () => json({ change: "c1", changed: [] }) },
        })
      ).replies,
    ).toEqual([{ text: "There's nothing I can put back.", problem: true }]);
    expect(
      (
        await ask("undo", {
          tools: {
            restore: () =>
              json({
                change: "c1",
                changed: [{ name: "Desk Lamp", result: "changed" }],
              }),
          },
        })
      ).replies,
    ).toEqual([
      {
        text: "I can't undo that: someone else has changed that light since, and I only undo my own changes.",
        problem: true,
      },
    ]);
  });

  it("names the app that changed the lights since, in English and German", async () => {
    const restore = (by: (string | null)[]) => () =>
      json({
        change: "c1",
        changed: by.map((app, index) => ({
          name: `Lamp ${index}`,
          result: "changed",
          by: app,
        })),
      });
    const said = async (by: (string | null)[], language?: "de") =>
      (
        await ask(language ? "rückgängig" : "undo", {
          language,
          tools: { restore: restore(by) },
        })
      ).replies;
    expect(await said(["Natural Light", "Natural Light"])).toEqual([
      {
        text: "I can't undo that: Natural Light has changed the lights since, and I only undo my own changes.",
        problem: true,
      },
    ]);
    expect(await said(["Natural Light", null])).toEqual([
      {
        text: "I can't undo that: someone else has changed the lights since, and I only undo my own changes.",
        problem: true,
      },
    ]);
    expect(await said([null, null], "de")).toEqual([
      {
        text: "Das kann ich nicht rückgängig machen: Jemand anderes hat das Licht inzwischen geändert, und ich mache nur meine eigenen Änderungen rückgängig.",
        problem: true,
      },
    ]);
    expect(await said(["Natural Light"], "de")).toEqual([
      {
        text: "Das kann ich nicht rückgängig machen: Natural Light hat diese Lampe inzwischen geändert, und ich mache nur meine eigenen Änderungen rückgängig.",
        problem: true,
      },
    ]);
    expect(await said(["A".repeat(replyTextMaxLength)])).toEqual([
      {
        text: "I can't undo that: someone else has changed that light since, and I only undo my own changes.",
        problem: true,
      },
    ]);
  });

  it("can't set timers, and says what it heard for anything else without a model", async () => {
    expect(await ask("set a timer for five minutes")).toEqual({
      calls: [],
      replies: [{ text: "I can't set timers yet." }],
    });
    const { calls, replies } = await ask("What's the weather tomorrow?");
    expect(calls.map(({ name }) => name)).toEqual([
      "home_overview",
      "entities",
    ]);
    expect(replies).toEqual([
      {
        text: "I heard “What's the weather tomorrow”, but that needs an AI model. You can choose one in Settings, AI Models.",
        problem: true,
      },
    ]);
    // Typed words are on the screen already.
    expect(
      (await ask("what's the weather tomorrow", { from: "client" })).replies,
    ).toEqual([
      {
        text: "That needs an AI model. You can choose one in Settings, AI Models.",
        problem: true,
      },
    ]);
    // The longest request still fits in a reply.
    const longest = "a".repeat(requestTextMaxLength);
    const [said] = (await ask(longest)).replies;
    expect(said?.text).toContain(longest);
    expect(said!.text.length).toBeLessThanOrEqual(replyTextMaxLength);
  });

  it("uses the generic reply when it hears only an ellipsis", async () => {
    expect((await ask("…")).replies).toEqual([
      {
        text: "That needs an AI model. You can choose one in Settings, AI Models.",
        problem: true,
      },
    ]);
  });

  it("says back what it heard in German", async () => {
    expect(
      (await ask("wie wird das Wetter morgen", { language: "de" })).replies,
    ).toEqual([
      {
        text: "Ich habe „wie wird das Wetter morgen“ gehört, aber dafür brauche ich ein KI-Modell. Du kannst eins in den Einstellungen unter KI-Modelle wählen.",
        problem: true,
      },
    ]);
    expect(
      (
        await ask("wie wird das Wetter morgen", {
          language: "de",
          from: "client",
        })
      ).replies,
    ).toEqual([
      {
        text: "Dafür brauche ich ein KI-Modell. Du kannst eins in den Einstellungen unter KI-Modelle wählen.",
        problem: true,
      },
    ]);
  });

  it("acts on known words in open speech's capitals and punctuation", async () => {
    const { calls, replies } = await ask("Turn off the lights in the Office.");
    expect(calls.at(-1)?.name).toBe("lights");
    expect(replies).toEqual([expect.objectContaining({ confirmation: true })]);
  });

  it("answers in German", async () => {
    const küche = {
      ...overview,
      rooms: [{ id: "room-kitchen", name: "Küche", floorId: null }],
    };
    const { calls, replies } = await ask("Schalte das Licht in der Küche aus", {
      language: "de",
      tools: { home_overview: () => json(küche) },
    });
    expect(calls.at(-1)?.input).toEqual({
      place: { kind: "room", id: "room-kitchen" },
      to: "off",
    });
    expect(replies).toEqual([
      { text: "Das Licht im Raum Küche ist aus.", confirmation: true },
    ]);
    expect(
      (await ask("stell einen Timer", { language: "de" })).replies,
    ).toEqual([{ text: "Ich kann noch keine Timer stellen." }]);
  });

  it("says it isn't allowed when whoever asked has left the home", async () => {
    const { replies } = await ask("lights off", {
      tools: {
        lights: () => {
          throw new ActionError("forbidden");
        },
      },
    });
    expect(replies).toEqual([
      { text: "I'm not allowed to do that.", problem: true },
    ]);
  });

  it.each<[string, Record<string, string>, RequestReply]>([
    [
      "the core's area",
      {
        title: "Lichter steuern",
        area: "devices.control:light",
        where: "Einstellungen, Was KI-Agenten nutzen dürfen",
      },
      { text: "I'm not allowed to do that." },
    ],
    [
      "an app's offer of the same title",
      { title: "Control your lights", where: "Example's settings" },
      {
        text: "That needs an AI model. You can choose one in Settings, AI Models.",
        problem: true,
      },
    ],
    [
      "Settings, What AI Agents Can Use, from a core without areas' ids",
      {
        title: "Control your lights",
        where: "Settings, What AI Agents Can Use",
      },
      { text: "I'm not allowed to do that." },
    ],
  ])("checks for the light permission in %s", async (_, off, reply) => {
    expect(
      await ask("turn off the desk lamp", {
        from: "client",
        tools: {
          home_overview: () =>
            json({
              ...overview,
              devices: [overview.devices[1]],
              notAllowed: [off],
            }),
        },
      }),
    ).toEqual({
      calls: [
        { name: "home_overview", input: {} },
        { name: "entities", input: { type: "mood" } },
      ],
      replies: [reply],
    });
  });

  it("doesn't answer a request that has ended", async () => {
    expect((await ask("lights off", { aborted: true })).replies).toEqual([]);
  });
});
