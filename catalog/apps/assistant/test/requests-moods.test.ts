import type { AiToolRefusal, RequestReply } from "@meetsanctum/app-sdk";
import { describe, expect, it } from "vitest";

import {
  ask,
  json,
  mood,
  moods,
  overview,
  refused,
} from "./request-support.js";

describe("the Assistant's moods", () => {
  it("runs a mood in the speaker's room, reading the moods only for it", async () => {
    const { calls, replies } = await ask("set the mood to evening");
    expect(calls).toEqual([
      { name: "home_overview", input: {} },
      { name: "entities", input: { type: "mood" } },
      { name: "run", input: { app: "sanctum.moods", key: "office-evening" } },
    ]);
    expect(replies).toEqual([
      { text: "Office is now in the Evening mood.", confirmation: true },
    ]);
  });

  it("runs a mood in the room named, or the one room that has it", async () => {
    const ran = async (text: string, options = {}) =>
      (await ask(text, options)).calls.find(({ name }) => name === "run")
        ?.input;
    expect(await ran("Evening in the kitchen")).toEqual({
      app: "sanctum.moods",
      key: "kitchen-evening",
    });
    // Asked from the Office, but only the Kitchen has Dinner.
    expect(await ran("turn on dinner")).toEqual({
      app: "sanctum.moods",
      key: "kitchen-dinner",
    });
    expect(await ran("turn on dinner", { from: "client" })).toEqual({
      app: "sanctum.moods",
      key: "kitchen-dinner",
    });
  });

  it("asks which room, or says there's no such mood there", async () => {
    const whichRoom =
      "Which room? Several have a mood called Evening. Say the room too.";
    const typed = await ask("turn on evening", { from: "client" });
    expect(typed.replies).toEqual([
      { text: "Which room? Several have a mood called Evening." },
    ]);
    expect(typed.calls.map(({ name }) => name)).not.toContain("run");
    const speaker = await ask("turn on evening", {
      room: { id: "room-loft", name: "Loft" },
    });
    expect(speaker.replies).toEqual([{ text: whichRoom }]);
    expect(speaker.calls.map(({ name }) => name)).not.toContain("run");
    const wrongRoom = await ask("set the office to dinner");
    expect(wrongRoom.replies).toEqual([
      { text: "Office has no mood called Dinner." },
    ]);
    expect(wrongRoom.calls.map(({ name }) => name)).not.toContain("run");
  });

  it("asks which room when more than one has the requested room name", async () => {
    const { calls, replies } = await ask("Evening in the Office", {
      tools: {
        home_overview: () =>
          json({
            ...overview,
            rooms: [
              ...overview.rooms,
              { id: "second-office", name: "Office", floorId: null },
            ],
          }),
      },
    });
    expect(replies).toEqual([
      { text: "Which room? More than one is named Office." },
    ]);
    expect(calls.map(({ name }) => name)).not.toContain("run");
  });

  it.each(["Evening in the Office", "set the mood to Evening"])(
    "reports duplicate mood names in one room for %s",
    async (text) => {
      const { calls, replies } = await ask(text, {
        from: "client",
        tools: {
          entities: () =>
            json({
              entities: [
                moods[0],
                {
                  ...mood("desk-evening", "Evening", "room-office"),
                  app: "sanctum.example",
                },
              ],
            }),
        },
      });
      expect(replies).toEqual([
        { text: "More than one mood in Office is called Evening." },
      ]);
      expect(calls.map(({ name }) => name)).not.toContain("run");
    },
  );

  it.each<[string, AiToolRefusal, RequestReply]>([
    [
      "limited",
      { code: "limited", what: "tool_calls" },
      {
        text: "There have been too many requests just now. Try again in a minute.",
        problem: true,
      },
    ],
    [
      "apps_off",
      { code: "apps_off" },
      {
        text: "I heard “set the mood to evening”, but that needs an AI model. You can choose one in Settings, AI Models.",
        problem: true,
      },
    ],
  ])("handles a mood lookup that returns %s", async (_code, refusal, reply) => {
    const { calls, replies } = await ask("set the mood to evening", {
      tools: { entities: () => refused(refusal) },
    });
    expect(replies).toEqual([reply]);
    expect(calls.map(({ name }) => name)).not.toContain("run");
  });

  it("names the lights a mood couldn't reach", async () => {
    const { replies } = await ask("set the mood to evening", {
      tools: {
        run: () =>
          json({
            type: "mood",
            result: {
              switched: 1,
              failed: [{ device: "device-desk", capability: "light" }],
            },
          }),
      },
    });
    expect(replies).toEqual([
      {
        text: "Office is now in the Evening mood. Desk Lamp didn't answer.",
        problem: true,
      },
    ]);
  });

  it.each([
    [[], { text: "Nothing changed." }],
    [
      [{ device: "device-desk", capability: "light" }],
      { text: "Nothing changed. Desk Lamp didn't answer.", problem: true },
    ],
  ])(
    "reports no change when a mood sets no lights (%j)",
    async (failed, reply) => {
      const { replies } = await ask("set the mood to evening", {
        tools: {
          run: () => json({ type: "mood", result: { switched: 0, failed } }),
        },
      });
      expect(replies).toEqual([reply]);
    },
  );

  const runMood: Extract<AiToolRefusal, { code: "offer_off" }> = {
    code: "offer_off",
    app: "sanctum.moods",
    item: "moods.runMood",
  };
  it.each<[string, AiToolRefusal, string]>([
    [
      "offer_off",
      runMood,
      "I'm not allowed to run that mood. It can be switched on in Moods' settings.",
    ],
    [
      "offer_needs",
      { ...runMood, code: "offer_needs", areas: [], items: ["mood"] },
      "I'm not allowed to run that mood. It can be switched on in Moods' settings.",
    ],
    [
      "offer_needs",
      {
        ...runMood,
        code: "offer_needs",
        areas: ["devices.control:light"],
        items: [],
      },
      "I'm not allowed to run that mood. It can be switched on in Settings, What AI Agents Can Use.",
    ],
    ["needs_person", { code: "needs_person" }, "A person needs to do that."],
  ])("says why a mood didn't run (%s)", async (_code, refusal, text) => {
    const { replies } = await ask("set the mood to evening", {
      tools: { run: () => refused(refusal) },
    });
    expect(replies).toEqual([{ text, problem: true }]);
  });

  it.each<[string, AiToolRefusal, string]>([
    [
      "offer_off",
      runMood,
      "Ich darf diese Stimmung nicht starten. Das lässt sich in den Einstellungen von Moods einschalten.",
    ],
    [
      "offer_needs",
      {
        ...runMood,
        code: "offer_needs",
        areas: ["devices.control:light"],
        items: [],
      },
      "Ich darf diese Stimmung nicht starten. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ einschalten.",
    ],
    [
      "timeout",
      { code: "timeout" },
      "Die App hat nicht rechtzeitig geantwortet.",
    ],
  ])(
    "says in German why a mood didn't run (%s)",
    async (_code, refusal, text) => {
      const { replies } = await ask("stell die Stimmung auf Abend", {
        language: "de",
        tools: {
          run: () => refused(refusal),
          entities: () =>
            json({ entities: [mood("office-abend", "Abend", "room-office")] }),
        },
      });
      expect(replies).toEqual([{ text, problem: true }]);
    },
  );

  it.each([
    {
      language: "en",
      request: "set the mood to evening",
      name: "Evening",
      both: "I'm not allowed to run that mood. It can be switched on in Settings, What AI Agents Can Use and in Example's settings.",
      missing:
        "I'm not allowed to run that mood. Something it needs isn't available.",
    },
    {
      language: "de",
      request: "stell die Stimmung auf Abend",
      name: "Abend",
      both: "Ich darf diese Stimmung nicht starten. Das lässt sich in den Einstellungen unter „Was KI-Agenten nutzen dürfen“ und in den Einstellungen von Example einschalten.",
      missing:
        "Ich darf diese Stimmung nicht starten. Etwas, das dafür nötig ist, fehlt.",
    },
  ] as const)(
    "explains mixed and missing mood requirements in $language",
    async ({ language, request, name, both, missing }) => {
      for (const [areas, items, text] of [
        [["devices.control:light"], ["example.prepareMood"], both],
        [[], [], missing],
      ] as const) {
        const { replies } = await ask(request, {
          language,
          tools: {
            entities: () =>
              json({
                entities: [
                  {
                    ...mood("office-evening", name, "room-office"),
                    app: "sanctum.example",
                    appName: "Example",
                  },
                ],
              }),
            run: () =>
              refused({
                code: "offer_needs",
                app: "sanctum.example",
                item: "example.runMood",
                areas: [...areas],
                items: [...items],
              }),
          },
        });
        expect(replies).toEqual([{ text, problem: true }]);
      }
    },
  );

  it("answers in German", async () => {
    const { replies } = await ask("Stell das Büro auf Abend", {
      language: "de",
      tools: {
        home_overview: () =>
          json({
            ...overview,
            rooms: [{ id: "room-office", name: "Büro", floorId: null }],
          }),
        entities: () =>
          json({ entities: [mood("office-abend", "Abend", "room-office")] }),
      },
    });
    expect(replies).toEqual([
      {
        text: "Im Raum Büro läuft jetzt die Stimmung „Abend“.",
        confirmation: true,
      },
    ]);
  });
});
