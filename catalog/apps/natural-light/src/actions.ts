import {
  ActionError,
  defineAction,
  names,
  partOf,
  type AppContext,
} from "@meetsanctum/app-sdk";
import { z } from "zod";

import { isLeftOut, leaveOut, takeBack, takeInLights } from "./choices.js";
import {
  followAll,
  followed,
  followOne,
  followedRow,
  forget,
  homeSun,
  letGo,
  lightOf,
  takesColorTemperature,
  followOptionsFor,
  type FollowOptions,
  type RunForLight,
  type Timing,
} from "./lights.js";
import { preview, previewOf } from "./preview.js";
import { bringRoom as bringToNaturalLight, publishRooms } from "./rooms.js";
import { followedLights } from "./schema.js";
import { targetState, type TargetState } from "./target.js";
import { inEachLanguage } from "./words.js";

// Natural Light's actions: leaving a light or a room's lights out of the
// curve or having them follow again, pausing and resuming one, bringing a
// room to natural light, which its button does, and today's curve. Whatever
// changes which lights follow, or whether one is paused, publishes the
// rooms' buttons again (rooms.ts). Lights are
// household things, so every client may use them all, shared ones too.
// Following, pausing and resuming are workflow steps too, and the check is
// the app's job. A workflow whose light's device is removed is broken.

const light = z.object({
  device: names("device"),
  capability: partOf("device"),
});

// The lights a press could not reach, which the shell fails on their tiles.
const failedLights = z.object({
  failed: z.array(z.object({ device: z.string(), capability: z.string() })),
});

// The room buttons again, after a change; a failure here leaves the action
// done, and the next check publishes them.
async function roomsChanged(
  ctx: AppContext,
  options: FollowOptions,
  rooms?: readonly (string | null)[],
) {
  try {
    await publishRooms(ctx, options, rooms ? { rooms } : undefined);
  } catch (error) {
    ctx.log(
      `could not publish the room buttons (${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

export function naturalLightActions(
  timing: Timing,
  runForLight: RunForLight,
  // Whether a room's button waits for a light back from offline, which the
  // follower knows while the app runs.
  waitsForBack: (placeId: string) => boolean = () => false,
) {
  const follow = defineAction({
    id: "naturalLight.follow",
    title: inEachLanguage((words) => words.actions.follow),
    tier: "write",
    input: light.extend({ follow: z.boolean() }),
    output: targetState.nullable(),
    words: {
      presets: [
        {
          title: inEachLanguage((words) => words.pieces.followTitle),
          sentence: inEachLanguage((words) => words.pieces.followSentence),
          config: { follow: true },
        },
        {
          title: inEachLanguage((words) => words.pieces.stopTitle),
          sentence: inEachLanguage((words) => words.pieces.stopSentence),
          config: { follow: false },
        },
      ],
      preview: { device: inEachLanguage((words) => words.pieces.sampleLight) },
    },
    assistant: {
      starts: "on",
      description:
        "Have a light follow the sun through the day, or stop following it.",
      needs: ["devices.control:light"],
    },
    async run(ctx, input) {
      const options = await followOptionsFor(ctx, timing);
      const target = await setFollowing(ctx, options, runForLight, input);
      await roomsChanged(ctx, options);
      return target;
    },
  });

  // A room's switch on the page: every light in the room that takes a
  // colour temperature, or every one in no room for null, follows or is
  // left out as its own switch would have it. Switched off, it also leaves
  // out a light that still follows though it no longer says it takes a
  // colour temperature, as the page lists it in the room. A light that
  // can't be changed is named in `failed`, and the others still are.
  const followRoom = defineAction({
    id: "naturalLight.followRoom",
    title: inEachLanguage((words) => words.actions.followRoom),
    tier: "write",
    input: z.object({
      placeId: z.string().min(1).max(64).nullable(),
      follow: z.boolean(),
    }),
    output: failedLights,
    assistant: {
      starts: "on",
      description:
        "Set whether the room's compatible lights follow the sun. Use a room ID for placeId, or null for lights in no room. Returns the lights it could not update.",
      needs: ["devices.control:light"],
    },
    async run(ctx, input) {
      const options = await followOptionsFor(ctx, timing);
      const failed: { device: string; capability: string }[] = [];
      for (const device of await ctx.devices.list()) {
        if (device.roomId !== input.placeId) continue;
        for (const capability of device.capabilities) {
          const stillFollows =
            !input.follow &&
            capability.kind === "light" &&
            (await followedRow(ctx, device.id, capability.id)) !== undefined;
          if (!takesColorTemperature(capability) && !stillFollows) continue;
          const each = { device: device.id, capability: capability.id };
          try {
            await setFollowing(ctx, options, runForLight, {
              ...each,
              follow: input.follow,
            });
          } catch (error) {
            ctx.log(
              `could not change ${device.name} (${error instanceof Error ? error.message : String(error)})`,
            );
            failed.push(each);
          }
        }
      }
      await roomsChanged(ctx, options, [input.placeId]);
      return { failed };
    },
  });

  // Every light in a room that follows on at the curve and the others off:
  // a press of the room's Natural Light button (index.ts' room section), and
  // a step for automations.
  const bringRoom = defineAction({
    id: "naturalLight.bringRoom",
    title: inEachLanguage((words) => words.actions.bringRoom),
    tier: "write",
    input: z.object({ placeId: names("room") }),
    output: failedLights,
    words: {
      sentence: inEachLanguage((words) => words.pieces.bringRoom),
      preview: {
        placeId: inEachLanguage((words) => words.pieces.sampleRoom),
      },
    },
    assistant: {
      starts: "on",
      description:
        "Requires Natural Light to be on, today's curve to be available and at least one reachable light in the room already following it. Turns those lights on at the current colour and brightness and turns other reachable lights off. Returns the lights it could not set.",
      needs: ["devices.control:light"],
    },
    async run(ctx, input) {
      const options = await followOptionsFor(ctx, timing);
      const failed = await bringToNaturalLight(
        ctx,
        options,
        runForLight,
        input.placeId,
        waitsForBack,
      );
      await roomsChanged(ctx, options, [input.placeId]);
      return { failed };
    },
  });

  const resume = defineAction({
    id: "naturalLight.resume",
    title: inEachLanguage((words) => words.actions.resume),
    tier: "write",
    input: light,
    output: targetState,
    words: {
      sentence: inEachLanguage((words) => words.pieces.resume),
      preview: { device: inEachLanguage((words) => words.pieces.sampleLight) },
    },
    assistant: {
      starts: "on",
      description:
        "Clear a pause or manual dimming so a light follows the curve again. This keeps the light's current on or off state.",
      needs: ["devices.control:light"],
    },
    async run(ctx, input) {
      const options = await followOptionsFor(ctx, timing);
      return runForLight(input.device, input.capability, async () => {
        const found = await lightOf(ctx, input.device, input.capability);
        const row = await followedRow(ctx, input.device, input.capability);
        if (!row) {
          throw new ActionError("not_found", "This light does not follow it");
        }
        const now = options.now();
        const resumed = { ...row, since: now, pausedAt: null, dimmedAt: null };
        const target = await followOne(
          ctx,
          found,
          resumed,
          await ctx.places.location(),
          options,
          true,
        );
        await ctx.storage.db
          .update(followedLights)
          .set({ since: now, pausedAt: null, dimmedAt: null })
          .where(followed(input.device, input.capability));
        return target;
      }).then(async (target) => {
        await roomsChanged(ctx, options);
        return target;
      });
    },
  });

  const pause = defineAction({
    id: "naturalLight.pause",
    title: inEachLanguage((words) => words.actions.pause),
    tier: "write",
    input: light,
    output: targetState,
    words: {
      sentence: inEachLanguage((words) => words.pieces.pause),
      preview: { device: inEachLanguage((words) => words.pieces.sampleLight) },
    },
    assistant: {
      starts: "on",
      description:
        "Pause natural light for a light that is on and follows it. It keeps its current look until natural light is resumed or the light is switched off.",
      needs: ["devices.control:light"],
    },
    async run(ctx, input) {
      const options = await followOptionsFor(ctx, timing);
      return runForLight(input.device, input.capability, async () => {
        const found = await lightOf(ctx, input.device, input.capability);
        const row = await followedRow(ctx, input.device, input.capability);
        if (!row) {
          throw new ActionError("not_found", "This light does not follow it");
        }
        const now = options.now();
        await ctx.storage.db
          .update(followedLights)
          .set({ pausedAt: now })
          .where(followed(input.device, input.capability));
        return followOne(
          ctx,
          found,
          { ...row, pausedAt: now },
          await ctx.places.location(),
          options,
        );
      }).then(async (target) => {
        await roomsChanged(ctx, options);
        return target;
      });
    },
  });

  const showPreview = defineAction({
    id: "naturalLight.preview",
    title: inEachLanguage((words) => words.actions.preview),
    tier: "read",
    input: z.object({}),
    // None until the home has a location and the sun rises and sets today.
    output: preview.nullable(),
    // Off to start, as the sun is: the curve's sunrise and sunset tell
    // roughly where the home is.
    assistant: {
      starts: "off",
      description:
        "Today's natural light curve, with the home's time zone, sunrise and sunset, colour temperature in kelvin and brightness. Returns null when the home's location or today's sunrise and sunset are unavailable.",
    },
    async run(ctx) {
      const options = await followOptionsFor(ctx, timing);
      const now = options.now();
      const sun = await homeSun(ctx, options.curve, now);
      return sun ? previewOf(options.curve, sun, now) : null;
    },
  });

  // The app's job (index.ts): it takes in lights that are new meanwhile,
  // then brings every light that follows to the curve.
  const check = defineAction({
    id: "naturalLight.check",
    title: inEachLanguage((words) => words.actions.check),
    tier: "write",
    input: z.object({}),
    output: z.object({}),
    async run(ctx) {
      const options = await followOptionsFor(ctx, timing);
      try {
        await takeInLights(ctx, runForLight);
      } catch (error) {
        ctx.log(
          `could not take in new lights (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      await followAll(ctx, options, runForLight);
      await roomsChanged(ctx, options);
      return {};
    },
  });

  return {
    follow,
    followRoom,
    bringRoom,
    resume,
    pause,
    preview: showPreview,
    check,
  };
}

/**
 * Has one light follow the curve, or leaves it out, as the household
 * chose: a light left out lets go of a look natural light holds for it,
 * and one that begins to follow takes the curve at once.
 */
async function setFollowing(
  ctx: AppContext,
  options: FollowOptions,
  runForLight: RunForLight,
  input: { device: string; capability: string; follow: boolean },
): Promise<TargetState | null> {
  return runForLight(input.device, input.capability, async () => {
    const found = await lightOf(ctx, input.device, input.capability);
    if (!input.follow) {
      // Left out, it comes back on as it remembers itself rather than
      // at a look natural light still holds for it.
      await leaveOut(ctx, input.device, input.capability);
      const wasFollowing = await followedRow(
        ctx,
        input.device,
        input.capability,
      );
      await forget(ctx, input.device, input.capability);
      if (wasFollowing && options.isOn) {
        try {
          await letGo(ctx, found);
        } catch {
          ctx.log(`could not let go of ${found.device.name}`);
        }
      }
      return null;
    }
    if (!takesColorTemperature(found.capability)) {
      throw new ActionError(
        "conflict",
        "This light does not take a colour temperature",
      );
    }
    const wasLeftOut = await isLeftOut(ctx, input.device, input.capability);
    await takeBack(ctx, input.device, input.capability);
    const now = options.now();
    const existing = await followedRow(ctx, input.device, input.capability);
    if (!existing) {
      await ctx.storage.db.insert(followedLights).values({
        deviceId: input.device,
        capabilityId: input.capability,
        since: now,
      });
    }
    const row = (await followedRow(ctx, input.device, input.capability))!;
    // A light that begins following takes the curve at once.
    try {
      return await followOne(
        ctx,
        found,
        row,
        await ctx.places.location(),
        options,
        !existing,
      );
    } catch (error) {
      // A refused first command must not silently enable the job, nor
      // take back a light the household had left out.
      if (!existing) await forget(ctx, input.device, input.capability);
      if (!existing && wasLeftOut) {
        await leaveOut(ctx, input.device, input.capability);
      }
      throw error;
    }
  });
}
