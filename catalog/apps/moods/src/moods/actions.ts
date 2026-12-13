import {
  ActionError,
  defineAction,
  entityOf,
  moodRunSchema,
  moodType,
  type AppContext,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { sendCommands } from "../lights.js";
import { refreshRoom } from "../refresh.js";
import { lightsInRoom, type Light } from "../targets.js";
import { publishMoods } from "./entities.js";
import { moodIcons } from "./icons.js";
import {
  lightKey,
  moodCommands,
  type MoodLight,
  type MoodLightState,
  type PreviewLight,
  type PreviewLightState,
} from "./light-states.js";
import { inEachLanguage } from "../words.js";
import { forgetMotion } from "../motion/slot.js";
import { lightsOf, smartDefinition } from "./smart.js";
import {
  changeMood,
  insertMood,
  readMood,
  readMoods,
  removeMood,
  reorderMoods,
  type Mood,
} from "./store.js";

// Moods: what a room's lights are set to, captured from them, run in one
// go and shown as active while the lights still show it. Smart moods, from
// Moods' catalog, have their own actions in smart-actions.ts and run and
// list with these. Moods are the household's: anyone, a shared client
// included, may run, make, change, order and delete them. Deleting one is
// an everyday write, as deleting a dashboard is, and its page asks first.
// Each change publishes its room's moods again (entities.ts), and what
// turning the room on brings (turn-on.ts); deleting one takes it off the
// room's schedule too.

export const roomId = z.string().min(1);
const name = z.string().trim().min(1).max(120);
const icon = z.enum(moodIcons);

// A light on or off, with the level and colour it has when on.
const withLook = <On extends boolean>(on: On) =>
  z
    .strictObject({
      on: z.literal(on),
      brightness: z.number().int().min(1).max(100).optional(),
      colorTemperature: z.number().int().min(50).max(1000).optional(),
      hue: z.number().min(0).max(360).optional(),
      saturation: z.number().min(0).max(100).optional(),
    })
    .refine(
      (state) => (state.hue === undefined) === (state.saturation === undefined),
      "hue and saturation go together",
    )
    .refine(
      (state) =>
        state.hue === undefined || state.colorTemperature === undefined,
      "a colour or a colour temperature, not both",
    );

const moodLightState = z.discriminatedUnion("on", [
  z.strictObject({ on: z.literal(false) }),
  withLook(true),
]) satisfies z.ZodType<MoodLightState>;

const previewLightState = z.discriminatedUnion("on", [
  withLook(false),
  withLook(true),
]) satisfies z.ZodType<PreviewLightState>;

/** A light by its device and capability. */
export const lightRef = z.strictObject({
  device: z.string().min(1),
  capability: z.string().min(1),
});

const moodLight = lightRef.extend({
  state: moodLightState,
}) satisfies z.ZodType<MoodLight>;

const listOf = <Light extends z.ZodType<z.infer<typeof lightRef>>>(
  light: Light,
) =>
  z
    .array(light)
    .min(1)
    .max(200)
    .refine(
      (list) =>
        new Set(list.map((each) => lightKey(each.device, each.capability)))
          .size === list.length,
      "each light once",
    );

const lights = listOf(moodLight);
const preferences = {
  preset: z
    .string()
    .refine((id) => !!smartDefinition(id), "unknown preset")
    .nullable()
    .optional(),
  includeNewLights: z.boolean().optional(),
};

export const mood = z.object({
  id: z.string(),
  roomId: z.string(),
  name: z.string(),
  icon,
  // A custom mood's lights; none for a smart one.
  lights: z.array(moodLight),
  ...preferences,
  // A smart mood's definition and settings, null for a custom one.
  smart: z
    .object({
      definition: z.string(),
      brightness: z.number().int(),
      off: z.array(lightRef),
    })
    .nullable(),
}) satisfies z.ZodType<Mood>;

// What running or previewing a mood answers, as every mood answers.
export const ran = moodRunSchema;

export async function assertRoom(ctx: AppContext, id: string) {
  const places = await ctx.places.list();
  if (!places.rooms.some((room) => room.id === id)) {
    throw new ActionError("not_found");
  }
}

// Sets a room's lights as a mood does, by the target-portion rule.
async function runIn(
  ctx: AppContext,
  room: string,
  moodLights: (inRoom: readonly Light[]) => readonly PreviewLight[],
  onlyListed = false,
) {
  const inRoom = lightsInRoom(await ctx.devices.list(), room);
  const { sent, failed } = await sendCommands(
    ctx,
    moodCommands(moodLights(inRoom), inRoom, onlyListed),
  );
  return { switched: sent, failed };
}

export const listMoods = defineAction({
  id: "moods.moods",
  title: inEachLanguage((words) => words.actions.moods),
  tier: "read",
  input: z.object({ roomId: roomId.optional() }),
  output: z.array(mood),
  async run(ctx, input) {
    return readMoods(ctx.storage.db, input.roomId);
  },
});

export const createMood = defineAction({
  id: "moods.createMood",
  title: inEachLanguage((words) => words.actions.createMood),
  tier: "write",
  input: z.object({
    roomId,
    name,
    icon: icon.default("sparkles"),
    lights,
    ...preferences,
  }),
  output: mood,
  assistant: {
    starts: "off",
    description:
      "Save a new mood without applying it. Give the room ID, a name, an optional icon and the desired state of each selected light, identified by device and capability.",
    needs: [moodType.id, "devices.control:light"],
  },
  async run(ctx, input) {
    await assertRoom(ctx, input.roomId);
    const created = await insertMood(ctx.storage.db, input);
    // No schedule or remote choice can refer to the new mood yet.
    await publishMoods(ctx, [created.roomId]);
    return created;
  },
});

export const updateMood = defineAction({
  id: "moods.updateMood",
  title: inEachLanguage((words) => words.actions.updateMood),
  tier: "write",
  input: z
    .object({
      id: z.string().min(1),
      name: name.optional(),
      icon: icon.optional(),
      lights: lights.optional(),
      ...preferences,
    })
    .refine(
      (patch) =>
        patch.name !== undefined ||
        patch.icon !== undefined ||
        patch.lights !== undefined ||
        patch.preset !== undefined ||
        patch.includeNewLights !== undefined,
      "a change asks for something",
    ),
  output: mood,
  async run(ctx, { id, ...patch }) {
    const changed = await changeMood(ctx.storage.db, id, patch);
    await refreshRoom(ctx, changed.roomId);
    return changed;
  },
});

export const deleteMood = defineAction({
  id: "moods.deleteMood",
  title: inEachLanguage((words) => words.actions.deleteMood),
  tier: "write",
  input: z.object({ id: z.string().min(1) }),
  output: z.object({ id: z.string() }),
  async run(ctx, input) {
    const room = await removeMood(ctx.storage.db, input.id);
    if (room === null) {
      throw new ActionError("not_found");
    }
    await refreshRoom(ctx, room);
    return { id: input.id };
  },
});

export const orderMoods = defineAction({
  id: "moods.orderMoods",
  title: inEachLanguage((words) => words.actions.orderMoods),
  tier: "write",
  input: z.object({
    roomId,
    moodIds: z
      .array(z.string().min(1))
      .refine((ids) => new Set(ids).size === ids.length, "each mood once"),
  }),
  // The room's moods, in their new order.
  output: z.object({ moodIds: z.array(z.string()) }),
  async run(ctx, input) {
    await assertRoom(ctx, input.roomId);
    const moodIds = await reorderMoods(
      ctx.storage.db,
      input.roomId,
      input.moodIds,
    );
    await refreshRoom(ctx, input.roomId);
    return { moodIds };
  },
});

export const runMood = defineAction({
  id: "moods.runMood",
  title: inEachLanguage((words) => words.actions.runMood),
  tier: "write",
  // A mood by its entity's key, which is its id, so Automations picks one
  // from the moods the home has. Its entities' input is this, so whoever
  // reads moods by type runs one through it.
  input: z.object({ id: entityOf(moodType.id) }),
  output: ran,
  runs: moodType.id,
  words: {
    sentence: inEachLanguage((words) => words.runSentence),
    preview: { id: inEachLanguage((words) => words.samples.aurora) },
  },
  assistant: {
    starts: "on",
    description:
      "Run a saved mood in its room. This can turn off other lights in the room. Returns the number of successful light commands and the lights whose commands failed.",
    needs: [moodType.id, "devices.control:light"],
  },
  async run(ctx, input) {
    const found = await readMood(ctx.storage.db, input.id);
    if (!found) throw new ActionError("not_found");
    forgetMotion(found.roomId);
    return runIn(
      ctx,
      found.roomId,
      (inRoom) => lightsOf(found, inRoom),
      found.includeNewLights === false,
    );
  },
});

// A preview can restore the level and colour a light comes back at even
// when switching it off. The editor scopes commands to its listed lights.
export const previewMood = defineAction({
  id: "moods.previewMood",
  title: inEachLanguage((words) => words.actions.previewMood),
  tier: "write",
  input: z.object({
    roomId,
    lights: listOf(lightRef.extend({ state: previewLightState })),
    onlyListed: z.boolean().optional(),
  }),
  output: ran,
  async run(ctx, input) {
    await assertRoom(ctx, input.roomId);
    return runIn(ctx, input.roomId, () => input.lights, input.onlyListed);
  },
});

export const moodActions = [
  listMoods,
  createMood,
  updateMood,
  deleteMood,
  orderMoods,
  runMood,
  previewMood,
];
