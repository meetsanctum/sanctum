import type { DeviceInfo } from "@meetsanctum/app-sdk";
import { formatLightLevel, list } from "@meetsanctum/ui-sdk";

import {
  lightLevelIn,
  lightSensorsIn,
  motionSensorsIn,
  type RoomMotion,
} from "../motion/room-motion.js";
import type { MoodsWords, Said } from "../words";

// The words of the Motion section on Moods' page for a room and of a room's
// line on Moods' main page, from Moods' words in the screen's language,
// apart from the pages so they can be checked on their own.

/** What motion does to a room, as its line on Moods' main page says it; null for nothing. */
export function motionLine(words: MoodsWords, motion: RoomMotion | undefined) {
  const on = motion?.turnOn === true;
  const off = motion?.turnOffAfter != null;
  if (on && off) return words.onAndOffWithMotion;
  if (on) return words.onWithMotion;
  if (off) return words.offWithNoMotion;
  return null;
}

/** What the Motion section says about a room, from its sensors as they are. */
export function motionWords(
  { language, words }: Said,
  options: {
    room: { id: string; name: string };
    devices: readonly DeviceInfo[];
    motion: RoomMotion;
  },
) {
  const { room, devices, motion } = options;
  const sensors = motionSensorsIn(devices, room.id);
  const names = (each: readonly DeviceInfo[]) =>
    list(
      language,
      each.map((device) => device.name),
    );
  const offline = sensors.filter((device) => device.availability === "offline");
  const answering = sensors.filter(
    (device) => device.availability !== "offline",
  );
  const lightSensors = lightSensorsIn(devices, room.id);
  const level = lightLevelIn(devices, room.id);

  const sensorless = sensors.length === 0;
  const readsLight = lightSensors.length > 0;
  const noSensor = words.noMotionSensor(room.name);

  let levelLine: string;
  if (!readsLight) {
    levelLine = words.readsNoLevel(sensors.length);
  } else if (level !== null) {
    levelLine = words.readsNow(room.name, formatLightLevel(level, language));
  } else if (
    lightSensors.every((device) => device.availability === "offline")
  ) {
    levelLine = words.noReading(lightSensors.length);
  } else {
    levelLine = words.waitingForReading;
  }

  let foot: { text: string; bad: boolean };
  if (sensorless) {
    foot = { text: words.addSensor(room.name), bad: false };
  } else if (offline.length > 0) {
    if (answering.length > 0) {
      foot = {
        text: words.onlySomeSee(
          names(offline),
          offline.length,
          names(answering),
          answering.length,
        ),
        bad: true,
      };
    } else {
      const off = motion.turnOffAfter !== null;
      const to =
        motion.turnOn && !off
          ? "on"
          : off && !motion.turnOn
            ? "off"
            : "onOrOff";
      foot = {
        text: words.noneSee(names(offline), offline.length, to),
        bad: true,
      };
    }
  } else if (sensors.length > 1) {
    foot = { text: words.severalSensors(sensors.length), bad: false };
  } else {
    foot = { text: words.oneSensor(room.name), bad: false };
  }

  return {
    /** The room's motion sensors, beside the heading; none without one. */
    hint: sensorless ? undefined : names(sensors),
    sensorless,
    multiple: sensors.length > 1,
    readsLight,
    turnOnLine: sensorless ? noSensor : words.whenEveryLightOff(room.name),
    turnOffLine: sensorless ? noSensor : words.everyLightIn(room.name),
    levelLine,
    foot,
  };
}
