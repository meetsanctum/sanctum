import {
  defineAction,
  readPermission,
  workflowsManagePermission,
  type AppContext,
  type DeviceEvent,
} from "@meetsanctum/app-sdk";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import { sendCommands, failedLight } from "../lights.js";
import {
  keyOf,
  lightKey,
  moodCommands,
  showsMood,
  showsState,
  type MoodLight,
} from "../moods/light-states.js";
import { lightsOf } from "../moods/smart.js";
import { readMood } from "../moods/store.js";
import { activeSpan } from "../schedules/active-span.js";
import { readSchedule, type ScheduledMood } from "../schedules/store.js";
import { lightsInRoom } from "../targets.js";
import { inEachLanguage } from "../words.js";
import {
  lightLevelIn,
  motionSensorsIn,
  turnOffAfterChoices,
} from "./room-motion.js";

// Only the occurrence that actually switched these lights on can switch
// them off. On a restart we no longer know who owns them, so leave them on.
const started = new Map<
  string,
  { slot: ScheduledMood; until: number; lights: MoodLight[] }
>();

export function forgetMotion(roomId?: string) {
  if (roomId === undefined) started.clear();
  else started.delete(roomId);
}

// Publishing unrelated choices keeps the timer; changing what this
// occurrence controls relinquishes it, even if those choices later return.
export async function refreshMotion(ctx: AppContext, roomId: string) {
  const run = started.get(roomId);
  if (!run) return;
  const [schedule, clock, devices] = await Promise.all([
    readSchedule(ctx.storage.db, roomId),
    ctx.clock(),
    ctx.devices.list(),
  ]);
  const active = activeSpan(schedule, clock.now(), clock);
  const mood = active && (await readMood(ctx.storage.db, active.span.moodId));
  if (
    !active ||
    !isDeepStrictEqual(run.slot, active.span) ||
    run.until !== active.until.getTime() ||
    !mood ||
    !isDeepStrictEqual(
      run.lights,
      lightsOf(mood, lightsInRoom(devices, roomId)),
    )
  ) {
    forgetMotion(roomId);
  }
}

// A manual change relinquishes the whole room, even if the user later
// sets the lights back to exactly the same values.
export function followMotionLights(event: DeviceEvent) {
  if (!started.size) return;
  const { device } = event;
  const roomId =
    event.name === "device.changed" ? event.before.roomId : device.roomId;
  const run = roomId && started.get(roomId);
  if (!roomId || !run) return;
  for (const cap of device.capabilities) {
    if (cap.kind !== "light") continue;
    const expected = run.lights.find(
      (light) => light.device === device.id && light.capability === cap.id,
    );
    const changed =
      event.name !== "device.changed" ||
      !isDeepStrictEqual(
        cap.state,
        event.before.capabilities.find((before) => before.id === cap.id)?.state,
      );
    if (
      event.name === "device.removed" ||
      device.roomId !== roomId ||
      device.availability === "offline" ||
      (changed &&
        (expected ? !showsState(cap.state, expected.state) : cap.state?.on))
    ) {
      forgetMotion(roomId);
      return;
    }
  }
}

// The core times inactivity. Re-read the schedule when a trigger arrives:
// a timer may cross midnight, a slot boundary or a schedule edit.
export const slotMotion = defineAction({
  id: "moods.slotMotion",
  title: inEachLanguage((words) => words.actions.slotMotion),
  tier: "write",
  input: z.object({
    roomId: z.string().min(1),
    quietMinutes: z.literal(turnOffAfterChoices).nullable(),
  }),
  output: z.object({ sent: z.number().int(), failed: z.array(failedLight) }),
  async run(ctx, { roomId, quietMinutes }) {
    const none = { sent: 0, failed: [] };
    const grants = await ctx.permissions.list();
    if (
      !grants.includes(readPermission("motion")) ||
      !grants.includes(workflowsManagePermission)
    )
      return none;
    const [schedule, clock, devices] = await Promise.all([
      readSchedule(ctx.storage.db, roomId),
      ctx.clock(),
      ctx.devices.list(),
    ]);
    const active = activeSpan(schedule, clock.now(), clock);
    if (
      !active?.span.motion ||
      !motionSensorsIn(devices, roomId).some(
        (d) => d.availability !== "offline",
      )
    )
      return none;
    const { span, until } = active;
    const motion = active.span.motion;
    const room = lightsInRoom(devices, roomId);
    if (quietMinutes !== null) {
      const run = started.get(roomId);
      if (
        !run ||
        run.slot.id !== span.id ||
        run.until !== until.getTime() ||
        motion.turnOffAfter !== quietMinutes
      )
        return none;
      forgetMotion(roomId);
      if (!showsMood(run.lights, room)) return none;
      const on = new Set(
        run.lights
          .filter((l) => l.state.on)
          .map((l) => lightKey(l.device, l.capability)),
      );
      return sendCommands(
        ctx,
        room
          .filter((l) => on.has(keyOf(l)))
          .map((light) => ({ light, command: { on: false } })),
      );
    }
    if (
      !room.length ||
      room.some((light) => light.capability.state?.on !== false)
    )
      return none;
    if (motion.darkerThan !== null) {
      const lux = lightLevelIn(devices, roomId);
      if (
        !grants.includes(readPermission("sensor")) ||
        lux === null ||
        lux >= motion.darkerThan
      )
        return none;
    }
    const mood = await readMood(ctx.storage.db, span.moodId);
    if (!mood) return none;
    const lights = lightsOf(mood, room);
    const commands = moodCommands(lights, room).filter((c) => c.command.on);
    if (!commands.length) return none;
    if (motion.turnOffAfter !== null)
      started.set(roomId, { slot: span, until: until.getTime(), lights });
    try {
      const result = await sendCommands(ctx, commands);
      if (result.failed.length || !result.sent) forgetMotion(roomId);
      return result;
    } catch (error) {
      forgetMotion(roomId);
      throw error;
    }
  },
});
